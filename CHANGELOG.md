# Changelog

All notable changes to this project will be documented in this file. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Pass the Prisma client directly to diagnostics helpers, for example `await diagnostics.verifyIndex(db, indexName)`. Calls without a client still return a query builder.

### Changed

- **Breaking:** Require ParadeDB / pg_search 0.28.1 or newer.
- `vectorInfo`, `vectorConfig` and `vectorEstimatorInfo` now call the `pdb` functions instead of their deprecated `paradedb` equivalents.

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
