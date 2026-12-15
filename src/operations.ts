import * as search from "./search.ts";

const text = { codecId: "pg/text@1" } as const;
const key = { codecId: "pg/int4@1" } as const;

export const operations = {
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
