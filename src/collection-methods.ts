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
import { identifier, type Field } from "./sql.ts";
import type { ParseOptions } from "./search.ts";

type VectorCodec = "paradedb/vector@1" | "paradedb/pgvector@1";
// indexExpression renders a comma-separated list of quoted storage names.
// Only a direct column can be used for the generated parse and score calls.
type Quoted<K extends string> = K extends `${infer A}"${infer B}`
  ? `${A}""${Quoted<B>}`
  : K;
type WithKey<I, K extends string> = I extends { columns: readonly (infer C)[] }
  ? K extends C
    ? I
    : never
  : I extends { expression: infer E extends string }
    ? `, ${E}, ` extends `${string}, "${Quoted<K>}", ${string}`
      ? I
      : never
    : never;
type SearchNames<
  M extends CollectionMethodModelType,
  I = M["table"]["indexes"][number],
> = M["table"] extends {
  primaryKey: { columns: readonly [infer K extends string] };
}
  ? UniqueIndexNamesOfType<I, "paradedb"> &
      UniqueIndexNamesOfType<WithKey<I, K>, "paradedb">
  : never;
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

function search(fields: string[], column: string): CollectionMethodBody {
  // The accessor uses model names, while the primary key uses storage names.
  function key(model: unknown) {
    for (const name of fields) {
      const field = (model as Accessor)[name];
      const ref = field.buildAst();
      if (ref.kind === "column-ref" && ref.column === column) return field;
    }
    throw new Error(`No model field maps to primary key ${column}`);
  }
  return (collection, query: string, options?: ParseOptions) =>
    collection
      .where((model, tools) =>
        functions(tools).paradeDbParse(key(model), query, options),
      )
      .orderBy((model, tools) =>
        functions(tools).paradeDbScore(key(model)).desc(),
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
    const key = table.primaryKey?.columns;
    if (key?.length === 1) {
      const names = new Set(uniqueIndexNamesOfType(table.indexes, "paradedb"));
      const column = key[0];
      for (const index of table.indexes) {
        const name = index.prefix ?? index.name;
        if (!name || !names.has(name)) continue;
        const indexed =
          index.columns?.includes(column) ??
          `, ${index.expression}, `.includes(`, ${identifier(column)}, `);
        if (indexed) methods[name] = search(Object.keys(fields), column);
      }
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
