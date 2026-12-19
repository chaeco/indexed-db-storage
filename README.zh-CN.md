# @chaeco/indexed-db-storage

[![npm version](https://img.shields.io/npm/v/@chaeco/indexed-db-storage.svg)](https://www.npmjs.com/package/@chaeco/indexed-db-storage)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

[English](./README.md) · [项目主页](https://chaeco.github.io/indexed-db-storage/) · [安装](#安装) · [快速开始](#快速开始) · [API](#api-文档) · [异常与恢复](#异常与恢复) · [更新日志](./CHANGELOG.md)

面向浏览器的 TypeScript IndexedDB 存储库。适合离线草稿、待同步队列和本地缓存，支持索引查询和单事务跨 store 写入。

**0.3.1：** 独立写入成功表示事务已提交；替换导入失败时会保留原记录。详见[更新日志](./CHANGELOG.md)。

<details open>
<summary><strong>架构 · 从应用请求到本地事务</strong></summary>

```mermaid
flowchart TD
    App["浏览器应用"] --> API["IndexedDBStorage"]
    API --> Init["init：连接、schema 检查、升级"]
    API --> Read["读取：主键、索引、游标"]
    API --> Write["写入：独立事务或同库多 store 事务"]
    Init --> DB[("IndexedDB")]
    Read --> DB
    Write --> DB
    DB --> Commit{"写事务提交？"}
    Commit -->|是| Event["本地 onWrite / 可选跨标签页广播"]
    Commit -->|否| Rollback["回滚，不发写入事件"]
```

跨标签页通知只传递写入事件，不负责上传或同步数据；两个 store 必须在同一个原生数据库内才能共用事务。

</details>

## ✨ 特性

<details>
<summary>能力及边界</summary>

- 🎯 **通用存储** - 支持 IndexedDB 可结构化克隆的数据；函数、响应式代理不能直接存储

- 🔍 **强大查询** - 支持 where 条件、多字段排序、自定义过滤等高级查询；匹配索引或内联主键时，可将范围条件编译为 `IDBKeyRange`

- ⚡ **批量与原子操作** - `bulkAdd`/`bulkPut`/`bulkDelete` 单事务批量读写，`runInTransaction` 原子事务

- 📄 **高效分页** - keyset 分页（`after`/`before`），按已知键限定游标范围，无需从头跳过此前的记录

- 🔔 **跨标签页事件** - `onWrite` 订阅写入事件，基于 BroadcastChannel 跨标签页同步

- 🔒 **类型安全** - 完整的 TypeScript 泛型支持

- 🔄 **单例模式** - 基于 `dbName` + `storeName` 组合自动管理实例，复用首次实例；如需调整配置，先调用 `destroy()`

- 🧹 **自动清理** - 可配置的数据清理机制（按时间/数量）

- ⚙️ **灵活配置** - 自定义 keyPath、索引等数据库配置；已有 store 的新增/变更索引会在下次 `init()` 时自动升级

- 📦 **零依赖** - 无外部依赖，轻量级设计

- 🚀 **现代化** - 基于 Promise 的异步 API

- ✅ **测试完善** - 覆盖事务提交与回滚、跨 store 写入、升级阻塞及查询边界

</details>

## 安装

<details open>
<summary>安装 npm 包</summary>

```bash
npm install @chaeco/indexed-db-storage
```

</details>

## 模块格式

<details open>
<summary>ESM、CommonJS 与运行环境</summary>

同时提供 **ESM**（`import`）与 **CommonJS**（`require`）两种构建产物，供浏览器应用和构建工具使用。SSR 可以导入包，但调用 `init()` 要求 IndexedDB；测试可注入兼容实现：

```typescript
import { IndexedDBStorage } from '@chaeco/indexed-db-storage' // ESM
const { IndexedDBStorage } = require('@chaeco/indexed-db-storage') // CommonJS
```

</details>

## 快速开始

<details open>
<summary>打开库、保存、查询和释放连接</summary>

```typescript
import { IndexedDBStorage } from '@chaeco/indexed-db-storage'

// 定义数据类型
interface User {
  id?: number
  name: string
  email: string
  createdAt: number
}

// 创建存储实例
const storage = new IndexedDBStorage<User>(
  {
    dbName: 'my-app',
    storeName: 'users',
  },
  {
    storeName: 'users',
    keyPath: 'id',
    autoIncrement: true,
  }
)

// 初始化
await storage.init()

// 保存数据
const id = await storage.save({
  name: 'John Doe',
  email: 'john@example.com',
  createdAt: Date.now()
})

// 查询数据
const users = await storage.query({ limit: 10 })

// 获取单条数据
const user = await storage.get(id)

// 更新数据
await storage.update({
  id: Number(id),
  name: 'Jane Doe',
  email: 'jane@example.com',
  createdAt: Date.now()
})

// 删除数据
await storage.delete(id)

// 清空所有数据
// await storage.clear()
storage.destroy()

```

</details>

## 高级用法

### 自动清理配置

<details>
<summary>查看用法与注意事项</summary>

```typescript
// 带自动清理的存储
const storage = new IndexedDBStorage<Log>(
  {
    dbName: 'app-logs',
    storeName: 'logs',
    maxRecords: 1000,                       // 可选：最多保留 1000 条
    retentionTime: 7 * 24 * 60 * 60 * 1000, // 可选：保留 7 天
    cleanupInterval: 60 * 60 * 1000,        // 可选：每小时清理一次
  },
  {
    storeName: 'logs',
    keyPath: 'id',
    autoIncrement: true,
    indexes: [
      { name: 'timestamp', keyPath: 'timestamp' }
    ]
  }
)

await storage.init()

// 注意：
// - 如果不配置 maxRecords/retentionTime/cleanupInterval，则不会启用自动清理
// - cleanupInterval 必须配置才会启动定时清理
// - maxRecords 或 retentionTime 至少配置一个才会触发清理逻辑

```

</details>

### 自定义数据库配置

<details>
<summary>查看用法与注意事项</summary>

```typescript
import { IndexedDBStorage } from '@chaeco/indexed-db-storage'
import type { StoreConfig } from '@chaeco/indexed-db-storage'

const storeConfig: StoreConfig = {
  storeName: 'products',
  keyPath: 'id',
  autoIncrement: false,
  indexes: [
    { name: 'category', keyPath: 'category' },
    { name: 'price', keyPath: 'price' },
  ]
}

const storage = new IndexedDBStorage(
  {
    dbName: 'shop',
    storeName: 'products',
  },
  storeConfig
)

await storage.init()

```

</details>

### 使用索引查询

<details>
<summary>查看用法与注意事项</summary>

```typescript
// 按索引查询
const products = await storage.query({
  indexName: 'category',
  range: IDBKeyRange.only('electronics'),
  limit: 20
})

// 范围查询
const expensiveProducts = await storage.query({
  indexName: 'price',
  range: IDBKeyRange.lowerBound(1000),
  limit: 10
})

```

</details>

### 高级查询（where 条件）

<details>
<summary>查看用法与注意事项</summary>

```typescript
// 1. 等值查询
const results = await storage.query({
  where: { field: 'age', operator: 'eq', value: 25 }
})

// 2. 范围查询
const results = await storage.query({
  where: { field: 'age', operator: 'gt', value: 30 } // > 30
})

const results = await storage.query({
  where: { field: 'age', operator: 'between', value: [25, 35] } // 25-35之间
})

// 3. 字符串查询
const results = await storage.query({
  where: { field: 'name', operator: 'contains', value: '李' } // 包含"李"
})

const results = await storage.query({
  where: { field: 'name', operator: 'startsWith', value: '张' } // 以"张"开头
})

// 4. 数组查询
const results = await storage.query({
  where: { field: 'department', operator: 'in', value: ['工程', '产品'] }
})

// 5. 多条件查询（AND）
const results = await storage.query({
  where: [
    { field: 'age', operator: 'gt', value: 25 },
    { field: 'department', operator: 'eq', value: '工程' }
  ]
})

// 6. 排序
const results = await storage.query({
  sort: { field: 'age', order: 'asc' } // 按年龄升序
})

// 多字段排序
const results = await storage.query({
  sort: [
    { field: 'department', order: 'asc' },
    { field: 'age', order: 'desc' }
  ]
})

// 7. 自定义过滤函数
const results = await storage.query({
  filter: (item) => item.age % 2 === 0 && item.salary > 8000
})

// 8. 组合查询
const results = await storage.query({
  where: { field: 'age', operator: 'gte', value: 25 },
  sort: { field: 'salary', order: 'desc' },
  filter: (item) => item.isActive,
  limit: 10,
  offset: 0
})

```

**支持的查询操作符：**

- `eq` - 等于
- `ne` - 不等于
- `gt` - 大于
- `gte` - 大于等于
- `lt` - 小于
- `lte` - 小于等于
- `between` - 在范围内（需要提供 [min, max] 数组）
- `in` - 在数组中
- `contains` - 包含（字符串）
- `startsWith` - 开头匹配（字符串）
- `endsWith` - 结尾匹配（字符串）

</details>

### 实例复用

<details>
<summary>查看用法与注意事项</summary>

```typescript
// 相同配置会返回同一实例
const storage1 = new IndexedDBStorage({
  dbName: 'my-app',
  storeName: 'users'
})

const storage2 = new IndexedDBStorage({
  dbName: 'my-app',
  storeName: 'users'
})

console.log(storage1 === storage2) // true

// 不同 storeName 会创建独立实例
const storage3 = new IndexedDBStorage({
  dbName: 'my-app',
  storeName: 'posts'
})

console.log(storage1 === storage3) // false

```

</details>

### 手动清理

<details>
<summary>查看用法与注意事项</summary>

```typescript
// 手动触发按已配置策略清理；未配置清理策略时无操作
await storage.cleanup()

// 获取记录数
const count = await storage.count()
console.log(`当前有 ${count} 条记录`)

```

</details>

### 批量写入与原子事务

<details>
<summary>批量操作、同库跨 store 事务与提交点</summary>

```ts
await drafts.bulkAdd([{ title: '初稿' }, { title: '待复核' }])

// orders 和 pending 在同一个 dbName 下，且两个 store 已完成 init()。
await orders.runInTransaction(
  'readwrite',
  async tx => {
    const orderId = await tx.save(order)
    await tx.forStore<{ orderId: IDBValidKey }>('pending').save({ orderId })
  },
  { stores: ['pending'] }
)
```

单个请求成功不等于事务成功。更新界面、发起网络同步等操作应放在外层 Promise 成功之后；在 scope 内只等待 IndexedDB 请求。

</details>

### 游标分页、监听与备份

<details>
<summary>使用已知键读取下一页、监听变更、原子替换导入</summary>

```ts
const page1 = await storage.query({ limit: 20 })
const last = page1.at(-1)?.id
const page2 = last === undefined ? [] : await storage.query({ after: last, limit: 20 })

const stop = storage.onWrite(event => {
  // event.source: 'local' 或 'remote'，不是跨设备同步。
  console.log(event.type, event.keys)
})
const values = await storage.exportData()
await storage.importData(values, { clearBefore: true })
stop()
```

替换导入失败保留原有记录。独立存储的 out-of-line 主键不包含在值导出中，需要应用自己保存键。

</details>

## API 文档

### 构造函数

<details>
<summary>存储、schema 与清理选项</summary>

```typescript
new IndexedDBStorage<T>(options: StorageOptions, storeConfig?: StoreConfig)

```

**参数：**

`options` (StorageOptions):

- `dbName` (string, 必填) - 数据库名称

- `storeName` (string, 必填) - 对象存储名称

- `maxRecords` (number, 可选) - 最大记录数，超出后触发清理。**不配置则不限制数量**

- `retentionTime` (number, 可选) - 数据保留时间（毫秒）。**不配置则不限制时间**

- `cleanupInterval` (number, 可选) - 自动清理间隔（毫秒）。**必须配置才会启动定时清理**

- `timestampIndexName` (string, 可选) - 时间戳索引名称（用于 `retentionTime` 过期清理，默认为 `'timestamp'`）

- `version` (number, 可选) - 目标 schema 版本（正整数）。配置后 `init()` 以 `max(当前版本, 该版本)` 打开：即使没有 schema 变更也会触发升级事件，供 `onUpgrade` 做纯数据迁移

- `onUpgrade` ((ctx: UpgradeContext) => void | Promise<void>, 可选) - 版本升级迁移钩子：在升级事务内、索引 schema 变更应用之后执行，用于旧数据结构迁移；全新数据库（oldVersion === 0）时可用于种子数据。ctx 内只允许等待 IndexedDB 请求。抛错、Promise 拒绝或请求队列耗尽后仍等待其他操作时，升级回滚，版本、结构与数据保持原样。升级被其他连接阻塞时，本次失败的请求不会事后修改数据库；关闭占用连接后重新调用 `init()`。

独立写操作在原生事务提交后才成功并通知监听器；`runInTransaction` 内部单项操作在请求成功时返回，以便继续排队。整个事务是否提交，以外层 Promise 为准。

`storeConfig` (StoreConfig, 可选):

- `storeName` (string, 必填) - 对象存储名称

- `keyPath` (string, 可选) - 主键字段名。**不配置则使用 out-of-line keys**

- `autoIncrement` (boolean, 可选) - 是否自动递增。**默认为 true**

- `indexes` (IndexConfig[], 可选) - 索引配置数组

</details>

### 实例方法

#### `async init(): Promise<void>`

<details>
<summary>查看参数、返回值与行为</summary>

初始化数据库。支持重复调用，只会初始化一次。

</details>

#### `async save(data: T): Promise<IDBValidKey>`

<details>
<summary>查看参数、返回值与行为</summary>

保存数据。返回生成的主键。

</details>

#### `async update(data: T): Promise<IDBValidKey>`

<details>
<summary>查看参数、返回值与行为</summary>

更新数据。返回主键。

</details>

#### `async query(options?: QueryOptions): Promise<T[]>`

<details>
<summary>查看参数、返回值与行为</summary>

查询数据。

**QueryOptions:**

- `limit` (number) - 返回数量限制

- `offset` (number) - 偏移量

- `indexName` (string) - 使用的索引名称

- `range` (IDBKeyRange) - 查询范围

- `after` (IDBValidKey) - keyset 分页：从该键之后开始遍历（不含该键）。作用于主键或 `indexName` 索引键。**与 `range` 互斥**

- `before` (IDBValidKey) - keyset 分页：遍历到该键之前结束（不含该键）。配合 `direction: 'prev'` 可实现降序翻页

- `direction` (IDBCursorDirection) - 游标遍历方向（**仅在同时提供 `where` 或 `filter`、或使用 `after`/`before` 时生效**，否则走 getAll 路径，该选项被忽略并输出警告）

- `where` (WhereCondition | WhereCondition[]) - 查询条件（支持多条件，AND 语义）

- `sort` (SortOption | SortOption[]) - 排序选项（支持多字段排序，在 `finishQuery` 阶段应用）

- `filter` ((item: T) => boolean) - 自定义过滤函数

**WhereCondition:**

- `field` (string) - 字段名（支持嵌套字段如 `user.address.city`）

- `operator` (QueryOperator) - 操作符（eq、ne、gt、gte、lt、lte、between、in、contains、startsWith、endsWith）

- `value` (unknown) - 比较值

**SortOption:**

- `field` (string) - 排序字段名

- `order` ('asc' | 'desc') - 排序方向

</details>

#### `async get(key: IDBValidKey): Promise<T | undefined>`

<details>
<summary>查看参数、返回值与行为</summary>

根据主键获取单条数据。

</details>

#### `async delete(key: IDBValidKey): Promise<void>`

<details>
<summary>查看参数、返回值与行为</summary>

根据主键删除数据。

</details>

#### `async clear(): Promise<void>`

<details>
<summary>查看参数、返回值与行为</summary>

清空所有数据。

</details>

#### `async count(): Promise<number>`

<details>
<summary>查看参数、返回值与行为</summary>

获取记录总数。

</details>

#### `async bulkAdd(items: T[]): Promise<IDBValidKey[]>`

<details>
<summary>查看参数、返回值与行为</summary>

批量插入（单事务，全有或全无）。任一记录写入失败时整个批次回滚并以首个错误 reject。返回与输入顺序一致的主键数组。

</details>

#### `async bulkPut(items: T[]): Promise<IDBValidKey[]>`

<details>
<summary>查看参数、返回值与行为</summary>

批量 upsert（单事务，全有或全无）。返回主键数组。

</details>

#### `async bulkDelete(keys: IDBValidKey[]): Promise<number>`

<details>
<summary>查看参数、返回值与行为</summary>

批量删除（单事务）。返回实际删除的记录数（删除不存在的 key 不算错误）。

</details>

#### `async getMany(keys: IDBValidKey[]): Promise<(T | undefined)[]>`

<details>
<summary>查看参数、返回值与行为</summary>

批量获取（单事务）。结果与输入顺序一致，不存在的 key 对应 `undefined`。

</details>

#### `async iterate(onItem, options?): Promise<number>`

<details>
<summary>查看参数、返回值与行为</summary>

流式遍历：游标逐条回调，不在内存中累积全量结果，适合大数据量导出/批处理。`onItem(item, key)` 的 `key` 为记录主键，返回 `false` 可提前终止。不支持 `sort`。

</details>

#### `async deleteMany(options?): Promise<number>`

<details>
<summary>查看参数、返回值与行为</summary>

按查询条件批量删除（单事务），支持全部 QueryOptions（`sort`+`limit` 可实现"删除最旧的 N 条"）。不带条件时删除所有记录；与 `clear()` 不同，会返回删除数并在提交后通知所删主键。

</details>

#### `async queryKeys(options?): Promise<IDBValidKey[]>`

<details>
<summary>查看参数、返回值与行为</summary>

始终返回记录主键，不支持 `sort`。不需要筛选时可直接读取键；`where` 或 `filter` 可能需要读取记录值。

</details>

#### `async exportData(): Promise<T[]>`

<details>
<summary>查看参数、返回值与行为</summary>

导出全部记录（备份 / 跨存储迁移）。内联 keyPath 存储可经 `importData` 无损恢复；out-of-line keys 存储导出的是值本身，键无法恢复。

</details>

#### `async importData(items, options?): Promise<number>`

<details>
<summary>查看参数、返回值与行为</summary>

导入记录（单事务 bulkPut 覆盖写，内联 keyPath 主键保留）。`options.clearBefore: true` 时在同一事务内清空再导入（全量恢复）；失败会保留旧记录。返回写入条数。

</details>

#### `onWrite(listener): () => void`

<details>
<summary>查看参数、返回值与行为</summary>

订阅写入事件（本地写入 + 其他标签页经 BroadcastChannel 同步的写入）。返回取消订阅函数。

事件结构：`{ storeName, type: 'add' | 'put' | 'delete' | 'bulkAdd' | 'bulkPut' | 'bulkDelete' | 'clear' | 'cleanup', keys?, source: 'local' | 'remote' }`。自动清理删除的数据会以 `cleanup` 类型发出。

</details>

#### `async runInTransaction<R>(mode, scope, options?): Promise<R>`

<details>
<summary>查看参数、返回值与行为</summary>

在单个事务中原子执行一组操作。scope 接收共享同一事务的操作集（`get`/`getMany`/`save`/`update`/`bulkAdd`/`bulkPut`/`delete`/`bulkDelete`/`count`/`query`/`forStore`），任何失败都会回滚全部写入。

⚠️ scope 内只允许 await IndexedDB 请求；await 非 IDB 异步操作（fetch/setTimeout 等）会导致事务自动提交（IndexedDB 规范行为），后续请求将抛出 InvalidStateError。

`options.stores` 可声明同库内其他 store，配合 `tx.forStore(name)` 实现跨 store 原子写入：

```typescript
await orders.runInTransaction('readwrite', async tx => {
  await tx.save(order)
  await tx.forStore('stocks').update({ item: order.item, qty: 3 })
}, { stores: ['stocks'] })
```

</details>

#### `async cleanup(): Promise<void>`

<details>
<summary>查看参数、返回值与行为</summary>

手动触发清理操作。

</details>

#### `stopCleanupTimer(): void`

<details>
<summary>查看参数、返回值与行为</summary>

停止定期清理定时器。停止后仍可通过 `cleanup()` 手动触发清理。通常无需直接调用，`close()` / `destroy()` 内部会自动停止。

</details>

#### `close(): void`

<details>
<summary>查看参数、返回值与行为</summary>

关闭数据库连接。若在 `init()` 进行中调用，会使正在进行的连接失效，避免竞态泄漏。

</details>

#### `destroy(): void`

<details>
<summary>查看参数、返回值与行为</summary>

销毁实例（关闭连接并从单例缓存中移除）。

</details>

### 静态方法

#### `static clearInstance(options?: StorageOptions): void`

<details>
<summary>查看参数、返回值与行为</summary>

清除指定的实例缓存。不传参数则清除所有实例。

</details>

#### `static async requestPersistence(): Promise<boolean | null>`

<details>
<summary>查看参数、返回值与行为</summary>

请求将当前源（origin）标记为持久化存储，降低浏览器在存储压力下驱逐数据的概率。对 Safari ITP 的"7 天不活跃清除"无效。环境不支持时返回 `null`。

</details>

#### `static async isPersistent(): Promise<boolean | null>`

<details>
<summary>查看参数、返回值与行为</summary>

查询当前源是否已被标记为持久化存储。环境不支持时返回 `null`。

</details>

#### `static async estimate(): Promise<StorageEstimate | null>`

<details>
<summary>查看参数、返回值与行为</summary>

查询当前源的存储配额与用量（origin 级别，非单库）。环境不支持时返回 `null`。

</details>

## 📁 项目结构

<details>
<summary>源码模块</summary>

```text
src/
├── core/
│   ├── config-manager.ts    # 配置管理
│   └── data-operations.ts   # CRUD 操作
├── managers/
│   ├── instance.ts          # 实例管理
│   ├── database.ts          # 数据库初始化
│   └── cleanup.ts           # 清理管理
├── types/
│   ├── config.ts            # 配置类型
│   ├── operations.ts        # 操作类型
│   └── storage.ts           # 存储类型
├── storage.ts               # 主存储类
└── index.ts                 # 入口导出

```

</details>

## 💡 使用场景

<details>
<summary>保存哪些本地数据</summary>

- **用户数据缓存** - 离线优先的应用

- **表单草稿** - 防止数据丢失

- **聊天记录** - 本地消息存储

- **购物车** - 跨会话持久化

- **日志收集** - 客户端日志

- **文件管理** - 上传文件元数据

- **游戏存档** - 本地进度保存

</details>

## 🌐 浏览器兼容性

<details>
<summary>浏览器 API 与降级行为</summary>

现代浏览器需要 IndexedDB；跨标签页通知依赖 BroadcastChannel（缺失时仅本地通知），持久化与用量查询依赖 StorageManager（缺失时返回 `null`）。隐私模式、权限政策、配额和清理策略可能限制可用性。请以自己的运行环境验证为准，勿把浏览器本地数据视为备份。

</details>

## 📚 示例

<details>
<summary>示例与查询指南</summary>

查看 [examples](./examples) 目录获取更多示例：

- [basic.html](./examples/basic.html) - 基础 CRUD 操作

- [logger.html](./examples/logger.html) - 日志系统示例

- [bulk-transaction.html](./examples/bulk-transaction.html) - 批量操作、事务、keyset 分页、跨标签页事件
- [advanced-query.html](./examples/advanced-query.html) - 查询组合与游标
- [高级查询指南](./docs/advanced-query.zh-CN.md)

</details>

## 🔧 开发

<details>
<summary>安装依赖、测试和构建</summary>

```bash

# 安装依赖

npm install

# 运行测试

npm test

# 构建

npm run build

# 代码检查

npm run lint

# 格式化

npm run format

```

</details>

## 异常与恢复

<details>
<summary>阻塞升级、事务回滚与存储限制</summary>

| 情况 | 处理方式 |
| --- | --- |
| 升级被其他连接阻塞 | 关闭占用本库的连接后重试，失败的请求不会随后写入。 |
| 请求或迁移失败 | 以外层事务结果为准；不要在事务内等待网络、定时器等外部操作。 |
| 值无法克隆 | 先转换为普通可克隆数据，如 Vue 的 `toRaw`；函数、代理不能直接保存。 |
| 配额不足或存储被清除 | 保持备份或同步；`requestPersistence()` 是请求，不是保证。 |

</details>

## 许可证

MIT © [chaeco](https://github.com/chaeco)

