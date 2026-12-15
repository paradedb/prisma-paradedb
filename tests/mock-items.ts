import {
  boolColumn,
  dateStringColumn,
  int4Column,
  jsonbColumn,
  rawColumn,
  textColumn,
  timeStringColumn,
  timestampStringColumn,
  varcharColumn,
} from "@prisma/orm-postgres/adapter/column-types";
import {
  defineContract,
  postgres15,
  postgresDriver,
  sql,
} from "@prisma/orm-postgres/contract-builder";
import { pgvector, indexOptions } from "../src/indexing.ts";
import paradedb from "../src/pack.ts";

export const contract = defineContract(
  {
    requiredCapabilities: [...postgres15, ...postgresDriver],
    extensions: { paradedb },
  },
  ({ field, model }) => {
    const Item = model("Item", {
      fields: {
        id: field.column(int4Column).id(),
        description: field.column(textColumn),
        rating: field.column(int4Column),
        category: field.column(varcharColumn(255)),
        in_stock: field.column(boolColumn),
        metadata: field.column(jsonbColumn),
        created_at: field.column(timestampStringColumn),
        last_updated_date: field.column(dateStringColumn),
        latest_available_time: field.column(timeStringColumn()),
        weight_range: field.column(rawColumn(sql`int4range`)),
        // TODO: Use vector() and pdb.vector_l2_ops and drop the cast in query.test.ts
        // once Prisma's reportedSqlType() preserves pdb.vector during db init verification.
        embedding: field.column(pgvector({ dimensions: 8 })),
      },
    });
    return {
      models: {
        Item: Item.sql(({ cols, constraints }) => ({
          table: "mock_items",
          indexes: [
            constraints.index(
              [
                cols.id,
                cols.description,
                cols.category,
                cols.rating,
                cols.in_stock,
                cols.created_at,
                cols.metadata,
                cols.weight_range,
                cols.embedding,
              ],
              {
                name: "mock_items_search_idx",
                type: "paradedb",
                options: indexOptions({ targetSegmentCount: 1 }),
              },
            ),
          ],
        })),
      },
    };
  },
);
