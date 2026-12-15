import type {
  ColumnRef,
  DeferredIndexColumn,
  DeferredIndexExpression,
} from "@prisma/orm-family-sql/contract-ts/contract-builder";
import { SqlExpression } from "@prisma/orm-family-sql/contract/sql-expression";
import type { IndexTypes } from "./index-types.ts";
import {
  identifier,
  tableName,
  quote,
  numeric,
  sql,
  type SQL,
  type Field,
} from "./sql.ts";
import {
  renderTokenizer,
  renderSearchTokenizer,
  type Tokenizer,
} from "./tokenizer.ts";

type VectorKind = "pdb.vector" | "vector";
type VectorOptions = { dimensions: number };
type VectorColumn = {
  codecId: "paradedb/vector@1" | "paradedb/pgvector@1";
  typeParams: { sql: string };
};

function vectorColumn(
  kind: VectorKind,
  { dimensions }: VectorOptions,
): VectorColumn {
  if (!Number.isSafeInteger(dimensions) || dimensions < 1)
    throw new RangeError("Vector dimensions must be a positive integer");
  return {
    codecId: kind === "vector" ? "paradedb/pgvector@1" : "paradedb/vector@1",
    typeParams: { sql: `${kind}(${dimensions})` },
  };
}

// Prisma 8 RC drops the schema qualifier during verification. Create native columns in SQL.
export function vector(config: VectorOptions): VectorColumn {
  return vectorColumn("pdb.vector", config);
}

export function pgvector(config: VectorOptions): VectorColumn {
  return vectorColumn("vector", config);
}

export type ParadedbIndexOptions = {
  searchTokenizer?: Tokenizer;
  layerSizes?: string;
  backgroundLayerSizes?: string;
  mutableSegmentRows?: number;
  trainingSampleRatio?: number;
  targetLeafSize?: number;
  partitionBy?: readonly string[];
  targetSegmentCount?: number;
  quantization?: 0 | readonly (1 | 2 | 3 | 4)[];
};

// Prisma serializes the SQL option names into its contract.
export function indexOptions(
  o: ParadedbIndexOptions,
): IndexTypes["paradedb"]["options"] {
  const options: IndexTypes["paradedb"]["options"] = {};
  if (o.searchTokenizer)
    options.search_tokenizer = renderSearchTokenizer(o.searchTokenizer);
  if (o.trainingSampleRatio !== undefined)
    options.training_sample_ratio = o.trainingSampleRatio;
  if (o.targetLeafSize !== undefined)
    options.target_leaf_size = o.targetLeafSize;
  if (o.partitionBy) options.partition_by = o.partitionBy.join(",");
  if (o.targetSegmentCount !== undefined)
    options.target_segment_count = o.targetSegmentCount;
  if (o.quantization !== undefined)
    options.quantization = JSON.stringify(o.quantization);
  if (o.layerSizes !== undefined) options.layer_sizes = o.layerSizes;
  if (o.backgroundLayerSizes !== undefined)
    options.background_layer_sizes = o.backgroundLayerSizes;
  if (o.mutableSegmentRows !== undefined)
    options.mutable_segment_rows = o.mutableSegmentRows;
  return options;
}

type IndexField = string | SqlExpression;
function render(field: IndexField) {
  return typeof field === "string" ? identifier(field) : field.text;
}

type ContractField = ColumnRef | MappedField;
type MappedField = {
  field: ColumnRef;
  render: (column: DeferredIndexColumn) => SqlExpression;
};

export function paradedbField(
  column: ContractField,
  tokenizer: Tokenizer,
): MappedField;
export function paradedbField(
  column: IndexField,
  tokenizer: Tokenizer,
): SqlExpression;
export function paradedbField(
  column: IndexField | ContractField,
  tokenizer: Tokenizer,
): SqlExpression | MappedField {
  if (typeof column !== "string" && !(column instanceof SqlExpression)) {
    if ("field" in column)
      return {
        field: column.field,
        render: (col) => paradedbField(column.render(col), tokenizer),
      };
    return {
      field: column,
      render: (col) => paradedbField(col.name, tokenizer),
    };
  }
  return new SqlExpression(
    `((${render(column)})::${renderTokenizer(tokenizer)})`,
  );
}

