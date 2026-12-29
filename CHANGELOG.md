# Changelog

All notable changes to this project will be documented in this file. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.8.0] - 2026-12-29

### Added

- Combine search predicates with `pdb.dismax` and an optional tie breaker.
- Index JSON fields with ordered `pdb.json_dynamic` rules.

## [0.7.0] - 2026-12-26

### Added

- Pass `{ metric: "cosine" }` or `{ metric: "ip" }` to `<field>_nearest` for cosine or negative inner product. L2 remains the default.
- Declare `paradedb.Vector(8)` in Prisma schemas and use Prisma pgvector columns with ParadeDB distance functions.

### Changed

- **Breaking:** `.using.<index>(text)` searches for literal terms by default. Pass `{ parse: true }` to use query syntax.
- **Breaking:** Requires Prisma ORM 8.0.1 or a later 8.x release. Use the `prisma` CLI version that matches your Prisma ORM version.

## [0.6.0] - 2026-12-21

### Added

- Pass a Prisma table to `search.expand` to type-check the rule column name.

## [0.5.0] - 2026-12-20

### Added

- Create indexes directly with `indexing.createIndex`, including concurrent builds.
- Match numeric values with `search.termSet` or `fn.paradeDbTermSet` using a nonempty array of numbers or bigints.
- Inspect query plans with `diagnostics.explain` and index creation times with `diagnostics.indexCreatedAt`.
- Build bucket and metric aggregations with `facets` and read window results with `facets.extract`.

## [0.4.0] - 2026-12-18

### Changed

- **Breaking:** Requires Prisma ORM 8.0.0-rc.29. Use Prisma CLI 8.0.0-rc.45 and `@prisma/cli-engine` 0.12.2.

### Fixed

- ParadeDB and Prisma's pgvector extension can now use `pdb.vector(n)` and `vector(n)` in the same database.

## [0.3.0] - 2026-12-16

### Added

- Search and rank rows through `.using` by logical index name, including on tables without a primary key.
- Find nearest neighbors with `<field>_nearest` using L2 distance and an optional maximum distance.
- Use `paradeDbL2Distance`, `paradeDbCosineDistance` and `paradeDbInnerProduct` in Prisma queries.
- Resolve schema-qualified names for diagnostics with `indexing.qualifiedIndexName`.

### Changed

- **Breaking:** Diagnostics now require a Prisma client or transaction as the first argument. Replace `await db.query(diagnostics.verifyIndex(indexName).build(db.raw.sql))` with `await diagnostics.verifyIndex(db, indexName)`.
- **Breaking:** Require ParadeDB / pg_search 0.28.1 or newer.
- `vectorInfo`, `vectorConfig` and `vectorEstimatorInfo` now call the `pdb` functions instead of their deprecated `paradedb` equivalents.

### Fixed

- Return nullable types for missing snippets, snippet positions and distances involving nullable vectors.
- Check text and vector operands when building queries in TypeScript.

## [0.2.0] - 2026-12-15

### Added

- Resolve physical index names from Prisma contracts with `indexing.indexName`.
- Boost regex queries with `search.regex` and `fn.paradeDbRegex`.
- Support UUID, bigint, and text keys for scoring, score explanations, more-like-this, and match-all queries.
- Include router metadata in vector diagnostics.

### Fixed

- Verify Prisma migrations that use native `pdb.vector` columns alongside pgvector.
- Preserve the fuzzy transposition option when the prefix argument is omitted.
- Avoid stack overflows on large search term arrays.
- Reject duplicate aggregate filters.

## [0.1.1] - 2026-12-15

### Changed

- Switch to npm trusted publishing via GitHub Actions. No API or runtime changes.

## [0.1.0] - 2026-12-15

### Added

- Initial Prisma 8 integration for ParadeDB.
