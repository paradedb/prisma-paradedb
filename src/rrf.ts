import type {
  RawSqlInterpolation,
  SqlQueryPlan,
} from "@prisma/orm-family-sql/relational-core";
import type { CodecTypes } from "@prisma/orm-postgres/contract-types";

// Prisma can embed a select builder directly, preserving its bound parameters.
type Select<Row> = Extract<RawSqlInterpolation, { getRowFields(): unknown }> & {
  build(): SqlQueryPlan<Row>;
};
type Statement = (
  parts: TemplateStringsArray,
  ...values: RawSqlInterpolation[]
) => {
  returnsRow(columns: { id: keyof CodecTypes; score: "pg/float8@1" }): {
    build(): SqlQueryPlan;
  };
};

export type RrfOptions = {
  k?: number;
  textWeight?: number;
  vectorWeight?: number;
  limit?: number;
};

/**
 * Fuse two candidate queries by reciprocal rank in PostgreSQL. Select one row
 * per id in each query and apply the candidate limits before fusion.
 */
export function rrf<Id extends number | bigint | string>(
  text: Select<{ id: Id; score: number }>,
  vector: Select<{ id: NoInfer<Id>; distance: number }>,
  { k = 60, textWeight = 1, vectorWeight = 1, limit = 10 }: RrfOptions = {},
) {
  if (!Number.isSafeInteger(k) || k < 0)
    throw new RangeError("Expected a non-negative rank constant");
  if (!Number.isSafeInteger(limit) || limit < 1)
    throw new RangeError("Expected a positive result limit");
  for (const weight of [textWeight, vectorWeight]) {
    if (!Number.isFinite(weight) || weight < 0)
      throw new RangeError("Expected finite non-negative weights");
  }
  const id = text.getRowFields().id;
  if (id.codecId !== vector.getRowFields().id.codecId)
    throw new TypeError("Expected matching id codecs");

  return {
    build(tag: Statement): SqlQueryPlan<{ id: Id; score: number }> {
      return tag`
        WITH lexical AS (${text}), semantic AS (${vector}),
        weighted AS (
          SELECT id, ${textWeight}::float8 / (${k} + rank() OVER (ORDER BY score DESC, id)) AS weight
          FROM lexical
          UNION ALL
          SELECT id, ${vectorWeight}::float8 / (${k} + rank() OVER (ORDER BY distance, id)) AS weight
          FROM semantic
        )
        SELECT id, sum(weight) AS score FROM weighted
        GROUP BY id ORDER BY score DESC, id LIMIT ${limit}
      `
        .returnsRow({
          id: id.codecId as keyof CodecTypes,
          score: "pg/float8@1",
        })
        .build() as SqlQueryPlan<{ id: Id; score: number }>;
    },
  };
}
