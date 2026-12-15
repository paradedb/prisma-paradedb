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
PRISMA_VERSION="$(node -p "require('./package.json').peerDependencies['@prisma/orm-postgres']")"

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/prisma-paradedb-smoke.XXXXXX")"
cleanup() {
  rm -rf "${WORK_DIR}"
}
trap cleanup EXIT

echo "Building ${PKG_NAME}@${VERSION}..."
pnpm build >/dev/null

npm pack --pack-destination "${WORK_DIR}" >/dev/null
TARBALL="$(find "${WORK_DIR}" -maxdepth 1 -name '*.tgz' | head -1)"

if [[ -z "${TARBALL}" ]]; then
  echo "❌ npm pack produced no tarball" >&2
  exit 1
fi

# The published tarball must carry the build output and its type declarations.
for entry in package/dist/index.js package/dist/index.d.ts; do
  if ! tar -tzf "${TARBALL}" | grep -Fxq "${entry}"; then
    echo "❌ ${entry} missing from the packed tarball" >&2
    exit 1
  fi
done

APP_DIR="${WORK_DIR}/app"
mkdir -p "${APP_DIR}"
cd "${APP_DIR}"
cp "${ROOT_DIR}/pnpm-workspace.yaml" .

cat >package.json <<'JSON'
{
  "name": "prisma-paradedb-smoke",
  "private": true,
  "version": "0.0.0",
  "type": "module"
}
JSON

pnpm add "@prisma/orm-postgres@${PRISMA_VERSION}" "@prisma/orm-family-sql@${PRISMA_VERSION}" "${TARBALL}"

cat >smoke.mjs <<JSON
import assert from "node:assert/strict";
import manifest from "${PKG_NAME}/package.json" with { type: "json" };
import { search, tokenizer, indexing } from "${PKG_NAME}";
import pack from "${PKG_NAME}/pack";
import control from "${PKG_NAME}/control";
import runtime from "${PKG_NAME}/runtime";
import { paradedbIndexTypes } from "${PKG_NAME}/index-types";
assert.equal(pack.id, runtime.id);
assert.equal(pack.version, manifest.version);
assert.equal(control.version, manifest.version);
assert.equal(runtime.version, manifest.version);
assert.equal(pack.indexTypes, paradedbIndexTypes);
assert.equal(control.indexTypes, pack.indexTypes);
assert.equal(search.fuzzy("keyboard", 1).buildAst().kind, "raw-expr");
assert.equal(indexing.paradedbField("description", tokenizer.simple()).column, "description");
JSON

node smoke.mjs

# Typecheck against the declarations from the tarball, outside the repo's tsconfig.
cat >consumer.ts <<'EOF_TS'
import { search } from "@paradedb/prisma-paradedb";
import type { QueryOperationTypes } from "@paradedb/prisma-paradedb/operation-types";
import type { IndexTypes } from "@paradedb/prisma-paradedb/index-types";

const options: IndexTypes["paradedb"]["options"] = { partition_by: "category" };
const op: keyof QueryOperationTypes<{}> = "paradeDbRegex";
search.fuzzy("shoes", 1);
// @ts-expect-error The consumer should see a numeric distance.
search.fuzzy("shoes", "1");
EOF_TS

"${ROOT_DIR}/node_modules/.bin/tsc" --module nodenext --strict --skipLibCheck --noEmit consumer.ts
