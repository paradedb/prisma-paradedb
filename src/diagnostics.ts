import type { SqlQueryPlan } from "@prisma/orm-family-sql/relational-core";
import { sql, join, type SQL } from "./sql.ts";

// Keep fragments composable and supply the row codecs when used as a statement.
type Codec =
  | "pg/text@1"
  | "pg/int4@1"
  | "pg/int8number@1"
  | "pg/bool@1"
  | "pg/jsonb@1"
  | "pg/float4@1"
  | "pg/float8@1"
  | "pg/oid@1";
type Statement = (
  parts: TemplateStringsArray,
  query: SQL,
) => { returnsRow(columns: Record<string, Codec>): { build(): SqlQueryPlan } };
function rows<Row>(query: SQL, columns: Record<keyof Row, Codec>) {
  return Object.assign(query, {
    build(tag: Statement): SqlQueryPlan<Row> {
      return tag`${query}`.returnsRow(columns).build() as SqlQueryPlan<Row>;
    },
  });
}
const text = "pg/text@1",
  int = "pg/int4@1",
  count = "pg/int8number@1",
  bool = "pg/bool@1",
  json = "pg/jsonb@1";
const checks = { check_name: text, passed: bool, details: text } as const;

export type VerifyIndexOptions = {
  heapAllIndexed?: boolean;
  sampleRate?: number;
  reportProgress?: boolean;
  verbose?: boolean;
  onErrorStop?: boolean;
  segmentIds?: number[];
};

export type VerifyAllIndexesOptions = Omit<
  VerifyIndexOptions,
  "verbose" | "segmentIds"
> & {
  schemaPattern?: string;
  indexPattern?: string;
};

export type VerifyIndexResult = {
  check_name: string;
  passed: boolean;
  details: string;
};

export type VerifyAllIndexesResult = VerifyIndexResult & {
  schemaname: string;
  indexname: string;
};
export type IndexSegment = {
  partition_name: string;
  segment_idx: number;
  segment_id: string;
  num_docs: number;
  num_deleted: number;
  max_doc: number;
};

export type IndexInfo = {
  schemaname: string;
  tablename: string;
  indexname: string;
  indexrelid: number;
  num_segments: number;
  total_docs: number;
};

export function verifyIndex(index: string, options: VerifyIndexOptions = {}) {
  return rows<VerifyIndexResult>(
    sql`SELECT * FROM pdb.verify_index(${index}${renderVerifyIndexOptions(options)})`,
    checks,
  );
}

export function verifyAllIndexes(options: VerifyAllIndexesOptions = {}) {
  const args: SQL[] = [];

  if (options.schemaPattern !== undefined)
    args.push(sql`schema_pattern => ${options.schemaPattern}`);
  if (options.indexPattern !== undefined)
    args.push(sql`index_pattern => ${options.indexPattern}`);
  args.push(...collectVerifyOptions(options));

  return rows<VerifyAllIndexesResult>(
    sql`SELECT * FROM pdb.verify_all_indexes(${join(args)})`,
    { ...checks, schemaname: text, indexname: text },
  );
}

export function indexSegments(index: string) {
  return rows<IndexSegment>(sql`SELECT * FROM pdb.index_segments(${index})`, {
    partition_name: text,
    segment_idx: int,
    segment_id: text,
    num_docs: count,
    num_deleted: count,
    max_doc: count,
  });
}

export function indexes() {
  return rows<IndexInfo>(sql`SELECT * FROM pdb.indexes()`, {
    schemaname: text,
    tablename: text,
    indexname: text,
    indexrelid: "pg/oid@1",
    num_segments: int,
    total_docs: count,
  });
}

export type SynonymExpansionResult = {
  position: number;
  token: string;
  alternatives: string[];
};

export function synonymExpansion(index: string, input: string) {
  return rows<SynonymExpansionResult>(
    sql`SELECT "position", token, to_jsonb(alternatives) AS alternatives FROM pdb.synonym_expansion(${index}::regclass, ${input})`,
    { position: int, token: text, alternatives: json },
  );
}

