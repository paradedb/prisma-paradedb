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
| Prisma               | 8.0+      |
| PostgreSQL           | 15+       |
| ParadeDB / pg_search | 0.28.1+   |

Due to a [Prisma introspection bug](https://github.com/prisma/orm/pull/31449), version 0.3.0 cannot be loaded alongside Prisma's pgvector extension. You can still use existing pgvector columns with `indexing.pgvector({ dimensions: 8 })`.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, running tests, linting, and the PR workflow.

## Support

If you're missing a feature or have found a bug, please open a [GitHub Issue](https://github.com/paradedb/prisma-paradedb/issues/new/choose). For community support, join the [ParadeDB Slack Community](https://paradedb.com/slack).

## License

ParadeDB for Prisma is licensed under the [MIT License](LICENSE).
