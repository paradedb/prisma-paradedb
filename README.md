<h1 align="center">
  <a href="https://paradedb.com">
    <picture align=center>
      <source media="(prefers-color-scheme: dark)" srcset="https://github.com/paradedb/paradedb/raw/main/docs/logo/paradedb-logo-dark-large.svg">
      <source media="(prefers-color-scheme: light)" srcset="https://github.com/paradedb/paradedb/raw/main/docs/logo/paradedb-logo-light-large.svg">
      <img alt="The ParadeDB logo." src="https://github.com/paradedb/paradedb/raw/main/docs/logo/paradedb-logo-light-large.svg">
    </picture>
  </a>
  <br>
</h1>

<p align="center">
  <b>Just use Postgres</b><br/>
  One Postgres for your application data, full-text search, vector retrieval, and aggregations.
</p>

<h3 align="center">
  <a href="https://paradedb.com">Website</a> &bull;
  <a href="https://www.paradedb.com/docs/start/introduction">Docs</a> &bull;
  <a href="https://paradedb.com/slack/">Community</a> &bull;
  <a href="https://paradedb.com/blog/">Blog</a> &bull;
  <a href="https://www.paradedb.com/docs/project/changelog">Changelog</a>
</h3>

<p align="center">
  <a href="https://www.npmjs.com/package/@paradedb/prisma-paradedb"><img src="https://img.shields.io/npm/v/@paradedb/prisma-paradedb" alt="npm"></a>&nbsp;
  <a href="https://www.npmjs.com/package/@paradedb/prisma-paradedb"><img src="https://img.shields.io/node/v/@paradedb/prisma-paradedb" alt="Node Versions"></a>&nbsp;
  <a href="https://www.npmjs.com/package/@paradedb/prisma-paradedb"><img src="https://img.shields.io/npm/dm/@paradedb/prisma-paradedb" alt="Downloads"></a>&nbsp;
  <a href="https://codecov.io/gh/paradedb/prisma-paradedb"><img src="https://codecov.io/gh/paradedb/prisma-paradedb/graph/badge.svg" alt="Codecov"></a>&nbsp;
  <a href="https://github.com/paradedb/prisma-paradedb?tab=MIT-1-ov-file#readme"><img src="https://img.shields.io/github/license/paradedb/prisma-paradedb?color=blue" alt="License"></a>&nbsp;
  <a href="https://paradedb.com/slack"><img src="https://img.shields.io/badge/Join%20Slack-purple?logo=slack" alt="Community"></a>&nbsp;
  <a href="https://x.com/paradedb"><img src="https://img.shields.io/twitter/url?url=https%3A%2F%2Ftwitter.com%2Fparadedb&label=Follow%20%40paradedb" alt="Follow @paradedb"></a>
</p>

---

## ParadeDB for Prisma

The official [Prisma](https://www.prisma.io/) integration for ParadeDB.

## Requirements & Compatibility

| Component            | Supported |
| -------------------- | --------- |
| Node                 | 22.18+    |
| Prisma               | 8.0+      |
| PostgreSQL           | 15+       |
| ParadeDB / pg_search | 0.28.0+   |

## Getting Started

Use Node 22.18+ and Prisma ORM 8.0.0-rc.28. Keep the Prisma ORM packages on the same RC. The corresponding Prisma CLI version used here is 8.0.0-rc.39.

```bash
pnpm add @paradedb/prisma-paradedb
```

Register the default export from each entry point in your Prisma app:

| Entry point                         | Where to register it                                      |
| ----------------------------------- | --------------------------------------------------------- |
| `@paradedb/prisma-paradedb/control` | `extensions: [paradedb]` in your Prisma ORM configuration |
| `@paradedb/prisma-paradedb/pack`    | `extensions: { paradedb }` in `defineContract`            |
| `@paradedb/prisma-paradedb/runtime` | `extensions: [paradedb]` in `postgres`                    |

Add an index to your [model](tests/mock-items.ts):

```ts
constraints.index([cols.id, cols.description, cols.category], {
  name: "mock_items_idx",
  type: "paradedb",
  options: {},
});
```

Run `prisma contract emit` and apply the migration. For a new database, run `prisma db init`. Make sure `vector` is installed and `paradedb` is on the database search path so Prisma can verify `pg_search`.

Search with the [Prisma client](tests/db.ts):

```ts
const items = await db.orm.public.Item.where((item) =>
  item.description.paradeDbMatch("running"),
)
  .orderBy((item) => item.id.paradeDbScore().desc())
  .limit(10)
  .all();
```

Use the SQL query builder for [snippets, aggregations and vector search](tests/query.test.ts):

```ts
import { search } from "@paradedb/prisma-paradedb";

const plan = db.sql.public.mock_items
  .select("id")
  .select("snippet", (f) => search.snippet(f.description))
  .where((f) => search.matchAll(f.description, "running shoes"))
  .build();

const rows = await db.query(plan);
```

For expression indexes and vector operator classes, use `indexing.paradedbIndex` in a SQL migration. Prisma contract indexes accept plain columns.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, running tests, linting, and the PR workflow.

## Support

If you're missing a feature or have found a bug, please open a [GitHub Issue](https://github.com/paradedb/prisma-paradedb/issues/new/choose). For community support, join the [ParadeDB Slack Community](https://paradedb.com/slack).

## License

ParadeDB for Prisma is licensed under the [MIT License](LICENSE).

The bundled `pg_search` contract and migration data in `src/migrations` come from Prisma’s ParadeDB extension and are licensed under the [Apache License 2.0](LICENSE-APACHE).
