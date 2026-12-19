/**
 * 数据库管理器 - 负责 IndexedDB 的创建和升级
 */

import type { IndexConfig, StoreConfig, UpgradeContext } from '../types/index'

/** initDatabase 的回调集合 */
export interface DatabaseHooks {
  /** 连接被 versionchange 让位或其他外部原因关闭时通知上层 */
  onClose?: (reconnect: boolean) => void
  /** 版本升级迁移钩子（在 schema 变更应用后、升级事务内执行） */
  onUpgrade?: (ctx: UpgradeContext) => void | Promise<void>
}

/**
 * 获取当前环境的 indexedDB 实现（兼容浏览器与 Node.js 测试环境）
 */
function getIndexedDB(): IDBFactory {
  // globalThis 在所有目标环境（浏览器、Worker、Node ≥ 14）中始终存在，无需 typeof 检查
  const idb =
    'indexedDB' in globalThis
      ? (globalThis as typeof globalThis & { indexedDB: IDBFactory }).indexedDB
      : undefined

  if (!idb) {
    throw new Error('IndexedDB is not supported in this environment.')
  }
  return idb
}

/** A native open cannot be cancelled while blocked. Remember that rejection
 * so a later upgrade aborts before changing anything, or a late handle closes.
 */
function openWithUpgrade(
  idb: IDBFactory,
  name: string,
  version: number | undefined,
  upgrade: (
    event: IDBVersionChangeEvent,
    db: IDBDatabase,
    tx: IDBTransaction
  ) => void | Promise<void>
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = version === undefined ? idb.open(name) : idb.open(name, version)
    let failure: { reason: unknown } | undefined

    req.onblocked = () => {
      failure ??= {
        reason: new Error(
          `Database "${name}" ${version === undefined ? 'open' : 'upgrade to v' + version} is blocked. Close all other tabs or connections to this database and retry.`
        ),
      }
      reject(failure.reason)
    }
    req.onupgradeneeded = event => {
      const tx = req.transaction!
      if (failure) {
        tx.abort()
        return
      }
      const abort = (reason: unknown): void => {
        failure ??= { reason }
        try {
          tx.abort()
        } catch {
          /* Already aborted by a failed request. */
        }
      }
      try {
        const pending = upgrade(event, req.result, tx)
        if (pending) superviseMigration(tx, pending, abort)
      } catch (err) {
        abort(err)
      }
    }
    req.onerror = () => {
      // Lost a version race (or the requested minimum version is older).
      if (!failure && version !== undefined && req.error?.name === 'VersionError') {
        resolve(openWithUpgrade(idb, name, undefined, upgrade))
      } else {
        reject(failure ? failure.reason : req.error)
      }
    }
    req.onsuccess = () => {
      if (failure) {
        req.result.close()
        reject(failure.reason)
      } else {
        resolve(req.result)
      }
    }
  })
}

/**
 * An async migration may await IDB requests, not timers or network I/O. Queue
 * one cheap checkpoint behind real requests so the browser cannot auto-commit
 * in the gap before a rejected promise is observed. Only queue the next one
 * when real IDB work progressed; a stalled callback aborts instead of spinning
 * or silently committing a partial migration.
 */
function superviseMigration(
  tx: IDBTransaction,
  pending: Promise<void>,
  abort: (reason: unknown) => void
): void {
  let done = false
  let progressed = false
  let checkpoint: IDBRequest | undefined
  const progress = (event: Event): void => {
    if (event.target !== checkpoint) progressed = true
  }
  const stop = (): void => {
    done = true
    tx.removeEventListener('abort', stop)
    tx.removeEventListener('success', progress, true)
    tx.removeEventListener('error', progress, true)
  }
  pending.then(stop, reason => {
    stop()
    abort(reason)
  })
  tx.addEventListener('success', progress, true)
  tx.addEventListener('error', progress, true)
  tx.addEventListener('abort', stop, { once: true })
  const store = tx.objectStore(tx.objectStoreNames[0])
  const check = (): void => {
    checkpoint = store.getKey(0)
    checkpoint.onsuccess = () => {
      if (done) return
      if (!progressed) {
        stop()
        abort(
          new Error(
            'onUpgrade must settle within the upgrade transaction; only await IndexedDB requests.'
          )
        )
        return
      }
      progressed = false
      check()
    }
  }
  check()
}

