#!/usr/bin/env bash
#
# smoke_package_install.sh
#
# Builds the npm package, installs the packed tarball into a throwaway project,
# and exercises the public API from it. This catches packaging problems the test
# suite cannot see, because the tests import from src/ while consumers get only
# whatever `files` and `exports` actually publish.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}"

PKG_NAME="$(node -p "require('./package.json').name")"
VERSION="$(node -p "require('./package.json').version")"
PRISMA_VERSION="$(node -p "require('./package.json').devDependencies.prisma")"
CLI_ENGINE_VERSION="$(node -p "require('./package.json').devDependencies['@prisma/cli-engine']")"

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/prisma-paradedb-smoke.XXXXXX")"
cleanup() {
  rm -rf "${WORK_DIR}"
}
trap cleanup EXIT

echo "Building ${PKG_NAME}@${VERSION}..."
pnpm build >/dev/null

TARBALL="${WORK_DIR}/$(npm pack --silent --pack-destination "${WORK_DIR}")"
tar -tzf "${TARBALL}" package/dist/index.js package/dist/index.d.ts >/dev/null

APP_DIR="${WORK_DIR}/app"
mkdir -p "${APP_DIR}"
cd "${APP_DIR}"
cp "${ROOT_DIR}/pnpm-workspace.yaml" .
# Reuse the integration contract with the packed package's public entry points.
for file in mock-items.ts prisma.config.ts; do
  sed -e "s|\.\./src/index\.ts|${PKG_NAME}|g" \
    -e "s|\.\./src/pack\.ts|${PKG_NAME}/pack|g" \
    -e "s|\.\./src/control\.ts|${PKG_NAME}/control|g" \
    "${ROOT_DIR}/tests/${file}" >"${file}"
done

cat >package.json <<'JSON'
{
  "name": "prisma-paradedb-smoke",
  "private": true,
  "version": "0.0.0",
  "type": "module"
}
JSON

pnpm add \
  "@prisma/orm-postgres@${PRISMA_VERSION}" \
  "@prisma/orm-extension-pgvector@${PRISMA_VERSION}" \
  "@prisma/orm-family-sql@${PRISMA_VERSION}" \
  "@prisma/orm-target-postgres@${PRISMA_VERSION}" \
  "@prisma/cli-engine@${CLI_ENGINE_VERSION}" \
  "${TARBALL}"

"${ROOT_DIR}/node_modules/.bin/prisma" contract emit

cat >consumer.ts <<'EOF_TS'
import { diagnostics, search } from "@paradedb/prisma-paradedb";
import runtime from "@paradedb/prisma-paradedb/runtime";
import postgres from "@prisma/orm-postgres/runtime";
import { contractFromJson } from "@prisma/orm-postgres/static";
import type { Contract } from "./generated/contract.d.ts";
import json from "./generated/contract.json" with { type: "json" };

const db = postgres({contract: contractFromJson<Contract>(json), extensions: [runtime]});
const firstCheck = (index: string): Promise<diagnostics.VerifyIndexResult> =>
  diagnostics.verifyIndex(db, index).firstOrThrow();

const plan = db.sql.public.mock_items
  .select("score", (f, fn) => fn.paradeDbScore(f.id))
  .where(f => search.matchAll(f.description, "running shoes"))
  .build();
const { sql, params } = db.toSql(plan);
if (!sql.includes("&&& $1") || params[0] !== "running shoes") {
  throw new Error(sql);
}
const items = db.orm.public.Item;
items.using.mock_items_search_idx("running shoes").limit(5);
items.using.features_nearest([1,2,3,4,5,6,7,8]).limit(1);
// @ts-expect-error Use the model field name, not the mapped column.
items.using.embedding_nearest;
// @ts-expect-error Only vector fields get nearest methods.
items.using.description_nearest;
// @ts-expect-error Only declared ParadeDB indexes get search methods.
items.using.unknown_index;
EOF_TS

"${ROOT_DIR}/node_modules/.bin/tsc" --module nodenext --resolveJsonModule --strict --skipLibCheck --noEmit consumer.ts
node consumer.ts

# Exercise schema authoring alongside Prisma's own vector extension.
cp "${ROOT_DIR}/tests/psl/contract.prisma" .
cat >>contract.prisma <<'SCHEMA'

model Legacy {
  id Int @id
  embedding pgvector.Vector(8)
}
SCHEMA
cat >prisma.config.ts <<'CONFIG'
import { definePrismaConfig } from "@prisma/cli-engine";
import { defineConfig } from "@prisma/orm-postgres/config";
import paradedb from "@paradedb/prisma-paradedb/control";
import pgvector from "@prisma/orm-extension-pgvector/control";

export default definePrismaConfig({
  orm: defineConfig({
    contract: "./contract.prisma",
    output: "./generated",
    extensions: [paradedb, pgvector],
    db: { connection: "" },
  }),
});
CONFIG
"${ROOT_DIR}/node_modules/.bin/prisma" contract emit
cat >schema.ts <<'TS'
import { search } from "@paradedb/prisma-paradedb";
import runtime from "@paradedb/prisma-paradedb/runtime";
import pgvector from "@prisma/orm-extension-pgvector/runtime";
import postgres from "@prisma/orm-postgres/runtime";
import { contractFromJson } from "@prisma/orm-postgres/static";
import type { Contract } from "./generated/contract.d.ts";
import json from "./generated/contract.json" with { type: "json" };

const db = postgres({contract: contractFromJson<Contract>(json), extensions: [runtime, pgvector]});
const vector = [1,2,3,4,5,6,7,8];
db.orm.public.Product.using.products_search("shoes").limit(5);
db.orm.public.Product.using.embedding_nearest(vector, { metric: "cosine" }).limit(5);
const plan = db.sql.public.Legacy.select(f => ({
  distance: search.cosineDistance(f.embedding, vector),
})).build();
const { sql } = db.toSql(plan);
if (!sql.includes("<=>") || !sql.includes("::vector")) throw new Error(sql);
TS
"${ROOT_DIR}/node_modules/.bin/tsc" --module nodenext --resolveJsonModule --strict --skipLibCheck --noEmit schema.ts
node schema.ts
