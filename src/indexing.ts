import { identifier, quote, numeric, sql, syntax, type Field } from "./sql.ts";
import { renderTokenizer, type Tokenizer } from "./tokenizer.ts";
import type { ParadedbIndexOptions } from "./index-types.ts";

export function paradedbField(column: string, tokenizer: Tokenizer) {
  return { column, tokenizer };
}
export type VectorMetric = "l2" | "cosine" | "ip";
export function vectorField(
  column: string,
  metric: VectorMetric = "l2",
  kind: "pdb.vector" | "vector" = "pdb.vector",
) {
  return { column, metric, kind };
}

export function jsonText(column: Field, key: string) {
  return sql`${column} ->> ${key}`;
}

type IndexField =
  string | ReturnType<typeof paradedbField> | ReturnType<typeof vectorField>;
function renderField(field: IndexField) {
  if (typeof field === "string") return identifier(field);
  const column = identifier(field.column);
  if ("tokenizer" in field)
    return `((${column})::${renderTokenizer(field.tokenizer)})`;
  if (!["l2", "cosine", "ip"].includes(field.metric))
    throw new Error("Invalid vector metric");
  return `${column} ${field.kind === "vector" ? "" : "pdb."}vector_${field.metric}_ops`;
}

// Prisma contract indexes currently accept plain columns only. Use this in
// a SQL migration for expression indexes and per-column operator classes.
export function paradedbIndex(
  name: string,
  table: string,
  fields: readonly [IndexField, ...IndexField[]],
  options: ParadedbIndexOptions = {},
) {
  const settings = Object.entries(options).map(
    ([key, value]) =>
      identifier(key) +
      " = " +
      (typeof value === "number" ? numeric(value) : quote(value)),
  );
  const suffix = settings.length ? " WITH (" + settings.join(", ") + ")" : "";
  return syntax(
    `CREATE INDEX ${identifier(name)} ON ${identifier(table)} USING paradedb (${fields.map(renderField).join(", ")})${suffix}`,
  );
}
