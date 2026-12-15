import { RawExpr } from "@prisma/orm-family-sql/relational-core/ast";
import {
  ExpressionImpl,
  isExpression,
  toExpr,
  type Expression,
  type ScopeField,
} from "@prisma/orm-family-sql/relational-core/expression";

export type Field = Expression<ScopeField>;
export type Value = Field | string | number | boolean | bigint | null;
type Parts = RawExpr["parts"];

// Compose Prisma expressions, preserving column references and parameter codecs.
export class SQL<C extends string = string> extends ExpressionImpl<{
  codecId: C;
  nullable: false;
}> {
  readonly parts: Parts;
  constructor(parts: Parts, codecId: C) {
    const returns = { codecId, nullable: false } as const;
    super(new RawExpr({ parts, returns }), returns);
    this.parts = parts;
  }
}

function bind(value: Exclude<Value, null>) {
  if (isExpression(value)) return value.buildAst();
  if (typeof value === "boolean")
    return toExpr(value, { codecId: "pg/bool@1" });
  if (typeof value === "bigint") return toExpr(value, { codecId: "pg/int8@1" });
  if (typeof value === "number") {
    const int4 =
      Number.isInteger(value) && value >= -2147483648 && value <= 2147483647;
    return toExpr(value, { codecId: int4 ? "pg/int4@1" : "pg/float8@1" });
  }
  return toExpr(value, { codecId: "pg/text@1" });
}

function tag<C extends string>(codec: C) {
  return (strings: TemplateStringsArray, ...values: Value[]) => {
    const parts: Parts[number][] = [strings[0]];
    values.forEach((value, i) => {
      if (value instanceof SQL) parts.push(...value.parts);
      else if (value === null) parts.push("NULL");
      else parts.push(bind(value));
      parts.push(strings[i + 1]);
    });
    return new SQL(parts, codec);
  };
}
export const sql = tag("pg/text@1");
export const predicate = tag("pg/bool@1");
export const json = tag("pg/jsonb@1");
export const scoreExpr = tag("pg/float4@1");
export const distance = tag("pg/float8@1");
export function join(values: readonly Value[]) {
  return new SQL(
    values.flatMap((v, i) => [...(i ? [", "] : []), ...sql`${v}`.parts]),
    "pg/text@1",
  );
}
// Only for SQL syntax, never for unescaped user input.
export function syntax(text: string) {
  return new SQL([text], "pg/text@1");
}

export function identifier(name: string) {
  if (!name || name.includes("\0")) throw new Error("Invalid identifier");
  return '"' + name.replaceAll('"', '""') + '"';
}

export function quote(value: string) {
  return (
    (value.includes("\\") ? "E" : "") +
    "'" +
    value.replaceAll("\\", "\\\\").replaceAll("'", "''") +
    "'"
  );
}

export function numeric(value: number) {
  if (!Number.isFinite(value)) throw new RangeError("Expected a finite number");
  return String(value);
}
