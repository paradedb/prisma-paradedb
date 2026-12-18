import { RawExpr } from "@prisma/orm-family-sql/relational-core/ast";
import {
  param,
  type Expression,
  type ScopeField,
} from "@prisma/orm-family-sql/relational-core/expression";

export type Field = Expression<ScopeField>;
export type SQL<C extends string = string> = Expression<{
  codecId: C;
  nullable: false;
}>;
type Value = Field | string | number | boolean | bigint;

export class SqlExpr<T extends ScopeField> implements Expression<T> {
  private readonly ast: ReturnType<Field["buildAst"]>;
  readonly returnType: T;
  constructor(ast: ReturnType<Field["buildAst"]>, returnType: T) {
    this.ast = ast;
    this.returnType = returnType;
  }
  buildAst() {
    return this.ast;
  }
}

function inferCodec(value: Exclude<Value, Field>) {
  if (typeof value === "boolean") return "pg/bool@1";
  if (typeof value === "bigint") return "pg/int8@1";
  if (typeof value === "number")
    return Number.isInteger(value) &&
      value >= -2147483648 &&
      value <= 2147483647
      ? "pg/int4@1"
      : "pg/float8@1";
  return "pg/text@1";
}

export function expression<const T extends ScopeField>(returns: T) {
  return (strings: TemplateStringsArray, ...values: Value[]) => {
    const parts: RawExpr["parts"][number][] = [strings[0] ?? ""];
    values.forEach((value, i) =>
      parts.push(
        typeof value === "object"
          ? value.buildAst()
          : param(value, { codecId: inferCodec(value) }),
        strings[i + 1] ?? "",
      ),
    );
    return new SqlExpr(new RawExpr({ parts, returns }), returns);
  };
}

function tag<C extends string>(codecId: C) {
  return expression({ codecId, nullable: false });
}
export const sql = tag("pg/text@1");
export const predicate = tag("pg/bool@1");
export const json = tag("pg/jsonb@1");
export const scoreExpr = tag("pg/float4@1");

// Only for validated syntax, never unescaped user input.
export function syntax(text: string) {
  const returns = { codecId: "pg/text@1", nullable: false } as const;
  return new SqlExpr(new RawExpr({ parts: [text], returns }), returns);
}

export function join(values: readonly Value[]) {
  // Keep the SQL expression flat even for thousands of bound terms.
  const parts = Array<string>(values.length + 1).fill(", ");
  parts[0] = parts[values.length] = "";
  return sql(Object.assign(parts, { raw: parts }), ...values);
}

// PostgreSQL named arguments. Omit only undefined so false and zero survive.
export function namedArgs(options: Record<string, Value | undefined>) {
  const args: SQL[] = [];
  for (const [key, value] of Object.entries(options)) {
    if (value !== undefined)
      args.push(sql`${syntax(identifier(key))} => ${value}`);
  }
  return args;
}

export function columnType(column: Field) {
  const params = column.returnType.codec?.typeParams;
  return params &&
    typeof params === "object" &&
    "sql" in params &&
    typeof params.sql === "string"
    ? params.sql
    : undefined;
}

export function identifier(name: string) {
  if (!name || name.includes("\0")) throw new Error("Invalid identifier");
  return '"' + name.replaceAll('"', '""') + '"';
}

export function tableName(name: string) {
  return name.split(".").map(identifier).join(".");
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
