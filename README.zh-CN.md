# @chaeco/indexed-db-storage

[![npm version](https://img.shields.io/npm/v/@chaeco/indexed-db-storage.svg)](https://www.npmjs.com/package/@chaeco/indexed-db-storage)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

[English](./README.md) | 简体中文

通用 IndexedDB 存储解决方案，为浏览器端提供强大的持久化存储能力。

**0.3.1：** 独立写入成功表示事务已提交；替换导入失败时会保留原记录。详见[更新日志](./CHANGELOG.md)。

## ✨ 特性

- 🎯 **通用存储** - 支持 IndexedDB 可结构化克隆的数据；函数、响应式代理不能直接存储

- 🔍 **强大查询** - 支持 where 条件、多字段排序、自定义过滤等高级查询；范围条件自动编译为 `IDBKeyRange` 下推到索引（Dexie 式优化）

- ⚡ **批量与原子操作** - `bulkAdd`/`bulkPut`/`bulkDelete` 单事务批量读写，`runInTransaction` 原子事务

- 📄 **高效分页** - keyset 分页（`after`/`before`），无限滚动不受 offset 性能惩罚

- 🔔 **跨标签页事件** - `onWrite` 订阅写入事件，基于 BroadcastChannel 跨标签页同步

- 🔒 **类型安全** - 完整的 TypeScript 泛型支持

- 🔄 **单例模式** - 基于 `dbName` + `storeName` 组合自动管理实例，相同配置复用同一连接

- 🧹 **自动清理** - 可配置的数据清理机制（按时间/数量）

- ⚙️ **灵活配置** - 自定义 keyPath、索引等数据库配置；已有 store 的新增/变更索引会在下次 `init()` 时自动升级

- 📦 **零依赖** - 无外部依赖，轻量级设计

- 🚀 **现代化** - 基于 Promise 的异步 API

- ✅ **测试完善** - 覆盖事务提交与回滚、跨 store 写入、升级阻塞及查询边界

## 安装

```bash
npm install @chaeco/indexed-db-storage
```

## 模块格式

同时提供 **ESM**（`import`）与 **CommonJS**（`require`）两种构建产物，适用于浏览器、打包器、服务端渲染（SSR）及 Node.js 工具链：

```typescript
import { IndexedDBStorage } from '@chaeco/indexed-db-storage' // ESM
const { IndexedDBStorage } = require('@chaeco/indexed-db-storage') // CommonJS
```

## 快速开始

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
await storage.save({
  name: 'John Doe',
  email: 'john@example.com',
  createdAt: Date.now()
})

// 查询数据
const users = await storage.query({ limit: 10 })

// 获取单条数据
const user = await storage.get(1)

// 更新数据
await storage.update({
  id: 1,
  name: 'Jane Doe',
  email: 'jane@example.com',
  createdAt: Date.now()
})

// 删除数据
await storage.delete(1)

// 清空所有数据
await storage.clear()

```

## 高级用法

### 自动清理配置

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

### 自定义数据库配置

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

### 使用索引查询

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

### 高级查询（where 条件）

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

```

### 实例复用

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

### 手动清理

```typescript
// 手动触发清理（不需要配置自动清理参数）
await storage.cleanup()

// 获取记录数
const count = await storage.count()
console.log(`当前有 ${count} 条记录`)

```

## API 文档

### 构造函数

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

### 实例方法

#### `async init(): Promise<void>`

初始化数据库。支持重复调用，只会初始化一次。

#### `async save(data: T): Promise<IDBValidKey>`

保存数据。返回生成的主键。

#### `async update(data: T): Promise<IDBValidKey>`

更新数据。返回主键。

#### `async query(options?: QueryOptions): Promise<T[]>`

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

#### `async get(key: IDBValidKey): Promise<T | undefined>`

根据主键获取单条数据。

#### `async delete(key: IDBValidKey): Promise<void>`

根据主键删除数据。

#### `async clear(): Promise<void>`

清空所有数据。

#### `async count(): Promise<number>`

获取记录总数。

#### `async bulkAdd(items: T[]): Promise<IDBValidKey[]>`

批量插入（单事务，全有或全无）。任一记录写入失败时整个批次回滚并以首个错误 reject。返回与输入顺序一致的主键数组。

#### `async bulkPut(items: T[]): Promise<IDBValidKey[]>`

批量 upsert（单事务，全有或全无）。返回主键数组。

#### `async bulkDelete(keys: IDBValidKey[]): Promise<number>`

批量删除（单事务）。返回实际删除的记录数（删除不存在的 key 不算错误）。

#### `async getMany(keys: IDBValidKey[]): Promise<(T | undefined)[]>`

批量获取（单事务）。结果与输入顺序一致，不存在的 key 对应 `undefined`。

#### `async iterate(onItem, options?): Promise<number>`

流式遍历：游标逐条回调，不在内存中累积全量结果，适合大数据量导出/批处理。`onItem(item, key)` 的 `key` 为记录主键，返回 `false` 可提前终止。不支持 `sort`。

#### `async deleteMany(options?): Promise<number>`

按查询条件批量删除（单事务），支持全部 QueryOptions（`sort`+`limit` 可实现"删除最旧的 N 条"）。不带条件时等价于 `clear()`。返回实际删除数。

#### `async queryKeys(options?): Promise<IDBValidKey[]>`

只查询键、不反序列化记录值，适合存在性检查/批量取 ID。始终返回记录主键。不支持 `sort`。

#### `async exportData(): Promise<T[]>`

导出全部记录（备份 / 跨存储迁移）。内联 keyPath 存储可经 `importData` 无损恢复；out-of-line keys 存储导出的是值本身，键无法恢复。

#### `async importData(items, options?): Promise<number>`

导入记录（单事务 bulkPut 覆盖写，内联 keyPath 主键保留）。`options.clearBefore: true` 时在同一事务内清空再导入（全量恢复）；失败会保留旧记录。返回写入条数。

#### `onWrite(listener): () => void`

订阅写入事件（本地写入 + 其他标签页经 BroadcastChannel 同步的写入）。返回取消订阅函数。

事件结构：`{ storeName, type: 'add' | 'put' | 'delete' | 'bulkAdd' | 'bulkPut' | 'bulkDelete' | 'clear' | 'cleanup', keys?, source: 'local' | 'remote' }`。自动清理删除的数据会以 `cleanup` 类型发出。

#### `async runInTransaction<R>(mode, scope, options?): Promise<R>`

在单个事务中原子执行一组操作。scope 接收共享同一事务的操作集（`get`/`getMany`/`save`/`update`/`bulkAdd`/`bulkPut`/`delete`/`bulkDelete`/`count`/`query`/`forStore`），任何失败都会回滚全部写入。

⚠️ scope 内只允许 await IndexedDB 请求；await 非 IDB 异步操作（fetch/setTimeout 等）会导致事务自动提交（IndexedDB 规范行为），后续请求将抛出 InvalidStateError。

`options.stores` 可声明同库内其他 store，配合 `tx.forStore(name)` 实现跨 store 原子写入：

```typescript
await orders.runInTransaction('readwrite', async tx => {
  await tx.save(order)
  await tx.forStore('stocks').update({ item: order.item, qty: 3 })
}, { stores: ['stocks'] })
```

#### `async cleanup(): Promise<void>`

手动触发清理操作。

#### `stopCleanupTimer(): void`

停止定期清理定时器。停止后仍可通过 `cleanup()` 手动触发清理。通常无需直接调用，`close()` / `destroy()` 内部会自动停止。

#### `close(): void`

关闭数据库连接。若在 `init()` 进行中调用，会使正在进行的连接失效，避免竞态泄漏。

#### `destroy(): void`

销毁实例（关闭连接并从单例缓存中移除）。

### 静态方法

#### `static clearInstance(options?: StorageOptions): void`

清除指定的实例缓存。不传参数则清除所有实例。

#### `static async requestPersistence(): Promise<boolean | null>`

请求将当前源（origin）标记为持久化存储，降低浏览器在存储压力下驱逐数据的概率。对 Safari ITP 的"7 天不活跃清除"无效。环境不支持时返回 `null`。

#### `static async isPersistent(): Promise<boolean | null>`

查询当前源是否已被标记为持久化存储。环境不支持时返回 `null`。

#### `static async estimate(): Promise<StorageEstimate | null>`

查询当前源的存储配额与用量（origin 级别，非单库）。环境不支持时返回 `null`。

## 📁 项目结构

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

## 💡 使用场景

- **用户数据缓存** - 离线优先的应用

- **表单草稿** - 防止数据丢失

- **聊天记录** - 本地消息存储

- **购物车** - 跨会话持久化

- **日志收集** - 客户端日志

- **文件管理** - 上传文件元数据

- **游戏存档** - 本地进度保存

## 🌐 浏览器兼容性

| 浏览器  | 最低版本 |
| ------- | ------- |
| Chrome  | 11+ ✅  |
| Firefox | 10+ ✅  |
| Safari  | 10+ ✅  |
| Edge    | 15+ ✅  |
| Opera   | 15+ ✅  |
| IE      | ❌ 不支持 |

## 📚 示例

查看 [examples](./examples) 目录获取更多示例：

- [basic.html](./examples/basic.html) - 基础 CRUD 操作

- [logger.html](./examples/logger.html) - 日志系统示例

- [bulk-transaction.html](./examples/bulk-transaction.html) - 批量操作、事务、keyset 分页、跨标签页事件

## 🔧 开发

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

MIT © [chaeco](https://github.com/chaeco)

