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
import { indexing, tokenizer } from "../src/index.ts";
import paradedb from "../src/pack.ts";

const {
  vector,
  pgvector,
  indexOptions,
  indexExpression,
  paradedbField,
  vectorField,
} = indexing;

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
        features: field.column(vector({ dimensions: 8 })).column("embedding"),
        pg_embedding: field.column(pgvector({ dimensions: 3 })).optional(),
      },
    });
    return {
      models: {
        Item: Item.sql(({ cols, constraints }) => ({
          table: "mock_items",
          indexes: [
            constraints.index({
              name: "mock_items_search_idx",
              type: "paradedb",
              options: indexOptions({ targetSegmentCount: 1 }),
              expression: indexExpression(
                cols.id,
                paradedbField(cols.description, tokenizer.simple()),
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
        ShopSynonym: model("ShopSynonym", {
          fields: {
            set_name: field.column(textColumn),
            rule: field.column(rawColumn(sql`pdb.synonym_rule`)),
          },
        }).sql({ table: "shop_synonyms" }),
        Document: model("Document", {
          fields: {
            title: field.column(textColumn).column("heading"),
            body: field.column(textColumn),
          },
        }).sql(({ cols, constraints }) => ({
          table: "documents",
          indexes: [
            constraints.index({
              name: "documents_search",
              type: "paradedb",
              options: indexOptions({ targetSegmentCount: 1 }),
              expression: indexExpression(cols.title, cols.body),
            }),
          ],
        })),
      },
    };
  },
);
