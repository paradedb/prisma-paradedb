import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { diagnostics, indexing } from "../src/index.ts";
import { client, connectionString, db } from "./db.ts";

describe("ParadeDB index diagnostics helpers", () => {
  const index = "diagnostic_items_idx";
  let created = false;

  before(async () => {
    await client.connect();
    await db.connect({ url: connectionString });
    await client.query(`
      CREATE TABLE diagnostic_items (id int primary key, title text);
      INSERT INTO diagnostic_items VALUES (1,'keyboard');
      CREATE INDEX diagnostic_items_idx ON diagnostic_items USING paradedb (id,title);
    `);
    created = true;
  });

  after(async () => {
    if (created) await client.query("DROP TABLE diagnostic_items");
    await client.end();
    await db.close();
  });

  it("reads the creation time of a schema-qualified index", async () => {
    const name = "public." + index;
    const [row] = await diagnostics.indexCreatedAt(db, name);
    const expected = await client.query(
      "SELECT pdb.index_created_at($1::regclass) AS created",
      [name],
    );
    assert.ok(row.index_created_at instanceof Date);
    assert.deepStrictEqual(row.index_created_at, expected.rows[0].created);
  });

  it("reports the indexed rows across segments", async () => {
    const indexes = await diagnostics.indexes(db);
    const segments = await diagnostics.indexSegments(db, index);
    const total = indexes.find((row) => row.indexname === index)?.total_docs;
    assert.equal(total, 1);
    assert.equal(
      segments.reduce((sum, row) => sum + row.num_docs, 0),
      total,
    );
  });

  it("targets the requested schema when index names overlap", async () => {
    const schema = "Shop_" + process.pid;
    const indexes = [{ name: index, type: "paradedb" }];
    const catalog = {
      storage: {
        namespaces: {
          [schema]: { entries: { table: { items: { indexes } } } },
        },
      },
    };
    await client.query(`CREATE SCHEMA "${schema}"`);
    try {
      await client.query(`
        CREATE TABLE "${schema}".items (id int primary key, title text);
        INSERT INTO "${schema}".items VALUES (1,'one'),(2,'two');
        CREATE INDEX ${index} ON "${schema}".items USING paradedb (id,title);
      `);
      const name = indexing.qualifiedIndexName(catalog, "items", index, schema);
      const segments = await diagnostics.indexSegments(db, name);
      assert.equal(
        segments.reduce((sum, row) => sum + row.num_docs, 0),
        2,
      );
    } finally {
      await client.query(`DROP SCHEMA "${schema}" CASCADE`);
    }
  });

  it("supports async iteration and Prisma result methods in transactions", async () => {
    await db.transaction(async (tx) => {
      const first = await diagnostics.verifyIndex(tx, index).firstOrThrow();
      assert.ok(first.passed);
      let total = 0;
      for await (const segment of diagnostics.indexSegments(tx, index)) {
        total += segment.num_docs;
      }
      assert.equal(total, 1);
    });
  });

  it("verifies one index", async () => {
    const rows = await diagnostics.verifyIndex(db, index, {
      heapAllIndexed: true,
    });
    assert.ok(rows.length && rows.every((row) => row.passed));
  });

  it("verifies matching indexes", async () => {
    const rows = await diagnostics.verifyAllIndexes(db, {
      indexPattern: index,
    });
    assert.ok(
      rows.length && rows.every((row) => row.indexname === index && row.passed),
    );
  });

  it("estimates a quantized vector index using provided samples", async () => {
    await client.query(`
      CREATE TABLE estimator_items (id integer PRIMARY KEY, embedding pdb.vector(64));
      INSERT INTO estimator_items
      SELECT i, (SELECT json_agg(sin(i * n))::text FROM generate_series(1,64) AS n)::pdb.vector
      FROM generate_series(1,1500) AS i;
      CREATE INDEX estimator_idx ON estimator_items USING paradedb (id, embedding pdb.vector_l2_ops)
      WITH (quantization='[1]');
    `);
    try {
      const [info] = await diagnostics.vectorInfo(
        db,
        "estimator_idx",
        "embedding",
      );
      assert.ok(info.vector_router);
      assert.ok(info.vector_router_levels?.length);
      const samples = [Array<number>(64).fill(1)];
      const [row] = await diagnostics.vectorEstimatorInfo(
        db,
        "estimator_idx",
        "embedding",
        samples,
      );
      assert.equal(row.query_source, "provided");
      assert.equal(row.query_count, samples.length);
      assert.ok(row.sample_rows > 0);
    } finally {
      await client.query("DROP TABLE estimator_items");
    }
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
          ["id", "title"],
          { concurrently, targetSegmentCount: 1 },
        );
        const result = await client.query(
          "SELECT pg_get_indexdef(indexrelid) AS definition FROM pg_index WHERE indexrelid = 'direct_items_idx'::regclass AND indisvalid",
        );
        assert.match(
          result.rows[0].definition,
          /USING paradedb .*target_segment_count.*1/,
        );
      } finally {
        await client.query("DROP TABLE direct_items");
      }
    });
  }
});
