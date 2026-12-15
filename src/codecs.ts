import type { AnyPostgresCodecDescriptor } from "@prisma/orm-target-postgres/target/codec-descriptor";
import { postgresCodecDescriptorRegistry } from "@prisma/orm-target-postgres/target/codecs";
import { type } from "arktype";
import type { ScoreExplanation } from "./search.ts";

const positions = type(["number.integer", "number.integer"]).array();
const explanation = type({ value: "number" });
const vector = type("number[] > 0");

function decodeVector(value: unknown): number[] {
  return vector.assert(typeof value === "string" ? JSON.parse(value) : value);
}

type Values = {
  "paradedb/vector@1": number[];
  "paradedb/pgvector@1": number[];
  "paradedb/score@1": ScoreExplanation;
  "paradedb/positions@1": [number, number][];
};

export type CodecTypes = {
  [Id in keyof Values]: {
    input: Values[Id];
    output: Values[Id];
    traits: readonly [];
  };
};

// Keep Prisma's PostgreSQL projection and parameter handling. Only vectors
// need an extra conversion between the wire format and the application value.
function descriptor<Id extends keyof Values>(
  id: Id,
  baseId: "sql/raw@1" | "pg/jsonb@1",
  decode: (value: unknown) => Values[Id],
): AnyPostgresCodecDescriptor {
  const base = postgresCodecDescriptorRegistry.descriptorFor(baseId);
  if (!base) throw new Error("Missing PostgreSQL codec " + baseId);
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
          const data = decode(value);
          return codec.toWire(
            baseId === "sql/raw@1" ? JSON.stringify(data) : data,
            context,
          );
        },
      };
    },
  };
}

export const codecs = [
  descriptor("paradedb/vector@1", "sql/raw@1", decodeVector),
  descriptor("paradedb/pgvector@1", "sql/raw@1", decodeVector),
  descriptor("paradedb/score@1", "pg/jsonb@1", (value) =>
    explanation.assert(value),
  ),
  descriptor("paradedb/positions@1", "pg/jsonb@1", (value) =>
    positions.assert(value),
  ),
];
