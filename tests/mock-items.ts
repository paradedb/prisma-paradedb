import paradedb from "../src/pack.ts";
import {
  int4Column,
  textColumn,
} from "@prisma/orm-postgres/adapter/column-types";
import {
  defineContract,
  postgres15,
  postgresDriver,
} from "@prisma/orm-postgres/contract-builder";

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
        category: field.column(textColumn),
      },
    });
    return {
      models: {
        Item: Item.sql(({ cols, constraints }) => ({
          table: "mock_items",
          indexes: [
            constraints.index([cols.id, cols.description, cols.category], {
              name: "mock_items_idx",
              type: "paradedb",
              options: { target_segment_count: 1 },
            }),
          ],
        })),
      },
    };
  },
);
