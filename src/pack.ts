import base from "@prisma/orm-extension-paradedb/pack";
import { paradedbIndexTypes } from "./index-types.ts";
import type { QueryOperationTypesForCodecs } from "./operation-types.ts";
export type { QueryOperationTypesForCodecs } from "./operation-types.ts";
export type {
  ParadeDbProximityChain,
  ProximityWithinOptions,
} from "@prisma/orm-extension-paradedb/pack";

const { __queryOperationTypes: _baseOperations, ...baseMetadata } = base;
const metadata = {
  ...baseMetadata,
  indexTypes: paradedbIndexTypes,
  types: {
    queryOperationTypes: {
      import: {
        ...base.types.queryOperationTypes.import,
        package: "@paradedb/prisma-paradedb/operation-types",
      },
    },
  },
} as const;
const paradedb: typeof metadata & {
  readonly __queryOperationTypes?: QueryOperationTypesForCodecs;
} = metadata;
export default paradedb;
