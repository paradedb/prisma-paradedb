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

The official [Prisma](https://www.prisma.io/) integration for ParadeDB. Get started with the [setup guide](https://www.paradedb.com/docs/start/connect-your-app#prisma).

## Requirements & Compatibility

| Component            | Supported |
| -------------------- | --------- |
| Node                 | 22.18+    |
| Prisma               | 8.0.1+    |
| PostgreSQL           | 15+       |
| ParadeDB / pg_search | 0.28.1+   |

## Declare a search index in your Prisma contract

Register `@paradedb/prisma-paradedb/control` in your Prisma config and `@paradedb/prisma-paradedb/runtime` when creating the client. With this contract, `prisma db init` installs `pg_search` and creates the index. The database server must have the extension available.

```prisma
// use prisma-8

capabilities {
  +postgres15
  +postgresDriver
}

namespace paradedb {
  extension pg_search {}
}

model Product {
  id Int @id
  description String
  embedding paradedb.Vector(8)

  @@index(name: "products_search", type: "paradedb", expression: sql`id, description, embedding pdb.vector_cosine_ops`)
}
```

Run `prisma contract emit`, `prisma db init` and `prisma db verify` on a new database. Use the index name from the contract to search and rank products.

```ts
const products = db.orm.public.Product;
await products.using.products_search("what's new?").limit(5).all();
await products.using
  .products_search("description:shoes", { parse: true })
  .limit(5)
  .all();

await products.using
  .embedding_nearest([1, 2, 3, 4, 5, 6, 7, 8], { metric: "cosine" })
  .limit(5)
  .all();
```

Match the metric to your index. Use `"l2"` (the default), `"cosine"`, or `"ip"` (negative inner product). Set `maxDistance` alongside `metric` to filter by the same distance.

## Hybrid search

After a full join of the text and vector results, use `search.rrf` in the select callback. Each branch contributes its weight divided by 60 plus its rank. Missing rows contribute zero.

```ts
const score = search.rrf([
  { id: f.text.id, orderBy: f.text.score, direction: "desc" },
  { id: f.vector.id, orderBy: f.vector.distance, weight: 0.7 },
]);
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, running tests, linting, and the PR workflow.

## Support

If you're missing a feature or have found a bug, please open a [GitHub Issue](https://github.com/paradedb/prisma-paradedb/issues/new/choose). For community support, join the [ParadeDB Slack Community](https://paradedb.com/slack).

## License

ParadeDB for Prisma is licensed under the [MIT License](LICENSE).
