import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IDBFactory, IDBObjectStore, type IDBRequest } from 'fake-indexeddb'
import { IndexedDBStorage } from '../src'
import { CleanupManager } from '../src/managers/cleanup'
import { initDatabase } from '../src/managers/database'

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
const schema = { storeName: 'items', keyPath: 'id' }

describe('native transaction boundaries', () => {
  beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()))
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it.each(['save', 'update', 'delete', 'clear', 'deleteMany'] as const)(
    '%s rejects a rollback after native request success, without a write event',
    async method => {
      const storage = new IndexedDBStorage<{ id: number; value: string }>(
        { dbName: method, storeName: 'items' },
        schema
      )
      try {
        await storage.init()
        await storage.save({ id: 1, value: 'original' })
        const writes = vi.fn()
        storage.onWrite(writes)
        // Abort after the final native request succeeds, but before transaction commit.
        const native = {
          save: 'add',
          update: 'put',
          delete: 'delete',
          clear: 'clear',
          deleteMany: 'delete',
        }[method] as 'add'
        const original = IDBObjectStore.prototype[native]
        vi.spyOn(IDBObjectStore.prototype, native).mockImplementationOnce(function (
          this: IDBObjectStore,
          ...args
        ) {
          const req = original.apply(this, args)
          req.addEventListener('success', () => this.transaction.abort(), { once: true })
          return req
        })
        const outcome = await Promise.allSettled([
          {
            save: () => storage.save({ id: 2, value: 'new' }),
            update: () => storage.update({ id: 1, value: 'changed' }),
            delete: () => storage.delete(1),
            clear: () => storage.clear(),
            deleteMany: () => storage.deleteMany({}),
          }[method](),
        ])
        expect(await storage.query()).toEqual([{ id: 1, value: 'original' }])
        expect(writes).not.toHaveBeenCalled()
        expect(outcome[0].status).toBe('rejected')
      } finally {
        storage.destroy()
      }
    }
  )

  it('scope writes compose before commit but publish only after commit', async () => {
    const storage = new IndexedDBStorage<{ id: number }>(
      { dbName: 'scope', storeName: 'items' },
      schema
    )
    try {
      await storage.init()
      const writes = vi.fn()
      storage.onWrite(writes)
      const scoped = async () =>
        storage.runInTransaction('readwrite', async tx => {
          await tx.save({ id: 1 })
          expect(await tx.get(1)).toEqual({ id: 1 })
          expect(writes).not.toHaveBeenCalled()
          throw new Error('scope rollback')
        })
      await expect(scoped()).rejects.toThrow('scope rollback')
      expect(await storage.count()).toBe(0)
      expect(writes).not.toHaveBeenCalled()
      await storage.runInTransaction('readwrite', tx => tx.save({ id: 2 }))
      expect(writes).toHaveBeenCalledTimes(1)
    } finally {
      storage.destroy()
    }
  })

  it.each([false, true])(
    'failed initial migration does not create the database (async=%s)',
    async asyncHook => {
      const problem = new Error('seed rejected')
      const hook = () => {
        throw problem
      }
      await expect(
        initDatabase('fresh', schema, { onUpgrade: asyncHook ? async () => hook() : hook })
      ).rejects.toBe(problem)
      // A new native open is queued after the failed one and must see a fresh database.
      const probe = indexedDB.open('fresh')
      let wasNew = false
      probe.onupgradeneeded = ev => {
        wasNew = ev.oldVersion === 0
      }
      const db = await request(probe)
      db.close()
      expect(wasNew).toBe(true)
    }
  )

  it.each([false, true])(
    'failed migration retains previous version, schema and rows (async=%s)',
    async asyncHook => {
      const db = await initDatabase('existing', schema)
      const tx = db.transaction('items', 'readwrite')
      await request(tx.objectStore('items').add({ id: 1 }))
      db.close()
      const problem = new Error('migration rejected')
      const upgrade = async () =>
        initDatabase(
          'existing',
          { storeName: 'added' },
          {
            onUpgrade: ({ tx }) => {
              const written = tx.objectStore('items').put({ id: 1, broken: true })
              if (asyncHook)
                return request(written).then(() => {
                  throw problem
                })
              throw problem
            },
          },
          2
        )
      await expect(upgrade()).rejects.toBe(problem)
      const probe = await request(indexedDB.open('existing'))
      try {
        expect(probe.version).toBe(1)
        expect(Array.from(probe.objectStoreNames)).toEqual(['items'])
        expect(await request(probe.transaction('items').objectStore('items').get(1))).toEqual({
          id: 1,
        })
      } finally {
        probe.close()
      }
      const retry = await initDatabase('existing', { storeName: 'added' }, undefined, 2)
      expect(retry.version).toBe(2)
      retry.close()
    }
  )

  it('a rejected blocked open cannot later mutate the database or hold a connection', async () => {
    const blocker = await request(indexedDB.open('blocked', 1))
    const upgraded = vi.fn()
    try {
      await expect(initDatabase('blocked', schema, { onUpgrade: upgraded }, 2)).rejects.toThrow(
        /blocked/i
      )
    } finally {
      blocker.close()
    }
    const observed = await request(indexedDB.open('blocked'))
    try {
      expect(observed.version).toBe(1)
      expect(Array.from(observed.objectStoreNames)).toEqual([])
      expect(upgraded).not.toHaveBeenCalled()
    } finally {
      observed.close()
    }
    const retry = await initDatabase('blocked', schema, { onUpgrade: upgraded }, 2)
    retry.close()
    const again = await initDatabase('blocked', schema, { onUpgrade: upgraded }, 2)
    again.close()
    expect(upgraded).toHaveBeenCalledTimes(1)
    await request(indexedDB.deleteDatabase('blocked'))
  })
  it('aborts an idle async migration rather than silently committing it', async () => {
    const never = new Promise<void>(() => {})
    await expect(initDatabase('idle', schema, { onUpgrade: () => never }, 3)).rejects.toThrow(
      /only await IndexedDB/
    )
    const probe = indexedDB.open('idle')
    let old: number | undefined
    probe.onupgradeneeded = e => {
      old = e.oldVersion
    }
    const fresh = await request(probe)
    fresh.close()
    expect(old).toBe(0)
  })

  it('initial explicit target runs the migration once, and an older minimum can reopen it', async () => {
    const calls: number[][] = []
    const hook = {
      onUpgrade: ({ oldVersion, newVersion }: { oldVersion: number; newVersion: number }) => {
        calls.push([oldVersion, newVersion])
      },
    }
    const db = await initDatabase('target', schema, hook, 4)
    db.close()
    const reopened = await initDatabase('target', schema, hook, 2)
    expect(reopened.version).toBe(4)
    expect(calls).toEqual([[0, 4]])
    reopened.close()
  })

  it('a managed connection yields to deletion without recreating the database', async () => {
    const storage = new IndexedDBStorage({ dbName: 'delete-test', storeName: 'items' }, schema)
    try {
      await storage.init()
      await request(indexedDB.deleteDatabase('delete-test'))
      await expect(storage.count()).rejects.toThrow(/not initialized/)
      expect(await indexedDB.databases()).toEqual([])
    } finally {
      storage.destroy()
    }
  })

  it('competing opens for different stores do not report a missing store as ready', async () => {
    const original = await request(indexedDB.open('competing', 1))
    original.close()
    const stores = ['one', 'two'].map(
      storeName => new IndexedDBStorage({ dbName: 'competing', storeName })
    )
    try {
      await Promise.all(stores.map(s => s.init()))
      await Promise.all(stores.map((s, i) => s.save({ tag: i })))
      expect(await Promise.all(stores.map(s => s.count()))).toEqual([1, 1])
    } finally {
      stores.forEach(s => s.destroy())
    }
  })
  it('replacement import rolls back both the clear and all inserted records on failure', async () => {
    const s = new IndexedDBStorage<{ id: number; value: unknown }>(
      { dbName: 'replace', storeName: 'items' },
      schema
    )
    try {
      await s.init()
      await s.save({ id: 1, value: 'original' })
      const events = vi.fn()
      s.onWrite(events)
      await expect(
        s.importData(
          [
            { id: 2, value: 'new' },
            { id: 3, value: () => {} },
          ],
          { clearBefore: true }
        )
      ).rejects.toThrow()
      expect(await s.query()).toEqual([{ id: 1, value: 'original' }])
      expect(events).not.toHaveBeenCalled()
      expect(await s.importData([], { clearBefore: true })).toBe(0)
      expect(await s.query()).toEqual([])
      expect(events.mock.calls.map(([e]) => e.type)).toEqual(['clear'])
    } finally {
      s.destroy()
    }
  })

  it('bulk deletion with a later invalid key cannot commit earlier deletes', async () => {
    const s = new IndexedDBStorage<{ id: number }>(
      { dbName: 'delete-keys', storeName: 'items' },
      schema
    )
    try {
      await s.init()
      await s.bulkAdd([{ id: 1 }, { id: 2 }])
      const events = vi.fn()
      s.onWrite(events)
      await expect(s.bulkDelete([1, NaN])).rejects.toThrow()
      expect(await s.query()).toEqual([{ id: 1 }, { id: 2 }])
      expect(events).not.toHaveBeenCalled()
    } finally {
      s.destroy()
    }
  })
  it('query deletion notifies once with the committed keys only', async () => {
    const s = new IndexedDBStorage<{ id: number }>(
      { dbName: 'query-delete', storeName: 'items' },
      schema
    )
    try {
      await s.init()
      await s.bulkAdd([{ id: 1 }, { id: 2 }, { id: 3 }])
      const events = vi.fn()
      s.onWrite(events)
      expect(await s.deleteMany({ filter: item => item.id > 1 })).toBe(2)
      expect(await s.query()).toEqual([{ id: 1 }])
      expect(events).toHaveBeenCalledExactlyOnceWith({
        source: 'local',
        storeName: 'items',
        type: 'bulkDelete',
        keys: [2, 3],
      })
      expect(await s.deleteMany({ filter: () => false })).toBe(0)
      expect(events).toHaveBeenCalledTimes(1)
    } finally {
      s.destroy()
    }
  })

  it('automatic cleanup does not notify when its pruning transaction rolls back', async () => {
    const db = await initDatabase('prune', schema)
    try {
      const tx = db.transaction('items', 'readwrite')
      const store = tx.objectStore('items')
      await Promise.all([request(store.add({ id: 1 })), request(store.add({ id: 2 }))])
      const events = vi.fn()
      const manager = new CleanupManager(
        db,
        'items',
        { maxRecords: 1, cleanupInterval: 10000 },
        events
      )
      const old = IDBObjectStore.prototype.openCursor
      vi.spyOn(IDBObjectStore.prototype, 'openCursor').mockImplementationOnce(function (
        this: IDBObjectStore,
        ...args
      ) {
        const q = old.apply(this, args)
        let count = 0
        q.addEventListener('success', () => {
          if (++count === 2) this.transaction.abort()
        })
        return q
      })
      await expect(manager.cleanup()).rejects.toThrow()
      expect(events).not.toHaveBeenCalled()
      expect(await request(db.transaction('items').objectStore('items').count())).toBe(2)
    } finally {
      db.close()
    }
  })
})
