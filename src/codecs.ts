import type { AnyPostgresCodecDescriptor } from "@prisma/orm-target-postgres/target/codec-descriptor";
import { postgresCodecDescriptorRegistry } from "@prisma/orm-target-postgres/target/codecs";
import { scoreExplanation, snippetOffsets, vectorValues } from "./search.ts";

// Both PostgreSQL vector types use JSON array syntax on the wire.
const decoders = {
  "paradedb/vector@1": vectorValues,
  "paradedb/pgvector@1": vectorValues,
  "paradedb/score@1": scoreExplanation,
  "paradedb/positions@1": snippetOffsets,
};

export type CodecTypes = {
  [Id in keyof typeof decoders]: {
    input: ReturnType<(typeof decoders)[Id]>;
    output: ReturnType<(typeof decoders)[Id]>;
    traits: readonly [];
  };
};

function descriptor(id: keyof typeof decoders): AnyPostgresCodecDescriptor {
  const vector = decoders[id] === vectorValues;
  const base = postgresCodecDescriptorRegistry.descriptorFor(
    vector ? "sql/raw@1" : "pg/jsonb@1",
  );
  if (!base) throw new Error("Missing PostgreSQL codec for " + id);
  const decode = decoders[id];
  return {
    codecId: id,
    descriptorKind: "postgres-codec",
    dataType: base.dataType,
    traits: [],
    jsonType: base.jsonType,
    isParameterized: base.isParameterized,
    paramsSchema: base.paramsSchema,
    projectJson: (expr, ref) => base.projectJson(expr, ref),
    factory: (params) => (ctx) => {
      const codec = base.factory(params)(ctx);
      return {
        id,
        dataType: codec.dataType,
        fromDataTypeValue: (value) => decode(codec.fromDataTypeValue(value)),
        toDataTypeValue: (value) => codec.toDataTypeValue(decode(value)),
        async fromWire(value, context) {
          return decode(await codec.fromWire(value, context));
        },
        toWire(value, context) {
          return codec.toWire(
            vector ? JSON.stringify(decode(value)) : decode(value),
            context,
          );
        },
      };
    },
  };
}

export const codecs = (Object.keys(decoders) as (keyof typeof decoders)[]).map(
  descriptor,
);
