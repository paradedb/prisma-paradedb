import { definePrismaConfig } from "@prisma/cli-engine";
import { defineConfig } from "@prisma/orm-postgres/config";
import paradedb from "../../src/control.ts";

export default definePrismaConfig({
  orm: defineConfig({
    contract: "./contract.prisma",
    output: "./generated",
    extensions: [paradedb],
    db: { connection: process.env.DATABASE_URL ?? "" },
  }),
});
