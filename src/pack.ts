import manifest from "../package.json" with { type: "json" };
import { paradedbIndexTypes } from "./index-types.ts";
import type { QueryOperationTypesForCodecs } from "./operation-types.ts";
export type { QueryOperationTypesForCodecs } from "./operation-types.ts";

const metadata = {
  kind: "extension",
  id: "paradedb",
  familyId: "sql",
  targetId: "postgres",
  version: manifest.version,
  indexTypes: paradedbIndexTypes,
  types: {
    queryOperationTypes: {
      import: {
        package: "@paradedb/prisma-paradedb/operation-types",
        named: "QueryOperationTypes",
        alias: "ParadeDbQueryOperationTypes",
      },
    },
  },
} as const;
const pack: typeof metadata & {
  readonly __queryOperationTypes?: QueryOperationTypesForCodecs;
} = metadata;
export default pack;
