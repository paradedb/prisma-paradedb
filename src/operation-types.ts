import type { QueryOperationTypesFunction } from "@prisma/orm-family-sql/contract/types";
import type {
  CodecExpression,
  CodecTypesBase,
  TraitExpression,
} from "@prisma/orm-family-sql/relational-core/expression";
import * as search from "./search.ts";

const text = { traits: ["textual"] } as const;
const key = { codecId: "pg/int4@1" } as const;

export const operations = {
  paradeDbMatch: { self: text, impl: search.match },
  paradeDbMatchAny: { self: text, impl: search.matchAny },
  paradeDbMatchAll: { self: text, impl: search.matchAll },
  paradeDbTerm: { self: text, impl: search.term },
  paradeDbPhrase: { self: text, impl: search.phrase },
  paradeDbScore: { self: key, impl: search.score },
  paradeDbFuzzy: { self: text, impl: search.fuzzy },
  paradeDbBoost: { self: text, impl: search.boost },
  paradeDbConst: { self: text, impl: search.constant },
  paradeDbSlop: { self: text, impl: search.slop },
  paradeDbProximity: { self: text, impl: search.proxStr },
  paradeDbRegex: { self: text, impl: search.regex },
  paradeDbPhrasePrefix: { self: text, impl: search.phrasePrefix },
  paradeDbRegexPhrase: { self: text, impl: search.regexPhrase },
  paradeDbParse: { self: text, impl: search.parse },
  paradeDbSnippet: { self: text, impl: search.snippet },
  paradeDbSnippets: { self: text, impl: search.snippets },
  paradeDbSnippetPositions: { self: text, impl: search.snippetPositions },
  paradeDbExplainScore: { self: key, impl: search.explainScore },
  paradeDbMoreLikeThisId: { self: key, impl: search.moreLikeThisId },
  paradeDbMoreLikeThisDocument: {
    self: key,
    impl: search.moreLikeThisDocument,
  },
  paradeDbAll: { self: key, impl: search.all },
} as const;

// Prisma binds each method to the contract's codec map when emitting its types.
export type QueryOperationTypes<CT extends CodecTypesBase> = {
  [K in keyof typeof operations]: {
    readonly self: (typeof operations)[K]["self"];
    readonly impl: (
      self: (typeof operations)[K]["self"] extends typeof text
        ? TraitExpression<typeof text.traits, boolean, CT>
        : CodecExpression<typeof key.codecId, boolean, CT>,
      ...args: Tail<Parameters<(typeof operations)[K]["impl"]>>
    ) => ReturnType<(typeof operations)[K]["impl"]>;
  };
};
type Tail<T extends unknown[]> = T extends [unknown, ...infer Rest]
  ? Rest
  : never;
export interface QueryOperationTypesForCodecs extends QueryOperationTypesFunction {
  readonly queryOperationTypes: QueryOperationTypes<this["codecTypes"]>;
}
