import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { sql } from "@prisma/orm-postgres/contract-builder";
import { indexing, tokenizer } from "../src/index.ts";
import { client, connectionString, db } from "./db.ts";
import contract from "./generated/contract.json" with { type: "json" };

describe("ParadeDB indexing helpers", () => {
  before(async () => {
    await client.connect();
    await db.connect({ url: connectionString });
  });

  after(async () => {
    await db.close();
    await client.end();
  });

  for (const concurrently of [false, true]) {
    it(`creates an index through Prisma with concurrently=${concurrently}`, async () => {
      await client.query(
        "CREATE TABLE direct_items (id int primary key, title text)",
      );
      try {
        await indexing.createIndex(
          db,
          "public.direct_items",
          "direct_items_idx",
          ["id", indexing.paradedbField("title", tokenizer.simple())],
          { concurrently, where: sql`title IS NOT NULL` },
        );
        const result = await client.query(
          "SELECT pg_get_indexdef(indexrelid) AS definition FROM pg_index WHERE indexrelid = 'direct_items_idx'::regclass AND indisvalid",
        );
        assert.match(
          result.rows[0].definition,
          /USING paradedb .*pdb.simple.*WHERE .*title IS NOT NULL/,
        );
      } finally {
        await client.query("DROP TABLE direct_items");
      }
    });
  }

  it("emits the access method and options in the Prisma contract", () => {
    const [idx] =
      contract.storage.namespaces.public.entries.table.mock_items.indexes;
    assert.equal(idx.type, "paradedb");
    assert.equal(idx.where, "id > 0");
    assert.match(
      idx.expression,
      /"description".*::pdb.simple.*"in_stock".*"embedding" pdb\.vector_l2_ops/,
    );
    assert.deepStrictEqual(idx.options, { target_segment_count: 1 });
  });

  it("resolves exact mapped names in the requested schema only", () => {
    const indexes = [
      { name: "search_idx", type: "paradedb" },
      { name: "other", type: "btree" },
    ];
    const catalog = {
      storage: {
        namespaces: { shop: { entries: { table: { items: { indexes } } } } },
      },
    };
    assert.equal(
      indexing.indexName(catalog, "items", "search_idx", "shop"),
      "search_idx",
    );
    assert.throws(
      () => indexing.indexName(catalog, "items", "search_idx"),
      /No ParadeDB index/,
    );
    assert.throws(
      () => indexing.indexName(catalog, "items", "other", "shop"),
      /No ParadeDB index/,
    );
  });

  it("rejects ambiguous logical names", () => {
    const indexes = ["a", "b"].map((name) => ({
      name,
      type: "paradedb",
      prefix: "search",
    }));
    const catalog = {
      storage: {
        namespaces: { public: { entries: { table: { items: { indexes } } } } },
      },
    };
    assert.throws(
      () => indexing.indexName(catalog, "items", "search"),
      /Ambiguous/,
    );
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
      const physicalName = indexing.indexName(
        contract,
        "mock_items",
        "mock_items_search_idx",
      );
      const database = new pg.Client({ connectionString: url.href });
      await database.connect();
      try {
        const { rows } = await database.query(
          "SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'mock_items' AND indexname = $1",
          [physicalName],
        );
        assert.deepStrictEqual(rows, [{ indexname: physicalName }]);
      } finally {
        await database.end();
      }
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
      "CREATE TEMP TABLE products(id int primary key,title text,metadata jsonb,categories text[],tags varchar(255)[])",
    );
    const statement = indexing.createIndexSql(
      "products",
      "products_idx",
      indexing.indexExpression(
        "id",
        indexing.paradedbField("title", tokenizer.simple()),
        "categories",
        "tags",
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

  it("creates a vector index with build options", async () => {
    const fields = indexing.indexExpression(
      "id",
      indexing.vectorField("embedding", "cosine"),
    );
    const ddl = indexing.createIndexSql("vectors", "vectors_idx", fields, {
      trainingSampleRatio: 0.01,
      targetLeafSize: 32,
      partitionBy: ["embedding"],
      targetSegmentCount: 8,
      quantization: 0,
      layerSizes: "0",
      backgroundLayerSizes: "100MB, 1GB",
      mutableSegmentRows: 0,
    });
    assert.match(ddl, /pdb\.vector_cosine_ops/);
    assert.match(ddl, /partition_by='embedding'/);
    assert.match(ddl, /quantization='0'.*mutable_segment_rows=0/);
    await client.query(
      "CREATE TEMP TABLE vectors(id int primary key, embedding pdb.vector(8))",
    );
    await client.query(ddl);
  });

  it("serializes list options in Prisma contracts", () => {
    assert.deepStrictEqual(
      indexing.indexOptions({
        partitionBy: ["id", "tenant"],
        quantization: [1, 2],
      }),
      {
        partition_by: "id,tenant",
        quantization: "[1,2]",
      },
    );
  });

  for (const makeColumn of [indexing.vector, indexing.pgvector]) {
    it(`uses ParadeDB Top-K by default with ${makeColumn.name}`, async () => {
      const column = makeColumn({ dimensions: 3 });
      const table = makeColumn.name + "_products";
      await client.query(
        `CREATE TEMP TABLE ${table}(id int primary key,embedding ${column.typeParams.sql})`,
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
            indexing.vectorField("embedding", undefined, column),
          ),
        ),
      );
      const query = `SELECT id FROM ${table} ORDER BY embedding <-> '[1,0,0]' LIMIT 1`;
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
