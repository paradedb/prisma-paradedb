import { paradedbIndexTypes } from "./index-types.ts";
import type { QueryOperationTypesForCodecs } from "./operation-types.ts";
export type { QueryOperationTypesForCodecs } from "./operation-types.ts";
export type {
  ProximityExpr as ParadeDbProximityChain,
  ProximityWithinOptions,
} from "./search.ts";

const metadata = {
  kind: "extension",
  id: "paradedb",
  familyId: "sql",
  targetId: "postgres",
  version: "0.0.1",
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
