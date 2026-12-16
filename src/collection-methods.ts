import type {
  CollectionMethodBody,
  CollectionMethodContribution,
  CollectionMethodContributionType,
  CollectionMethodModelType,
  CollectionMethodTools,
} from "@prisma/orm-family-sql/relational-core/collection-methods";
import {
  type UniqueIndexNamesOfType,
  uniqueIndexNamesOfType,
} from "@prisma/orm-family-sql/relational-core/index-reference";
import { IdentifierRef } from "@prisma/orm-family-sql/relational-core/ast";
import { ExpressionImpl } from "@prisma/orm-family-sql/relational-core/expression";
import type { Field } from "./sql.ts";
import type { ParseOptions } from "./search.ts";

type VectorCodec = "paradedb/vector@1" | "paradedb/pgvector@1";
type SearchNames<M extends CollectionMethodModelType> = UniqueIndexNamesOfType<
  M["table"]["indexes"][number],
  "paradedb"
>;
type Methods<M extends CollectionMethodModelType> = {
  [Name in SearchNames<M>]: {
    parameters: [query: string, options?: ParseOptions];
    filters: true;
    orders: true;
  };
} & {
  [
    K in keyof M["fields"] & string as M["fields"][K] extends {
      type: { codecId: VectorCodec };
    }
      ? `${K}_nearest`
      : never
  ]: {
    parameters: [vector: readonly number[], maxDistance?: number];
    filters: false;
    orders: true;
  };
};

export interface ParadeDbMethods extends CollectionMethodContributionType {
  readonly methods: Methods<this["model"]>;
}

declare module "@prisma/orm-family-sql/relational-core/collection-methods" {
  interface CollectionMethodRegistry {
    readonly "paradedb/search": ParadeDbMethods;
  }
}

// Prisma supplies model accessors and orderable functions in each callback.
type Accessor = Record<string, Field>;
function functions({ fns }: CollectionMethodTools) {
  return fns as {
    paradeDbParse(field: Field, query: string, options?: ParseOptions): unknown;
    paradeDbScore(field: Field): { desc(): unknown };
    paradeDbCosineDistance(
      field: Field,
      vector: readonly number[],
    ): { asc(): unknown };
    ne(field: Field, value: null): unknown;
    lte(field: unknown, max: number): unknown;
  };
}

function search(fields: string[]): CollectionMethodBody {
  // Resolve the query alias from a mapped column, but pass the whole row to ParadeDB.
  function row(model: unknown) {
    for (const name of fields) {
      const ref = (model as Accessor)[name].buildAst();
      if (ref.kind === "column-ref")
        return new ExpressionImpl(IdentifierRef.of(ref.table), {
          codecId: "sql/raw@1",
          nullable: false,
        });
    }
    throw new Error("ParadeDB search requires a mapped column");
  }
  return (collection, query: string, options?: ParseOptions) =>
    collection
      .where((model, tools) =>
        functions(tools).paradeDbParse(row(model), query, options),
      )
      .orderBy((model, tools) =>
        functions(tools).paradeDbScore(row(model)).desc(),
      );
}

function nearest(name: string, nullable: boolean): CollectionMethodBody {
  return (collection, vector: readonly number[], maxDistance?: number) => {
    const distance = (model: unknown, tools: CollectionMethodTools) =>
      functions(tools).paradeDbCosineDistance(
        (model as Accessor)[name],
        vector,
      );
    if (maxDistance !== undefined) {
      collection = collection.where((model, tools) =>
        functions(tools).lte(distance(model, tools), maxDistance),
      );
    } else if (nullable) {
      collection = collection.where((model, tools) =>
        functions(tools).ne((model as Accessor)[name], null),
      );
    }
    return collection.orderBy((model, tools) => distance(model, tools).asc());
  };
}

export const collectionMethods: CollectionMethodContribution = {
  id: "paradedb/search",
  methodsFor({ fields, table }) {
    const methods: Record<string, CollectionMethodBody> = Object.create(null);
    for (const name of uniqueIndexNamesOfType(table.indexes, "paradedb")) {
      methods[name] = search(Object.keys(fields));
    }
    for (const [name, field] of Object.entries(fields)) {
      if (
        field.type.kind === "scalar" &&
        (field.type.codecId === "paradedb/vector@1" ||
          field.type.codecId === "paradedb/pgvector@1")
      ) {
        const method = `${name}_nearest`;
        if (method in methods)
          throw new Error(`Conflicting ParadeDB method ${method}`);
        methods[method] = nearest(name, field.nullable);
      }
    }
    return methods;
  },
};
