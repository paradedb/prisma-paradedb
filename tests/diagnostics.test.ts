import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { diagnostics } from "../src/index.ts";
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

  it("reports the indexed rows across segments", async () => {
    const indexes = await db.query(diagnostics.indexes().build(db.raw.sql));
    const segments = await db.query(
      diagnostics.indexSegments(index).build(db.raw.sql),
    );
    const total = indexes.find((row) => row.indexname === index)?.total_docs;
    assert.equal(total, 1);
    assert.equal(
      segments.reduce((sum, row) => sum + row.num_docs, 0),
      total,
    );
  });

  it("verifies one index", async () => {
    const rows = await db.query(
      diagnostics
        .verifyIndex(index, { heapAllIndexed: true })
        .build(db.raw.sql),
    );
    assert.ok(rows.length && rows.every((row) => row.passed));
  });

  it("verifies matching indexes", async () => {
    const rows = await db.query(
      diagnostics.verifyAllIndexes({ indexPattern: index }).build(db.raw.sql),
    );
    assert.ok(
      rows.length && rows.every((row) => row.indexname === index && row.passed),
    );
  });

  it("binds vector estimator samples", () => {
    const plan = diagnostics
      .vectorEstimatorInfo(index, "embedding", [
        [1, 2],
        [3, 4],
      ])
      .build(db.raw.sql);
    assert.deepStrictEqual(db.toSql(plan).params, [
      index,
      "embedding",
      "[1,2]",
      "[3,4]",
    ]);
  });
});
