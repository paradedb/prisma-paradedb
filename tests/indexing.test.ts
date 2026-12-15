import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { sql } from "@prisma/orm-postgres/contract-builder";
import { indexing, tokenizer } from "../src/index.ts";
import { client, connectionString } from "./db.ts";
import contract from "./generated/contract.json" with { type: "json" };

describe("ParadeDB indexing helpers", () => {
  before(async () => {
    await client.connect();
  });

  after(() => client.end());

  it("emits the access method and options in the Prisma contract", () => {
    const [idx] =
      contract.storage.namespaces.public.entries.table.mock_items.indexes;
    assert.equal(idx.type, "paradedb");
    assert.equal(idx.where, "id > 0");
    assert.match(
      idx.expression,
      /"description".*::pdb.simple.*"in_stock".*"embedding" vector_l2_ops/,
    );
    assert.deepStrictEqual(idx.options, { target_segment_count: 1 });
  });

  it("applies the index with prisma db init", async (context) => {
    const { rows } = await client.query(
      "SELECT rolcreatedb OR rolsuper AS allowed FROM pg_roles WHERE rolname=current_user",
    );
    if (!rows[0].allowed) return context.skip("Requires CREATEDB");
    const name = "prisma_" + randomUUID().replaceAll("-", "");
    const url = new URL(connectionString);
    url.pathname = "/" + name;
    url.searchParams.delete("database");
    url.searchParams.delete("dbname");
    await client.query(`CREATE DATABASE ${name}`);
    try {
      const options = {
        cwd: "tests",
        env: { ...process.env, DATABASE_URL: url.href },
      };
      execFileSync(
        "prisma",
        ["db", "init", "--yes", "--no-advance-ref"],
        options,
      );
      execFileSync("prisma", ["db", "verify"], options);
    } finally {
      await client.query(`DROP DATABASE ${name} WITH (FORCE)`);
    }
  });

  it("renders tokenizers", () => {
    for (const [value, expected] of [
      [tokenizer.chineseCompatible(), "pdb.chinese_compatible"],
      [tokenizer.jieba(), "pdb.jieba"],
      [tokenizer.icu(), "pdb.icu"],
      [tokenizer.lindera("japanese"), "pdb.lindera('japanese')"],
      [tokenizer.literal(), "pdb.literal"],
      [tokenizer.literalNormalized(), "pdb.literal_normalized"],
      [
        tokenizer.simple({ stemmer: "english" }),
        "pdb.simple('stemmer=english')",
      ],
      [tokenizer.ngram(2, 3), "pdb.ngram(2,3)"],
      [tokenizer.edgeNgram(1, 4), "pdb.edge_ngram(1,4)"],
      [tokenizer.regexPattern("a'b"), "pdb.regex_pattern('a''b')"],
      [tokenizer.sourceCode(), "pdb.source_code"],
      [tokenizer.unicodeWords(), "pdb.unicode_words"],
      [tokenizer.whitespace(), "pdb.whitespace"],
    ] as const)
      assert.equal(tokenizer.renderTokenizer(value), expected);
  });

  it("quotes tokenizer arguments and options only in SQL", () => {
    const value = tokenizer.regexPattern("a'b", { lowercase: false });
    assert.equal(
      tokenizer.renderTokenizer(value),
      "pdb.regex_pattern('a''b','lowercase=false')",
    );
    assert.equal(
      tokenizer.renderSearchTokenizer(value),
      "regex_pattern(a'b,lowercase=false)",
    );
  });

  it("quotes identifiers", () => {
    assert.equal(
      indexing.createIndexSql(
        "public.items",
        'idx"1',
        indexing.indexExpression("id"),
      ),
      `CREATE INDEX "idx""1" ON "public"."items" USING paradedb ("id")`,
    );
  });

  it("rejects invalid tokenizers and dimensions", () => {
    assert.throws(() => tokenizer.renderTokenizer({ name: "simple); --" }));
    assert.throws(() => indexing.vector({ dimensions: 0 }));
  });

  it("creates a partial index with JSON and tokenized expressions", async () => {
    await client.query(
      "CREATE TEMP TABLE products(id int primary key,title text,metadata jsonb)",
    );
    const statement = indexing.createIndexSql(
      "products",
      "products_idx",
      indexing.indexExpression(
        "id",
        indexing.paradedbField("title", tokenizer.simple()),
        indexing.paradedbField(
          indexing.jsonText("metadata", "color"),
          tokenizer.literal({ alias: "color" }),
        ),
      ),
      {
        concurrently: true,
        searchTokenizer: tokenizer.simple({ lowercase: false }),
        where: sql`id > 0`,
      },
    );
    assert.match(statement, /^CREATE INDEX CONCURRENTLY .* WHERE id > 0$/);
    assert.match(statement, /search_tokenizer='simple\(lowercase=false\)'/);
    await client.query(statement);
  });

  it("serializes vector build options", () => {
    assert.deepStrictEqual(
      indexing.indexOptions({
        trainingSampleRatio: 0.01,
        targetLeafSize: 32,
        partitionBy: ["id", "tenant"],
        targetSegmentCount: 8,
        quantization: [1, 2],
        layerSizes: "0",
        backgroundLayerSizes: "100MB",
        mutableSegmentRows: 0,
      }),
      {
        training_sample_ratio: 0.01,
        target_leaf_size: 32,
        partition_by: "id,tenant",
        target_segment_count: 8,
        quantization: "[1,2]",
        layer_sizes: "0",
        background_layer_sizes: "100MB",
        mutable_segment_rows: 0,
      },
    );
  });

  it("creates a vector index with build options", async () => {
    await client.query(
      "CREATE TEMP TABLE vectors(id int primary key, embedding pdb.vector(8))",
    );
    await client.query(
      indexing.createIndexSql(
        "vectors",
        "vectors_idx",
        indexing.indexExpression("id", indexing.vectorField("embedding")),
        {
          trainingSampleRatio: 0.01,
          targetLeafSize: 32,
          partitionBy: ["id"],
          targetSegmentCount: 8,
          quantization: 0,
          layerSizes: "0",
          backgroundLayerSizes: "100MB, 1GB",
          mutableSegmentRows: 0,
        },
      ),
    );
  });

  for (const makeColumn of [indexing.vector, indexing.pgvector]) {
    it(`uses ParadeDB Top-K with ${makeColumn.name}`, async () => {
      const column = makeColumn({ dimensions: 3 });
      const table = makeColumn.name + "_products";
      await client.query(
        `CREATE TEMP TABLE ${table}(id int primary key,embedding ${column.typeParams?.sql})`,
      );
      await client.query(
        `INSERT INTO ${table} VALUES(1,'[1,0,0]'),(2,'[0,1,0]')`,
      );
      await client.query(
        indexing.createIndexSql(
          table,
          table + "_idx",
          indexing.indexExpression(
            "id",
            indexing.vectorField("embedding", "cosine", column),
          ),
        ),
      );
      const query = `SELECT id FROM ${table} ORDER BY embedding <=> '[1,0,0]' LIMIT 1`;
      assert.match(
        JSON.stringify(
          (await client.query("EXPLAIN (COSTS OFF) " + query)).rows,
        ),
        /TopKScanExecState/,
      );
      assert.deepStrictEqual((await client.query(query)).rows, [{ id: 1 }]);
    });
  }
});
