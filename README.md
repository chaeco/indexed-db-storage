# @chaeco/indexed-db-storage

[![npm version](https://img.shields.io/npm/v/@chaeco/indexed-db-storage.svg)](https://www.npmjs.com/package/@chaeco/indexed-db-storage)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

[简体中文](./README.zh-CN.md) · [Project site](https://chaeco.github.io/indexed-db-storage/en/) · [Install](#installation) · [Quick start](#quick-start) · [API](#api) · [Errors and recovery](#errors-and-recovery) · [Changelog](./CHANGELOG.md)

TypeScript storage for browser IndexedDB: offline drafts, pending-sync queues and local caches with indexed queries and atomic writes across stores.

**0.3.1:** Standalone write success now means the transaction committed. If a replacement import fails, the previous records stay intact. [Release notes](./CHANGELOG.md).

<details open>
<summary><strong>Architecture · From application calls to local transactions</strong></summary>

```mermaid
flowchart TD
    App["Browser application"] --> API["IndexedDBStorage"]
    API --> Init["init: open, inspect schema, upgrade"]
    API --> Read["Read: primary key, index or cursor"]
    API --> Write["Write: standalone or multi-store transaction"]
    Init --> DB[("IndexedDB")]
    Read --> DB
    Write --> DB
    DB --> Commit{"Write transaction committed?"}
    Commit -->|Yes| Event["Local onWrite / optional cross-tab broadcast"]
    Commit -->|No| Rollback["Rollback; no write event"]
```

Cross-tab notifications carry write events, not data uploads or replication. Stores must belong to the same database to share one transaction.

</details>

## ✨ Features

<details>
<summary>Capabilities and boundaries</summary>

- 🎯 **Universal Storage** - Stores structured-cloneable values supported by IndexedDB; functions and reactive proxies are not storable.
- 🔍 **Powerful Querying** - Supports `where` conditions, multi-field sorting, custom filtering, and complex range queries. Range conditions are compiled to `IDBKeyRange` and pushed down to indexes (Dexie-style) when a matching index or inline key path can be used.
- ⚡ **Bulk & Atomic Operations** - `bulkAdd`/`bulkPut`/`bulkDelete` in a single transaction, plus `runInTransaction` for atomic multi-step writes.
- 📄 **Efficient Pagination** - Keyset pagination (`after`/`before`) bounds the cursor by a known key, without skipping earlier rows using an offset.
- 🔔 **Cross-Tab Events** - `onWrite` subscription with BroadcastChannel-based sync across tabs.
- 🔒 **Type Safe** - Full TypeScript generic support for robust data handling.
- 🔄 **Singleton Pattern** - Reuses the first instance for each `dbName` + `storeName`; destroy it before changing configuration.
- 🧹 **Auto Cleanup** - Configurable data retention mechanisms based on capacity or age.
- ⚙️ **Flexible Configuration & Migrations** - Customize `keyPath`, indexes, and other database settings. New or changed index definitions are applied automatically on the next `init()`, with an `onUpgrade` hook for data migrations. Connections auto-reopen after yielding to cross-tab upgrades (autoOpen).
- 📦 **Zero Dependencies** - Lightweight design with no external dependencies.
- 🚀 **Modern API** - Promise-based asynchronous API for seamless integration with `async/await`.
- ✅ **Well Tested** - Tests cover commit/rollback, cross-store writes, blocked upgrades and query edge cases.

</details>

## Installation

<details open>
<summary>Install the npm package</summary>

```bash
npm install @chaeco/indexed-db-storage
```

</details>

## Module Formats

<details open>
<summary>ESM, CommonJS and runtime requirements</summary>

The package ships both **ESM** (`import`) and **CommonJS** (`require`) builds, for browser applications and package tooling. SSR can import the module, but calling `init()` requires IndexedDB; tests may supply a compatible implementation:

```typescript
import { IndexedDBStorage } from '@chaeco/indexed-db-storage' // ESM
const { IndexedDBStorage } = require('@chaeco/indexed-db-storage') // CommonJS
```

</details>

## Quick Start

<details open>
<summary>Open, write, query and close a store</summary>

```typescript
import { IndexedDBStorage } from '@chaeco/indexed-db-storage'

// Define data type
interface User {
  id?: number
  name: string
  email: string
  createdAt: number
}

// Create storage instance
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

// Initialize
await storage.init()

// Save data
const id = await storage.save({
  name: 'John Doe',
  email: 'john@example.com',
  createdAt: Date.now()
})

// Query data
const users = await storage.query({ limit: 10 })

// Get single record
const user = await storage.get(id)

// Update data
await storage.update({
  id: Number(id),
  name: 'Jane Doe',
  email: 'jane@example.com',
  createdAt: Date.now()
})

// Delete record
await storage.delete(id)

// Clear all data
// await storage.clear()
storage.destroy()
```

</details>

## Advanced Usage

### Auto Cleanup Configuration

<details>
<summary>View example and notes</summary>

```typescript
// Storage with auto-cleanup
const storage = new IndexedDBStorage<Log>(
  {
    dbName: 'app-logs',
    storeName: 'logs',
    maxRecords: 1000,                       // Optional: Keep at most 1000 records
    retentionTime: 7 * 24 * 60 * 60 * 1000, // Optional: Keep records for 7 days
    cleanupInterval: 60 * 60 * 1000,        // Optional: Run cleanup every hour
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

/**
 * Note:
 * - Cleanup logic is triggered ONLY if maxRecords or retentionTime is set.
 * - Periodic cleanup starts ONLY if cleanupInterval is provided.
 */
```

</details>

### Custom Database Configuration

<details>
<summary>View example and notes</summary>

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

### Querying with Indexes

<details>
<summary>View example and notes</summary>

```typescript
// Query by index
const products = await storage.query({
  indexName: 'category',
  range: IDBKeyRange.only('electronics'),
  limit: 20
})

// Range query
const expensiveProducts = await storage.query({
  indexName: 'price',
  range: IDBKeyRange.lowerBound(1000),
  limit: 10
})
```

</details>

### Advanced Query (where conditions)

<details>
<summary>View example and notes</summary>

```typescript
// 1. Equality check
const results = await storage.query({
  where: { field: 'age', operator: 'eq', value: 25 }
})

// 2. Comparison/Range
const results = await storage.query({
  where: { field: 'age', operator: 'gt', value: 30 } // > 30
})

const results = await storage.query({
  where: { field: 'age', operator: 'between', value: [25, 35] } // range [25, 35]
})

// 3. String operators
const results = await storage.query({
  where: { field: 'name', operator: 'contains', value: 'hn' } // e.g. "John"
})

const results = await storage.query({
  where: { field: 'name', operator: 'startsWith', value: 'Jo' } // Starts with "Jo"
})
```

For more details, see the [Advanced Query Documentation](./docs/advanced-query.md).

</details>

### Bulk Operations

<details>
<summary>View example and notes</summary>

```typescript
// Insert many records in ONE transaction (all-or-nothing)
const keys = await storage.bulkAdd(users)

// Upsert many records in ONE transaction
await storage.bulkPut(users)

// Delete many records by key, returns the number actually deleted
const deleted = await storage.bulkDelete([1, 2, 3])

// Batch read in one transaction; missing keys map to undefined
const found = await storage.getMany([1, 2, 3])
```

</details>

### Atomic Transactions

<details>
<summary>View example and notes</summary>

```typescript
// All writes share one IDBTransaction — any failure rolls back everything.
// Note: only await IDB requests inside the scope (see JSDoc for details).
await storage.runInTransaction('readwrite', async tx => {
  await tx.save(draft)
  await tx.update({ ...existingDraft, archived: true })
})
```

</details>

### Keyset Pagination (infinite scroll)

<details>
<summary>View example and notes</summary>

```typescript
// First page
const page1 = await storage.query({ limit: 20 })

// Next page — use the previous page’s final key; guard empty pages in the UI
const page2 = await storage.query({ after: page1[page1.length - 1].id, limit: 20 })

// Previous page (descending)
const prev = await storage.query({
  before: page1[0].id,
  direction: 'prev',
  limit: 20,
})
```

</details>

### Streaming Iteration & Bulk Delete by Query

<details>
<summary>View example and notes</summary>

```typescript
// Stream through all records without loading everything into memory
await storage.iterate((user, key) => {
  console.log(user.name, key)
})

// Delete by condition in one transaction (e.g. purge a conversation)
await storage.deleteMany({ where: { field: 'channelId', operator: 'eq', value: channelId } })

// Return primary keys; filters may still inspect record values
const ids = await storage.queryKeys({ where: { field: 'active', operator: 'eq', value: true } })
```

</details>

### Cross-Tab Write Events

<details>
<summary>View example and notes</summary>

```typescript
// Fires for local writes and writes from other tabs (BroadcastChannel)
const off = storage.onWrite(event => {
  // event: { storeName, type, keys?, source: 'local' | 'remote' }
  refreshUI()
})

// Stop listening
off()
```

</details>

### Storage Quota & Persistence

<details>
<summary>View example and notes</summary>

```typescript
// Ask the browser to keep this origin's storage (best-effort)
await IndexedDBStorage.requestPersistence()

// Origin-level quota usage
const { usage, quota } = (await IndexedDBStorage.estimate()) ?? {}
```

</details>

### Data Migrations

<details>
<summary>View example and notes</summary>

```typescript
const storage = new IndexedDBStorage<User>(
  {
    dbName: 'my-app',
    storeName: 'users',
    // Bump to trigger the upgrade event, even without schema changes
    version: 2,
    // Runs inside the upgrade transaction, after index changes are applied.
    // Seed new databases (oldVersion === 0) or migrate old record shapes.
    onUpgrade: async ctx => {
      const store = ctx.tx.objectStore('users')
      const all = await new Promise<User[]>((resolve, reject) => {
        const req = store.getAll()
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      // Queue native IDB requests synchronously; init() awaits the upgrade commit.
      for (const record of all) store.put({ ...record, migratedAt: Date.now() })
    },
  }
  // ...
)
```

Only await IndexedDB requests inside `onUpgrade`. A thrown error or a rejected migration rolls back the schema, version and records. Waiting on unrelated work after the IDB queue drains aborts initialization; finish that work before calling `init()`. A blocked upgrade rejects without applying changes later. Close competing connections and call `init()` again.

Standalone writes resolve and notify listeners only after the transaction commits. Inside `runInTransaction`, each operation resolves at request success so you can enqueue more operations; await the outer promise to observe the commit.

</details>

### Cross-Store Atomic Transactions

<details>
<summary>View example and notes</summary>

```typescript
// One transaction spanning two stores of the same database
await orders.runInTransaction(
  'readwrite',
  async tx => {
    await tx.save(order)
    const stocks = tx.forStore<{ item: string; qty: number }>('stocks')
    const stock = await stocks.get(order.item)
    if (!stock || stock.qty < 2) throw new Error('Insufficient stock')
    await stocks.update({ ...stock, qty: stock.qty - 2 })
  },
  { stores: ['stocks'] }
)
```

</details>

### Backup & Restore

<details>
<summary>View example and notes</summary>

```typescript
const snapshot = await storage.exportData()      // all record values
await storage.importData(snapshot, { clearBefore: true }) // atomic replacement: failure leaves the old records intact
```

</details>

## API

<details>
<summary>Public exports, operations and platform requirements</summary>

The runtime export is `IndexedDBStorage`. Public types include `StorageOptions`, `StoreConfig`, `IndexConfig`, `CleanupConfig`, `UpgradeContext`, `QueryOptions`, `WhereCondition`, `QueryOperator`, `SortOption`, `IStorage`, `ITransactionScope` and `StorageWriteEvent`, plus the compatibility aliases `IndexedDBStorageOptions` and `IndexedDBQueryOptions`.

| Area | API | Contract |
| --- | --- | --- |
| Lifecycle | `new IndexedDBStorage(options, storeConfig?)`, `init()`, `close()`, `destroy()`, `clearInstance()` | Await initialization; close releases the connection, destroy also removes instance reuse. |
| Records | `save`, `update`, `delete`, `clear`, `get`, `count` | Save inserts; update replaces or inserts by primary key. |
| Batch and transactions | `bulkAdd`, `bulkPut`, `bulkDelete`, `runInTransaction` | Independent bulk writes commit atomically; scoped requests remain composable until the outer transaction settles. |
| Query | `query`, `getMany`, `queryKeys`, `iterate`, `deleteMany` | Keys are primary keys; predicates or custom filters can still require reading values. |
| Data lifetime | `exportData`, `importData`, `cleanup`, `stopCleanupTimer` | In-line keys can round-trip; separately stored keys are not included in the export. |
| Events and quota | `onWrite`, `requestPersistence`, `isPersistent`, `estimate` | BroadcastChannel and StorageManager are optional browser APIs. |

See the [detailed API reference](./README.zh-CN.md#api-文档) for option fields and method signatures. Use a modern browser with IndexedDB or inject a compatible test implementation.

</details>

## Examples

<details>
<summary>Offline drafts, advanced queries, application logs and atomic writes</summary>

- [Examples index](./examples/README.md)
- [Basic CRUD](./examples/basic.html), [client logs](./examples/logger.html), [batch writes and transactions](./examples/bulk-transaction.html), [advanced queries](./examples/advanced-query.html)
- [Advanced query guide](./docs/advanced-query.md)

Other useful local data: shopping carts, chat history, upload metadata and single-device game saves. Use separate server sync when those records must travel between devices.

</details>

## Errors and recovery

<details>
<summary>Blocked upgrades, rollbacks and storage limits</summary>

| Symptom | What to do |
| --- | --- |
| Another connection blocks the upgrade | Close competing connections and retry. The rejected attempt will not apply later. |
| A request or migration fails | Observe the outer transaction result; keep network requests and timers outside the transaction. |
| The value cannot be cloned | Extract plain, cloneable data (for example Vue's `toRaw`). Do not pass functions or proxies directly. |
| Quota is exhausted or storage is cleared | Keep backups or sync. A persistence request is not a guarantee against data loss. |

</details>

## License

MIT
