import pg from "pg";
import type { SqlQueryPlan } from "@prisma/orm-family-sql/relational-core";

import postgres from "@prisma/orm-postgres/runtime";
import { contractFromJson } from "@prisma/orm-postgres/static";
import paradedb from "../src/runtime.ts";
import type { Contract } from "./generated/contract.d.ts";
import contractJson from "./generated/contract.json" with { type: "json" };

export const db = postgres({
  contract: contractFromJson<Contract>(contractJson),
  extensions: [paradedb],
  // The shared ParadeDB fixture is created by SQL, outside Prisma migrations.
  verifyContractSignature: false,
});

export const connectionString =
  process.env.DATABASE_URL ??
  "postgresql://postgres:postgres@localhost:5432/postgres";
export const client = new pg.Client({ connectionString });

export async function explain(plan: SqlQueryPlan) {
  const { sql, params } = db.toSql(plan);
  const { rows } = await client.query("EXPLAIN (COSTS OFF) " + sql, [
    ...params,
  ]);
  return rows.map((row) => row["QUERY PLAN"]).join("\n");
}
