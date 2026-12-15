import type { SqlQueryPlan } from "@prisma/orm-family-sql/relational-core";
import type { AsyncIterableResult } from "@prisma/orm-postgres/components/runtime";
import type { CodecTypes } from "@prisma/orm-postgres/contract-types";
import { sql, join, namedArgs, type SQL } from "./sql.ts";

// Keep fragments composable and supply the row codecs when used as a statement.
type Codec = keyof CodecTypes;
type Statement = (
  parts: TemplateStringsArray,
  query: SQL,
) => { returnsRow(columns: Record<string, Codec>): { build(): SqlQueryPlan } };

type Diagnostic<Row> = SQL & { build(tag: Statement): SqlQueryPlan<Row> };

type Database = {
  raw: { sql: Statement };
  query<Row>(plan: SqlQueryPlan<Row>): AsyncIterableResult<Row>;
};

// With a database, execute the same typed plan that callers can build manually.
function diagnostic<Args extends unknown[], Row>(
  build: (...args: Args) => Diagnostic<Row>,
) {
  function hasDatabase(
    args: Args | [Database, ...Args],
  ): args is [Database, ...Args] {
    const first = args[0];
    return (
      typeof first === "object" &&
      first !== null &&
      "query" in first &&
      "raw" in first
    );
  }

  function run(db: Database, ...args: Args): AsyncIterableResult<Row>;
  function run(...args: Args): Diagnostic<Row>;
  function run(...args: Args | [Database, ...Args]) {
    if (!hasDatabase(args)) return build(...args);
    const [db, ...params] = args;
    return db.query(build(...params).build(db.raw.sql));
  }
  return run;
}

function rows<Row>(
  query: SQL,
  columns: Record<keyof Row, Codec>,
): Diagnostic<Row> {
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

export const verifyIndex = diagnostic(verifyIndexQuery);

function verifyIndexQuery(index: string, options: VerifyIndexOptions = {}) {
  const args = namedArgs({
    ...verifyOptions(options),
    verbose: options.verbose,
    segment_ids:
      options.segmentIds && sql`ARRAY[${join(options.segmentIds)}]::integer[]`,
  });
  return rows<VerifyIndexResult>(
    sql`SELECT * FROM pdb.verify_index(${join([index, ...args])})`,
    checks,
  );
}

export const verifyAllIndexes = diagnostic(verifyAllIndexesQuery);

function verifyAllIndexesQuery(options: VerifyAllIndexesOptions = {}) {
  const args = namedArgs({
    schema_pattern: options.schemaPattern,
    index_pattern: options.indexPattern,
    ...verifyOptions(options),
  });
  return rows<VerifyAllIndexesResult>(
    sql`SELECT * FROM pdb.verify_all_indexes(${join(args)})`,
    { ...checks, schemaname: text, indexname: text },
  );
}

export const indexSegments = diagnostic(indexSegmentsQuery);

function indexSegmentsQuery(index: string) {
  return rows<IndexSegment>(sql`SELECT * FROM pdb.index_segments(${index})`, {
    partition_name: text,
    segment_idx: int,
    segment_id: text,
    num_docs: count,
    num_deleted: count,
    max_doc: count,
  });
}

export const indexes = diagnostic(indexesQuery);

function indexesQuery() {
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

export const synonymExpansion = diagnostic(synonymExpansionQuery);

function synonymExpansionQuery(index: string, input: string) {
  return rows<SynonymExpansionResult>(
    sql`SELECT "position", token, to_jsonb(alternatives) AS alternatives FROM pdb.synonym_expansion(${index}::regclass, ${input})`,
    { position: int, token: text, alternatives: json },
  );
}

function verifyOptions(options: VerifyIndexOptions) {
  return {
    heapallindexed: options.heapAllIndexed,
    sample_rate: options.sampleRate,
    report_progress: options.reportProgress,
    on_error_stop: options.onErrorStop,
  };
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
  vector_router: string | null;
  vector_router_levels: number[] | null;
  quantized: boolean;
  layers: number[] | null;
  quantizer_kinds: string[] | null;
  bytes_per_row: number | null;
};

export const vectorInfo = diagnostic(vectorInfoQuery);

function vectorInfoQuery(index: string, field: string) {
  return rows<VectorInfo>(
    sql`SELECT segno, vector_field, vector_format, vector_num_vectors::text,
        vector_num_centroids::text, vector_min_cluster_size::text,
        vector_max_cluster_size::text, vector_avg_cluster_size,
        vector_empty_clusters::text, vector_total_rows::text,
        vector_router, to_jsonb(vector_router_levels) AS vector_router_levels, quantized,
        to_jsonb(layers) AS layers, to_jsonb(quantizer_kinds) AS quantizer_kinds,
        bytes_per_row
      FROM paradedb.vector_info(${index}::regclass, ${field}::text)`,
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
      vector_router: text,
      vector_router_levels: json,
      quantized: bool,
      layers: json,
      quantizer_kinds: json,
      bytes_per_row: int,
    },
  );
}

export const vectorConfig = diagnostic(vectorConfigQuery);

function vectorConfigQuery(index: string, field: string) {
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

export const vectorEstimatorInfo = diagnostic(vectorEstimatorInfoQuery);

function vectorEstimatorInfoQuery(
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
