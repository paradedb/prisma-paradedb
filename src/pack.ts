import { codecs, nativeVector, type CodecTypes } from "./codecs.ts";
import manifest from "../package.json" with { type: "json" };
import { paradedbIndexTypes } from "./index-types.ts";
import type { QueryOperationTypesForCodecs } from "./operation-types.ts";

export type { CodecTypes } from "./codecs.ts";
export type { QueryOperationTypesForCodecs } from "./operation-types.ts";

const metadata = {
  kind: "extension",
  id: "paradedb",
  familyId: "sql",
  targetId: "postgres",
  version: manifest.version,
  indexTypes: paradedbIndexTypes,
  authoring: {
    type: {
      paradedb: {
        Vector: {
          kind: "typeConstructor",
          inferred: true,
          args: [{ kind: "value", dataType: "pg/int4", name: "dimensions" }],
          output: {
            codecId: "paradedb/vector@1",
            typeParams: { dimensions: { kind: "arg", index: 0 } },
          },
        },
      },
    },
  },
  dataTypes: [nativeVector],
  types: {
    codecTypes: {
      import: {
        package: "@paradedb/prisma-paradedb/pack",
        named: "CodecTypes",
        alias: "ParadeDbCodecTypes",
      },
      codecDescriptors: codecs,
    },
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
  readonly __codecTypes?: CodecTypes;
  readonly __queryOperationTypes?: QueryOperationTypesForCodecs;
} = metadata;
export default pack;