/** Probe the current version, then upgrade only if the schema or target version requires it. */
export async function initDatabase(
  dbName: string,
  storeConfig: StoreConfig,
  hooks?: DatabaseHooks,
  targetVersion?: number
): Promise<IDBDatabase> {
  const idb = getIndexedDB()
  let ranMigration = false
  const migrate = (
    event: IDBVersionChangeEvent,
    db: IDBDatabase,
    tx: IDBTransaction
  ): void | Promise<void> => {
    ranMigration = true
    const changes = diffSchemaChanges(db, storeConfig, tx)
    if (changes?.createStore) createObjectStore(db, storeConfig)
    else if (changes) applyIndexChanges(tx, storeConfig.storeName, changes.indexChanges)
    const finish = (): void => {
      if (!db.objectStoreNames.contains(storeConfig.storeName)) {
        throw new Error('The migration must preserve the configured store.')
      }
    }
    const pending = hooks?.onUpgrade?.({
      oldVersion: event.oldVersion,
      newVersion: event.newVersion ?? db.version,
      db,
      tx,
    })
    if (pending) return pending.then(finish)
    finish()
  }
  let db = await openWithUpgrade(idb, dbName, targetVersion, migrate)
  try {
    for (;;) {
      const changes = diffSchemaChanges(db, storeConfig)
      if (!changes && (targetVersion === undefined || targetVersion <= db.version)) break
      if (ranMigration && changes) throw new Error('The migration changed the configured schema.')
      ranMigration = false
      const nextVersion = Math.max(db.version + (changes ? 1 : 0), targetVersion ?? 0)
      db.close()
      db = await openWithUpgrade(idb, dbName, nextVersion, migrate)
      // A competing request may have won the same version for a different
      // store. Do not return its schema as though our migration ran.
    }
    attachVersionchangeHandler(db, dbName, hooks?.onClose)
    return db
  } catch (err) {
    db.close()
    throw err
  }
}

/** store 缺失或索引配置变化 */
interface SchemaChanges {
  createStore: boolean
  indexChanges: { index: IndexConfig; rebuild: boolean }[]
}

/**
 * 对比现有 schema 与配置，计算需要的变更。
 *
 * - store 缺失 → 需整体创建（含索引）；
 * - 配置中新增的索引 → 创建；
 * - 同名索引的 keyPath/unique/multiEntry 与现有定义不一致 → 重建（deleteIndex + createIndex，
 *   索引数据由 IDB 自动重建，不影响记录本身）。
 */
function diffSchemaChanges(
  db: IDBDatabase,
  config: StoreConfig,
  existingTx?: IDBTransaction
): SchemaChanges | null {
  if (!db.objectStoreNames.contains(config.storeName)) {
    return { createStore: true, indexChanges: [] }
  }

  // 索引元数据在事务开启时同步可用，无需等待异步结果
  const tx = existingTx ?? db.transaction(config.storeName, 'readonly')
  const store = tx.objectStore(config.storeName)
  const indexChanges: { index: IndexConfig; rebuild: boolean }[] = []

  for (const index of config.indexes ?? []) {
    if (!store.indexNames.contains(index.name)) {
      indexChanges.push({ index, rebuild: false })
      continue
    }
    const existing = store.index(index.name)
    const rebuild =
      JSON.stringify(existing.keyPath) !== JSON.stringify(index.keyPath) ||
      existing.unique !== !!index.options?.unique ||
      existing.multiEntry !== !!index.options?.multiEntry
    if (rebuild) {
      indexChanges.push({ index, rebuild: true })
    }
  }

  return indexChanges.length > 0 ? { createStore: false, indexChanges } : null
}

/** 在升级事务中应用索引变更 */
function applyIndexChanges(
  tx: IDBTransaction,
  storeName: string,
  changes: { index: IndexConfig; rebuild: boolean }[]
): void {
  const store = tx.objectStore(storeName)
  for (const { index, rebuild } of changes) {
    if (rebuild) {
      store.deleteIndex(index.name)
      console.warn(
        `[IndexedDBStorage] Index "${index.name}" on store "${storeName}" definition changed, rebuilding.`
      )
    }
    store.createIndex(index.name, index.keyPath, index.options)
  }
}

/**
 * 为连接挂载 onversionchange 自动让位处理。
 *
 * 当其他连接（通常是另一个标签页）请求更高版本时，若本连接不关闭，
 * 对方的 upgrade 会被永久阻塞。默认行为是自动关闭本连接释放锁；
 * onClose 回调（若提供）会收到通知，供上层同步内部状态。
 */
function attachVersionchangeHandler(
  db: IDBDatabase,
  dbName: string,
  onClose?: (reconnect: boolean) => void
): void {
  db.onclose = () => onClose?.(false)
  db.onversionchange = event => {
    db.close()
    onClose?.(event.newVersion !== null)
    console.warn(
      `[IndexedDBStorage] Database "${dbName}" received versionchange (v${event.oldVersion} -> v${event.newVersion}). ` +
        'This connection was closed automatically. Call init() again to reconnect if still needed.'
    )
  }
}

/**
 * 创建对象存储及其索引
 */
function createObjectStore(db: IDBDatabase, config: StoreConfig): void {
  const store = db.createObjectStore(config.storeName, {
    keyPath: config.keyPath,
    autoIncrement: config.autoIncrement ?? true,
  })

  if (config.indexes) {
    config.indexes.forEach(index => {
      store.createIndex(index.name, index.keyPath, index.options)
    })
  }
}
