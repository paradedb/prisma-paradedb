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
import { simple } from "../src/tokenizer.ts";
import {
  pgvector,
  indexOptions,
  indexExpression,
  paradedbField,
  vectorField,
} from "../src/indexing.ts";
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
        inStock: field.column(boolColumn).column("in_stock"),
        metadata: field.column(jsonbColumn),
        created_at: field.column(timestampStringColumn),
        last_updated_date: field.column(dateStringColumn),
        latest_available_time: field.column(timeStringColumn()),
        weight_range: field.column(rawColumn(sql`int4range`)),
        // TODO: Use vector() and pdb.vector_l2_ops and drop the cast in query.test.ts
        // once Prisma's reportedSqlType() preserves pdb.vector during db init verification.
        features: field.column(pgvector({ dimensions: 8 })).column("embedding"),
      },
    });
    const Order = model("Order", {
      fields: {
        order_id: field.column(int4Column).id(),
        product_id: field.column(int4Column),
        customer_name: field.column(textColumn),
      },
    });
    return {
      models: {
        Order: Order.sql({ table: "search_orders" }),
        Item: Item.sql(({ cols, constraints }) => ({
          table: "mock_items",
          indexes: [
            constraints.index({
              name: "mock_items_search_idx",
              type: "paradedb",
              options: indexOptions({ targetSegmentCount: 1 }),
              expression: indexExpression(
                cols.id,
                paradedbField(cols.description, simple()),
                cols.category,
                cols.rating,
                cols.inStock,
                cols.created_at,
                cols.metadata,
                cols.weight_range,
                vectorField(cols.features),
              ),
              where: sql`id > 0`,
            }),
          ],
        })),
      },
    };
  },
);
