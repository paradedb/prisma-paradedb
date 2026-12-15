import type { QueryOperationTypes as Base } from "@prisma/orm-extension-paradedb/operation-types";
import type { QueryOperationTypesFunction } from "@prisma/orm-family-sql/contract/types";
import type {
  CodecExpression,
  CodecTypesBase,
} from "@prisma/orm-family-sql/relational-core/expression";
import type { operations } from "./operations.ts";

// Prisma binds each method to the contract's codec map when emitting its types.
type Methods<CT extends CodecTypesBase> = {
  [K in keyof typeof operations]: {
    readonly self: (typeof operations)[K]["self"];
    readonly impl: (
      self: CodecExpression<
        (typeof operations)[K]["self"]["codecId"],
        boolean,
        CT
      >,
      ...args: Tail<Parameters<(typeof operations)[K]["impl"]>>
    ) => ReturnType<(typeof operations)[K]["impl"]>;
  };
};
type Tail<T extends unknown[]> = T extends [unknown, ...infer Rest]
  ? Rest
  : never;
export type QueryOperationTypes<CT extends CodecTypesBase> = Base<CT> &
  Methods<CT>;
export interface QueryOperationTypesForCodecs extends QueryOperationTypesFunction {
  readonly queryOperationTypes: QueryOperationTypes<this["codecTypes"]>;
}
