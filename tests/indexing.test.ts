import assert from "node:assert/strict";
import { test } from "node:test";
import { indexing, tokenizer as t, search } from "../src/index.ts";
import contract from "./generated/contract.json" with { type: "json" };

test("Prisma emits the index method and options", () => {
  const [index] =
    contract.storage.namespaces.public.entries.table.mock_items.indexes;
  assert.equal(index.type, "paradedb");
  assert.deepEqual(index.options, { target_segment_count: 1 });
});

test("tokenizers", () => {
  for (const [tokenizer, expected] of [
    [t.chineseCompatible(), "pdb.chinese_compatible"],
    [t.jieba(), "pdb.jieba"],
    [t.icu(), "pdb.icu"],
    [t.lindera("japanese"), "pdb.lindera('japanese')"],
    [t.literal(), "pdb.literal"],
    [t.literalNormalized(), "pdb.literal_normalized"],
    [t.simple({ stemmer: "english" }), "pdb.simple('stemmer=english')"],
    [t.ngram(2, 3), "pdb.ngram(2,3)"],
    [t.edgeNgram(1, 4), "pdb.edge_ngram(1,4)"],
    [t.regexPattern("a'b"), "pdb.regex_pattern('a''b')"],
    [t.sourceCode(), "pdb.source_code"],
    [t.unicodeWords(), "pdb.unicode_words"],
    [t.whitespace(), "pdb.whitespace"],
  ] as const)
    assert.equal(t.renderTokenizer(tokenizer), expected);
});

test("index expressions quote identifiers and strings", () => {
  const index = indexing.paradedbIndex(
    'idx"1',
    "items",
    [
      "id",
      indexing.paradedbField("description", t.simple()),
      indexing.vectorField("embedding", "cosine"),
      indexing.vectorField("legacy", "ip", "vector"),
    ],
    { partition_by: "tenant's id" },
  );
  assert.equal(
    index.parts.join(""),
    `CREATE INDEX "idx""1" ON "items" USING paradedb ("id", (("description")::pdb.simple), "embedding" pdb.vector_cosine_ops, "legacy" vector_ip_ops) WITH ("partition_by" = 'tenant''s id')`,
  );
  assert.throws(() => t.renderTokenizer({ name: "simple); --" }));
  assert.throws(() => search.boost("x", Infinity));
  assert.throws(() => search.fuzzy("x", "1); --" as unknown as number));
});
