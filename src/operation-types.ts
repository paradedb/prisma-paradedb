import type { QueryOperationTypesFunction } from "@prisma/orm-family-sql/contract/types";
import type {
  CodecTypesBase,
  TraitExpression,
} from "@prisma/orm-family-sql/relational-core/expression";
import * as search from "./search.ts";

const text = { traits: ["textual"] } as const;
// Integer, UUID and text keys share Prisma's order trait.
const key = { traits: ["order"] } as const;

const fieldOperations = {
  paradeDbMatch: { self: text, impl: search.match },
  paradeDbMatchAny: { self: text, impl: search.matchAny },
  paradeDbMatchAll: { self: text, impl: search.matchAll },
  paradeDbTermSet: { self: { traits: ["numeric"] }, impl: search.termSet },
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

// One function works for ParadeDB and Prisma vector codecs. Preserve the generic operands
// so nullable columns keep their result types in the SQL builder.
const vectorOperations = {
  paradeDbCosineDistance: { impl: search.cosineDistance },
  paradeDbL2Distance: { impl: search.l2Distance },
  /** Returns the negative inner product (`<#>`). Sort ascending for the largest inner products first. */
  paradeDbInnerProduct: { impl: search.innerProduct },
} as const;

export const operations = { ...fieldOperations, ...vectorOperations };

// Prisma binds each method to the contract's codec map when emitting its types.
export type QueryOperationTypes<CT extends CodecTypesBase> =
  typeof vectorOperations & {
    [K in keyof typeof fieldOperations]: {
      readonly self: (typeof fieldOperations)[K]["self"];
      readonly impl: (
        self: TraitExpression<
          (typeof fieldOperations)[K]["self"]["traits"],
          boolean,
          CT
        >,
        ...args: Tail<Parameters<(typeof fieldOperations)[K]["impl"]>>
      ) => ReturnType<(typeof fieldOperations)[K]["impl"]>;
    };
  };
type Tail<T extends unknown[]> = T extends [unknown, ...infer Rest]
  ? Rest
  : never;
export interface QueryOperationTypesForCodecs extends QueryOperationTypesFunction {
  readonly queryOperationTypes: QueryOperationTypes<this["codecTypes"]>;
}
