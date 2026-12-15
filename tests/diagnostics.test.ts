import assert from "node:assert/strict";
import { test, after } from "node:test";
import { db } from "./db.ts";
import { diagnostics } from "../src/index.ts";

const runtime = await db.connect({ url: process.env.DATABASE_URL! });
after(() => runtime.close());
test("inspect and verify the contract index", async () => {
  const rows = await db.query(
    db.raw.sql`${diagnostics.indexes()}`
      .returnsRow({ indexname: "pg/text@1" })
      .build(),
  );
  const index = rows.find((row) =>
    row.indexname.startsWith("mock_items_idx"),
  )?.indexname;
  assert.ok(index);
  const checks = await db.query(
    db.raw.sql`${diagnostics.verifyIndex(index)}`
      .returnsRow({ passed: "pg/bool@1" })
      .build(),
  );
  assert.ok(checks.length && checks.every((row) => row.passed));
});
