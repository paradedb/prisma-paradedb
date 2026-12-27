import type {
  RawAffectedCountQuery,
  SqlQueryPlan,
  SqlStatementStats,
} from "@prisma/orm-family-sql/relational-core";
import type {
  ColumnRef,
  DeferredIndexColumn,
  DeferredIndexExpression,
} from "@prisma/orm-family-sql/contract-ts/contract-builder";
import { SqlExpression } from "@prisma/orm-family-sql/contract/sql-expression";
import type { IndexTypes } from "./index-types.ts";
import {
  syntax,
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
  typeParams: { sql: string; dimensions?: number };
};

function vectorColumn(
  kind: VectorKind,
  { dimensions }: VectorOptions,
): VectorColumn {
  if (!Number.isSafeInteger(dimensions) || dimensions < 1)
    throw new RangeError("Vector dimensions must be a positive integer");
  return {
    codecId: kind === "vector" ? "paradedb/pgvector@1" : "paradedb/vector@1",
    typeParams: {
      sql: `${kind}(${dimensions})`,
      ...(kind === "pdb.vector" ? { dimensions } : {}),
    },
  };
}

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
type ContractField = ColumnRef | MappedField;
type MappedField = {
  field: ColumnRef;
  render: (column: DeferredIndexColumn) => SqlExpression;
};

function isIndexField(field: IndexField | ContractField): field is IndexField {
  return typeof field === "string" || field instanceof SqlExpression;
}

// Prisma resolves column names and codecs when it lowers the contract.
// Standalone SQL already uses physical names, so render those immediately.
function indexField(
  field: IndexField | ContractField,
  format: (sql: string, codecId?: string) => string,
): SqlExpression | MappedField {
  const render = (value: string, codecId?: string) =>
    new SqlExpression(format(value, codecId));
  if (typeof field === "string") return render(identifier(field));
  if (field instanceof SqlExpression) return render(field.text);
  if ("field" in field)
    return {
      field: field.field,
      render: (col) => render(field.render(col).text, col.codecId),
    };
  return { field, render: (col) => render(identifier(col.name), col.codecId) };
}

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
) {
  const type = renderTokenizer(tokenizer);
  return indexField(column, (field) => `((${field})::${type})`);
}

export type VectorMetric = "l2" | "cosine" | "ip";
type VectorType = VectorKind | VectorColumn;
export function vectorField(
  column: ColumnRef,
  metric?: VectorMetric,
  type?: VectorType,
): MappedField;
export function vectorField(
  column: string,
  metric?: VectorMetric,
  type?: VectorType,
): SqlExpression;
export function vectorField(
  column: string | ColumnRef,
  metric: VectorMetric = "l2",
  type?: VectorType,
) {
  if (!["l2", "cosine", "ip"].includes(metric))
    throw new Error("Invalid vector metric");
  return indexField(column, (field, codecId) => {
    const pgvector =
      typeof type === "string"
        ? type === "vector"
        : ["paradedb/pgvector@1", "pg/vector@1"].includes(
            type?.codecId ?? codecId ?? "",
          );
    return `${field} ${pgvector ? "" : "pdb."}vector_${metric}_ops`;
  });
}

export function jsonText(column: ColumnRef, key: string): MappedField;
export function jsonText(column: string, key: string): SqlExpression;
export function jsonText(column: Field, key: string): SQL;
export function jsonText(
  column: Field | string | ColumnRef,
  key: string,
): SQL | SqlExpression | MappedField {
  if (typeof column !== "string" && "buildAst" in column)
    return sql`${column} ->> ${key}`;
  return indexField(column, (field) => `${field} ->> ${quote(key)}`);
}

/** Resolve mapped column names when Prisma builds the contract. */
export function indexExpression(
  ...fields: [IndexField, ...IndexField[]]
): SqlExpression;
export function indexExpression(
  ...fields: [ContractField, ...ContractField[]]
): DeferredIndexExpression;
export function indexExpression(
  ...fields: (IndexField | ContractField)[]
): SqlExpression | DeferredIndexExpression {
  if (fields.every(isIndexField))
    return new SqlExpression(
      fields
        .map((f) => (typeof f === "string" ? identifier(f) : f.text))
        .join(", "),
    );
  if (!fields.every((f): f is ContractField => !isIndexField(f)))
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

type ContractIndex = {
  readonly name: string;
  readonly prefix?: string;
  readonly type?: string;
};

type IndexContract = {
  readonly storage: {
    readonly namespaces: Record<
      string,
      {
        readonly entries: {
          readonly table?: Record<
            string,
            { readonly indexes?: readonly ContractIndex[] }
          >;
        };
      }
    >;
  };
};

/** Resolve a Prisma index name or exact map to its physical PostgreSQL name.
 * Pass the emitted contract JSON and the database table name.
 */
export function indexName(
  contract: IndexContract,
  table: string,
  name: string,
  schema = "public",
): string {
  const tables = contract.storage.namespaces[schema]?.entries?.table;
  const matches = tables?.[table]?.indexes?.filter(
    (index) =>
      index.type === "paradedb" && (index.prefix ?? index.name) === name,
  );
  if (!matches?.length)
    throw new Error(`No ParadeDB index "${name}" on ${schema}.${table}`);
  if (matches.length > 1)
    throw new Error(`Ambiguous ParadeDB index "${name}" on ${schema}.${table}`);
  return matches[0].name;
}

/** Resolve a quoted regclass name for diagnostics, independent of search_path. */
export function qualifiedIndexName(
  contract: IndexContract,
  table: string,
  name: string,
  schema = "public",
): string {
  return (
    identifier(schema) +
    "." +
    identifier(indexName(contract, table, name, schema))
  );
}

type CreateIndexOptions = ParadedbIndexOptions & {
  concurrently?: boolean;
  where?: SqlExpression;
};

type Database = {
  raw: {
    sql(
      parts: TemplateStringsArray,
      statement: SQL,
    ): { affectedCount(): RawAffectedCountQuery };
  };
  execute(plan: SqlQueryPlan): Promise<SqlStatementStats>;
};

/** Create an index on an existing table. Run concurrent builds outside a transaction. */
export function createIndex(
  db: Database,
  table: string,
  name: string,
  fields: readonly [IndexField, ...IndexField[]],
  options: CreateIndexOptions = {},
) {
  const statement = createIndexSql(
    table,
    name,
    indexExpression(...fields),
    options,
  );
  return db.execute(db.raw.sql`${syntax(statement)}`.affectedCount().build());
}

/** Standalone DDL for builds outside the Prisma contract, including CONCURRENTLY. */
export function createIndexSql(
  table: string,
  name: string,
  expression: SqlExpression,
  options: CreateIndexOptions = {},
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