export type VectorMetric = "l2" | "cosine" | "ip";
export function vectorField(
  column: ColumnRef,
  metric?: VectorMetric,
  type?: VectorKind | VectorColumn,
): MappedField;
export function vectorField(
  column: string,
  metric?: VectorMetric,
  type?: VectorKind | VectorColumn,
): SqlExpression;
export function vectorField(
  column: string | ColumnRef,
  metric: VectorMetric = "l2",
  type?: VectorKind | VectorColumn,
) {
  if (typeof column !== "string")
    return {
      field: column,
      render: (col: DeferredIndexColumn) =>
        vectorField(
          col.name,
          metric,
          type ??
            (col.codecId === "paradedb/pgvector@1" ? "vector" : "pdb.vector"),
        ),
    };
  const kind =
    typeof type === "string"
      ? type
      : type?.codecId === "paradedb/pgvector@1"
        ? "vector"
        : "pdb.vector";
  if (!["l2", "cosine", "ip"].includes(metric))
    throw new Error("Invalid vector metric");
  return new SqlExpression(
    `${identifier(column)} ${kind === "vector" ? "" : "pdb."}vector_${metric}_ops`,
  );
}

export function jsonText(column: ColumnRef, key: string): MappedField;
export function jsonText(column: string, key: string): SqlExpression;
export function jsonText(column: Field, key: string): SQL;
export function jsonText(
  column: Field | string | ColumnRef,
  key: string,
): SQL | SqlExpression | MappedField {
  if (typeof column !== "string" && "fieldName" in column)
    return { field: column, render: (col) => jsonText(col.name, key) };
  return typeof column === "string"
    ? new SqlExpression(`${identifier(column)} ->> ${quote(key)}`)
    : sql`${column} ->> ${key}`;
}

/** Resolve contract fields after Prisma applies column mappings and naming conventions. */
export function indexExpression(
  ...fields: [IndexField, ...IndexField[]]
): SqlExpression;
export function indexExpression(
  ...fields: [ContractField, ...ContractField[]]
): DeferredIndexExpression;
export function indexExpression(
  ...fields: IndexField[] | ContractField[]
): SqlExpression | DeferredIndexExpression {
  if (fields.every((f) => typeof f === "string" || f instanceof SqlExpression))
    return new SqlExpression(fields.map(render).join(", "));
  if (
    !fields.every((f) => typeof f !== "string" && !(f instanceof SqlExpression))
  )
    throw new TypeError("Cannot mix column references and SQL names");
  return {
    fields: fields.map((f) => ("field" in f ? f.field : f)),
    render: (columns) =>
      fields
        .map((f, i) =>
          "field" in f
            ? f.render(columns[i]).text
            : identifier(columns[i].name),
        )
        .join(", "),
  };
}

/** Standalone DDL for builds outside the Prisma contract, including CONCURRENTLY. */
export function createIndexSql(
  table: string,
  name: string,
  expression: SqlExpression,
  options: ParadedbIndexOptions & {
    concurrently?: boolean;
    where?: SqlExpression;
  } = {},
) {
  const settings = Object.entries(indexOptions(options)).map(
    ([k, v]) => k + "=" + (typeof v === "number" ? numeric(v) : quote(v)),
  );
  const suffix = settings.length ? " WITH (" + settings.join(", ") + ")" : "";
  const prefix = options.concurrently
    ? "CREATE INDEX CONCURRENTLY"
    : "CREATE INDEX";
  const where = options.where ? " WHERE " + options.where.text : "";
  return `${prefix} ${identifier(name)} ON ${tableName(table)} USING paradedb (${expression.text})${suffix}${where}`;
}