function renderVerifyIndexOptions(options: VerifyIndexOptions): SQL {
  const args = collectVerifyOptions(options);

  if (options.verbose !== undefined)
    args.push(sql`verbose => ${options.verbose}`);
  if (options.segmentIds !== undefined)
    args.push(sql`segment_ids => ${renderIntegerArray(options.segmentIds)}`);

  return args.length ? sql`, ${join(args)}` : sql``;
}

function collectVerifyOptions(
  options: VerifyIndexOptions | VerifyAllIndexesOptions,
): SQL[] {
  const args: SQL[] = [];

  if (options.heapAllIndexed !== undefined)
    args.push(sql`heapallindexed => ${options.heapAllIndexed}`);
  if (options.sampleRate !== undefined)
    args.push(sql`sample_rate => ${options.sampleRate}`);
  if (options.reportProgress !== undefined)
    args.push(sql`report_progress => ${options.reportProgress}`);
  if (options.onErrorStop !== undefined)
    args.push(sql`on_error_stop => ${options.onErrorStop}`);

  return args;
}

function renderIntegerArray(values: number[]): SQL {
  return sql`ARRAY[${join(values)}]::integer[]`;
}

export type VectorConfig = {
  index_oid: number;
  quantized: boolean;
  layers: number[] | null;
  bytes_per_row: number | null;
  settings_version: number | null;
};

export type VectorEstimatorInfo = {
  depth: number;
  bias: number;
  spread: number;
  sample_rows: number;
  query_count: number;
  query_source: string;
};

export type VectorInfo = {
  segno: string;
  vector_field: string;
  vector_format: string;
  vector_num_vectors: string;
  vector_num_centroids: string | null;
  vector_min_cluster_size: string | null;
  vector_max_cluster_size: string | null;
  vector_avg_cluster_size: number | null;
  vector_empty_clusters: string | null;
  vector_total_rows: string | null;
  quantized: boolean;
  layers: number[] | null;
  quantizer_kinds: string[] | null;
  bytes_per_row: number | null;
};

export function vectorInfo(index: string, field: string) {
  return rows<VectorInfo>(
    sql`SELECT segno, vector_field, vector_format, vector_num_vectors::text, vector_num_centroids::text, vector_min_cluster_size::text, vector_max_cluster_size::text, vector_avg_cluster_size, vector_empty_clusters::text, vector_total_rows::text, quantized, to_jsonb(layers) AS layers, to_jsonb(quantizer_kinds) AS quantizer_kinds, bytes_per_row FROM paradedb.vector_info(${index}::regclass, ${field}::text)`,
    {
      segno: text,
      vector_field: text,
      vector_format: text,
      vector_num_vectors: text,
      vector_num_centroids: text,
      vector_min_cluster_size: text,
      vector_max_cluster_size: text,
      vector_avg_cluster_size: "pg/float8@1",
      vector_empty_clusters: text,
      vector_total_rows: text,
      quantized: bool,
      layers: json,
      quantizer_kinds: json,
      bytes_per_row: int,
    },
  );
}

export function vectorConfig(index: string, field: string) {
  return rows<VectorConfig>(
    sql`SELECT index_oid, quantized, to_jsonb(layers) AS layers, bytes_per_row, settings_version FROM paradedb.vector_config(${index}::regclass, ${field}::text)`,
    {
      index_oid: "pg/oid@1",
      quantized: bool,
      layers: json,
      bytes_per_row: int,
      settings_version: int,
    },
  );
}

export function vectorEstimatorInfo(
  index: string,
  field: string,
  queries?: readonly (readonly number[])[],
) {
  const queryArg =
    queries === undefined
      ? sql``
      : sql`, ARRAY[${join(
          queries.map((query) => sql`${JSON.stringify(query)}::pdb.vector`),
        )}]::pdb.vector[]`;
  return rows<VectorEstimatorInfo>(
    sql`SELECT * FROM paradedb.vector_estimator_info(${index}::regclass, ${field}::text${queryArg})`,
    {
      depth: int,
      bias: "pg/float4@1",
      spread: "pg/float4@1",
      sample_rows: int,
      query_count: int,
      query_source: text,
    },
  );
}
