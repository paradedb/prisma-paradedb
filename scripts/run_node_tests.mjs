import { mkdirSync, readdirSync } from "node:fs";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";

mkdirSync("coverage", { recursive: true });
const args = process.argv.slice(2);
const files = args.filter((arg) => arg.startsWith("tests/"));
const options = args.filter((arg) => !arg.startsWith("tests/"));
// Sign the test contract in a disposable database. Never modify the
// application schema or Prisma's migration history at DATABASE_URL.
const url = new URL(
  process.env.DATABASE_URL ??
    "postgresql://postgres:postgres@localhost:5432/postgres",
);
const admin = new pg.Client({ connectionString: url.href });
const database = "prisma_paradedb_" + randomUUID().replaceAll("-", "");
await admin.connect();
try {
  await admin.query(`CREATE DATABASE ${database}`);
  try {
    await admin.query(
      `ALTER DATABASE ${database} SET search_path TO public, paradedb`,
    );
    url.pathname = "/" + database;
    url.searchParams.delete("database");
    url.searchParams.delete("dbname");
    const env = {
      ...process.env,
      DATABASE_URL: url.href,
      NODE_DISABLE_COMPILE_CACHE: "1",
    };
    execFileSync("prisma", ["db", "init", "--yes", "--no-advance-ref"], {
      cwd: "tests",
      env,
      stdio: "inherit",
    });
    const result = spawnSync(
      process.execPath,
      [
        "--experimental-strip-types",
        "--test",
        "--experimental-test-coverage",
        "--test-coverage-include=src/**/*.ts",
        "--test-reporter=spec",
        "--test-reporter-destination=stdout",
        "--test-reporter=lcov",
        "--test-reporter-destination=coverage/lcov.info",
        ...options,
        ...(files.length
          ? files
          : readdirSync("tests")
              .filter((file) => file.endsWith(".test.ts"))
              .map((file) => `tests/${file}`)),
      ],
      {
        stdio: "inherit",
        env,
      },
    );
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } finally {
    await admin.query(`DROP DATABASE ${database} WITH (FORCE)`);
  }
} finally {
  await admin.end();
}
