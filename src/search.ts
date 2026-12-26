import type { AnyFromSource } from "@prisma/orm-family-sql/relational-core/ast";
import { SqlExpression } from "@prisma/orm-family-sql/contract/sql-expression";
import type { CodecTypes } from "@prisma/orm-postgres/contract-types";
import {
  type TraitExpression,
  type Expression,
} from "@prisma/orm-family-sql/relational-core/expression";
import {
  type Field,
  type SQL,
  expression,
  SqlExpr,
  columnType,
  sql,
  predicate,
  json,
  scoreExpr,
  syntax,
  identifier,
  tableName,
  quote,
  numeric,
  join,
  namedArgs,
} from "./sql.ts";
import { type Tokenizer, renderTokenizer } from "./tokenizer.ts";

type TextField = Extract<
  TraitExpression<readonly ["textual"], boolean, CodecTypes>,
  Field
>;
type VectorField = Expression<{
  codecId: "paradedb/vector@1" | "paradedb/pgvector@1" | "pg/vector@1";
  nullable: boolean;
  many?: never;
}>;

type SearchValue = string | string[] | Field;

export function boost(value: SearchValue, factor: number): SQL<"pg/text@1"> {
  return sql`${renderSearchValue(value)}::pdb.boost(${syntax(numeric(factor))})`;
}

export function constant(value: SearchValue, score: number): SQL<"pg/text@1"> {
  return sql`${renderSearchValue(value)}::pdb.const(${syntax(numeric(score))})`;
}

export function slop(value: SearchValue, n: number): SQL<"pg/text@1"> {
  if (!Number.isSafeInteger(n) || n < 0)
    throw new RangeError("Expected non-negative slop");
  return sql`${renderSearchValue(value)}::pdb.slop(${syntax(numeric(n))})`;
}

export function fuzzy(
  value: SearchValue,
  distance: number,
  prefix?: boolean,
  transpositionCostOne?: boolean,
): SQL<"pg/text@1"> {
  if (!Number.isInteger(distance) || distance < 0 || distance > 2)
    throw new RangeError("Fuzzy distance must be 0, 1 or 2");
  const args = [numeric(distance)];
  if (prefix !== undefined || transpositionCostOne !== undefined)
    args.push(prefix ? "t" : "f");
  if (transpositionCostOne !== undefined)
    args.push(transpositionCostOne ? "t" : "f");

  return sql`${renderSearchValue(value)}::pdb.fuzzy(${syntax(args.join(", "))})`;
}

export function tokenize(
  value: SearchValue,
  tokenizer: Tokenizer,
): SQL<"pg/text@1"> {
  return sql`${renderSearchValue(value)}::${syntax(renderTokenizer(tokenizer))}`;
}

export function alias(column: Field, alias: string): SQL<"pg/text@1"> {
  return sql`((${column})::pdb.alias(${syntax(quote(alias))}))`;
}

export function score(column: Field): SQL<"pg/float4@1"> {
  return scoreExpr`pdb.score(${column})`;
}

/** The server can add or rename the other keys of an explanation between releases. */
export type ScoreExplanation = {
  value: number;
  [key: string]: unknown;
};

/** Explain the BM25 score of the row. Pass the same column as to `score`. */
export function explainScore(column: Field) {
  return expression({
    codecId: "paradedb/score@1",
    nullable: false,
  })`pdb.explain_score(${column})`;
}

export function exists(column: Field): SQL<"pg/bool@1"> {
  return predicate`${column} @@@ pdb.exists()`;
}

export type SnippetOptions = {
  startTag?: string;
  endTag?: string;
  maxNumChars?: number;
};
export type SnippetsOptions = SnippetOptions & {
  limit?: number;
  offset?: number;
  sortBy?: "score" | "position";
};

export function snippet(column: Field, options?: SnippetOptions) {
  return expression({
    codecId: "pg/text@1",
    nullable: true,
  })`pdb.snippet(${column}${renderSnippetOptions(options)})`;
}

export function snippets(column: Field, options?: SnippetsOptions) {
  return expression({
    codecId: "pg/text@1",
    many: true,
    elementNullable: false,
    codec: { codecId: "pg/text@1", many: true },
    nullable: false,
  })`pdb.snippets(${column}${renderSnippetOptions(options)})`;
}

function renderSnippetOptions(options: SnippetsOptions = {}): SQL {
  const args = namedArgs({
    start_tag: options.startTag,
    end_tag: options.endTag,
    max_num_chars: options.maxNumChars,
    limit: options.limit,
    offset: options.offset,
    sort_by: options.sortBy,
  });
  return args.length ? sql`, ${join(args)}` : sql``;
}

export function snippetPositions(
  column: Field,
  options: { limit?: number; offset?: number } = {},
) {
  return expression({
    codecId: "paradedb/positions@1",
    nullable: true,
  })`to_jsonb(pdb.snippet_positions(${column}${renderSnippetOptions(options)}))`;
}

export function match(column: TextField, value: string | Field) {
  return predicate`${column} @@@ ${value}`;
}

export function matchAll(
  column: TextField,
  value: SearchValue,
): SQL<"pg/bool@1"> {
  return predicate`${column} &&& ${renderSearchValue(value)}`;
}

export function matchAny(
  column: TextField,
  value: SearchValue,
): SQL<"pg/bool@1"> {
  return predicate`${column} ||| ${renderSearchValue(value)}`;
}

type SynonymTable = {
  readonly columns: object;
  buildAst(): AnyFromSource;
};

function synonymTableName(table: string | SynonymTable) {
  if (typeof table === "string") return tableName(table);
  const source = table.buildAst();
  if (source.kind !== "table-source") {
    throw new TypeError("Synonym rules require a table");
  }
  return source.namespaceId === undefined
    ? identifier(source.name)
    : identifier(source.namespaceId) + "." + identifier(source.name);
}

export type ExpandOptions =
  Record<string, string | number | boolean | readonly string[]> | SqlExpression;

export function expand<T extends string | SynonymTable>(
  text: string | Field,
  table: T,
  rule: T extends SynonymTable ? keyof T["columns"] & string : string,
  where: ExpandOptions = {},
) {
  // Inline the set predicate so PostgreSQL can select a partial synonym index.
  const filters =
    where instanceof SqlExpression
      ? [where.text]
      : Object.entries(where).map(([key, value]) => {
          const column = identifier(key);
          if (Array.isArray(value)) {
            if (!value.length) return "FALSE";
            return column + " IN (" + value.map(quote).join(", ") + ")";
          }
          const literal =
            typeof value === "number" ? numeric(value) : quote(String(value));
          return column + " = " + literal;
        });
  const clause = filters.length ? " WHERE " + filters.join(" AND ") : "";
  return sql`(SELECT pdb.expand(${text}, ${syntax(identifier(rule))}) FROM ${syntax(synonymTableName(table) + clause)})`;
}

export function phrase(
  column: TextField,
  value: SearchValue,
): SQL<"pg/bool@1"> {
  return predicate`${column} ### ${renderSearchValue(value)}`;
}

export function phrasePrefix(
  column: TextField,
  phrases: string[],
  maxExpansions?: number,
): SQL<"pg/bool@1"> {
  return maxExpansions === undefined
    ? predicate`${column} @@@ pdb.phrase_prefix(${renderStringArray(phrases)})`
    : predicate`${column} @@@ pdb.phrase_prefix(${renderStringArray(phrases)}, ${maxExpansions})`;
}

export type RegexPhraseOptions = {
  slop?: number;
  maxExpansions?: number;
};

export function regexPhrase(
  column: TextField,
  phrases: string[],
  options: RegexPhraseOptions = {},
): SQL<"pg/bool@1"> {
  const args = [
    renderStringArray(phrases),
    ...namedArgs({
      slop: options.slop,
      max_expansions: options.maxExpansions,
    }),
  ];
  return predicate`${column} @@@ pdb.regex_phrase(${join(args)})`;
}

/** Match any numeric term without coercing the values to text. */
export function termSet(
  column: Field,
  values: readonly number[] | readonly bigint[],
): SQL<"pg/bool@1"> {
  if (!values.length)
    throw new RangeError("termSet requires at least one value");
  if (
    !values.every(
      (value) => typeof value === "bigint" || Number.isFinite(value),
    )
  )
    throw new TypeError("Expected finite numeric terms");
  const type = values.every(
    (value) => typeof value === "bigint" || Number.isSafeInteger(value),
  )
    ? "bigint[]"
    : "double precision[]";
  return predicate`${column} @@@ pdb.term_set(ARRAY[${join(values)}]::${syntax(type)})`;
}

export function term(column: Field, value: SearchValue): SQL<"pg/bool@1"> {
  return predicate`${column} === ${renderSearchValue(value)}`;
}

export function regex(
  column: TextField,
  pattern: string,
  options: { boost?: number } = {},
): SQL<"pg/bool@1"> {
  const query = sql`pdb.regex(${pattern})`;
  return predicate`${column} @@@ ${options.boost === undefined ? query : boost(query, options.boost)}`;
}

export type RangeTermRelation = "Intersects" | "Contains" | "Within";
const rangeTypes: Record<string, string> = {
  int4range: "int4",
  int8range: "int8",
  numrange: "numeric",
  daterange: "date",
  tsrange: "timestamp",
  tstzrange: "timestamptz",
} as const;
export function rangeTerm(
  column: Field,
  value: number | bigint | Date | Field,
): SQL<"pg/bool@1">;
export function rangeTerm(
  column: Field,
  value: string | Field,
  relation: RangeTermRelation,
): SQL<"pg/bool@1">;
export function rangeTerm(
  column: Field,
  value: string | number | bigint | Date | Field,
  relation?: RangeTermRelation,
) {
  const type = columnType(column);
  if (!type || !Object.hasOwn(rangeTypes, type))
    throw new Error("Unsupported range type");
  const input =
    value instanceof Date
      ? value.toISOString()
      : typeof value === "object"
        ? sql`(${value})`
        : value;
  return relation === undefined
    ? predicate`${column} @@@ pdb.range_term(${input}::${syntax(rangeTypes[type])})`
    : predicate`${column} @@@ pdb.range_term(${input}::${syntax(type)}, ${relation})`;
}

export interface ProximityWithinOptions {
  readonly ordered?: boolean;
}

export class ProximityExpr extends SqlExpr<{
  codecId: "pg/text@1";
  nullable: false;
}> {
  constructor(expr: SQL) {
    super(expr.buildAst(), { codecId: "pg/text@1", nullable: false });
  }
  within(
    distance: number,
    other: ProximityValue,
    options: boolean | ProximityWithinOptions = false,
  ): ProximityExpr {
    if (!Number.isSafeInteger(distance) || distance < 0)
      throw new RangeError("Expected a non-negative proximity distance");
    const ordered = typeof options === "boolean" ? options : options.ordered;
    const op = syntax(ordered ? "##>" : "##");
    return new ProximityExpr(
      sql`((${this} ${op} ${distance}::int4) ${op} ${other})`,
    );
  }
}

export function proxStr(value: string | Field): ProximityExpr {
  return new ProximityExpr(sql`${value}`);
}

export function proxRegex(
  pattern: string,
  maxExpansions?: number,
): ProximityExpr {
  return new ProximityExpr(
    maxExpansions === undefined
      ? sql`pdb.prox_regex(${pattern})`
      : sql`pdb.prox_regex(${pattern}, ${maxExpansions}::int4)`,
  );
}

export function proxArray(...values: ProximityValue[]): ProximityExpr {
  return new ProximityExpr(sql`pdb.prox_array(${join(values)})`);
}

export function proxNot(
  include: ProximityValue,
  exclude: ProximityValue,
  preDistance: number | null = null,
  postDistance: number | null = null,
): ProximityExpr {
  return new ProximityExpr(
    sql`pdb.prox_not(${include}, ${exclude}, ${preDistance ?? syntax("NULL")}::int4, ${postDistance ?? syntax("NULL")}::int4)`,
  );
}

type ProximityValue = string | ProximityExpr;

export function proximity(
  column: Field,
  value: ProximityValue,
): SQL<"pg/bool@1"> {
  return predicate`${column} @@@ ${value}`;
}

export function all(column: Field): SQL<"pg/bool@1"> {
  return predicate`${column} @@@ pdb.all()`;
}

export type ParseOptions = {
  lenient?: boolean;
  conjunctionMode?: boolean;
};

export function parse(
  column: Field,
  query: string | Field,
  options: ParseOptions = {},
): SQL<"pg/bool@1"> {
  // `pdb.parse` takes only text, and `expand` already returns a query.
  if (typeof query !== "string") {
    if (Object.values(options).some((option) => option !== undefined))
      throw new Error("parse options do not apply to an expansion");
    return predicate`${column} @@@ ${query}`;
  }

  const args = [
    query,
    ...namedArgs({
      lenient: options.lenient,
      conjunction_mode: options.conjunctionMode,
    }),
  ];
  return predicate`${column} @@@ pdb.parse(${join(args)})`;
}

export type MoreLikeThisDocumentOptions = {
  minTermFrequency?: number;
  minDocFrequency?: number;
  maxDocFrequency?: number;
  maxQueryTerms?: number;
  minWordLength?: number;
  maxWordLength?: number;
  stopwords?: string[];
};

export type MoreLikeThisOptions = MoreLikeThisDocumentOptions & {
  fields?: string[];
};

export function moreLikeThisDocument(
  column: Field,
  document: Record<string, unknown>,
  options: MoreLikeThisDocumentOptions = {},
): SQL<"pg/bool@1"> {
  return moreLikeThis(
    column,
    sql`document => ${JSON.stringify(document)}`,
    options,
  );
}

const keyTypes: Record<string, string> = {
  "pg/int4@1": "int4",
  "pg/int8@1": "int8",
  "pg/int8number@1": "int8",
  "pg/varchar@1": "varchar",
  "sql/text@1": "text",
  "sql/char@1": "bpchar",
  "pg/char@1": "bpchar",
  "pg/text@1": "text",
  "sql/varchar@1": "varchar",
  "pg/uuid@1": "uuid",
  "pg/int2@1": "int2",
};

export function moreLikeThisId(
  column: Field,
  id: number | string | bigint,
  options: MoreLikeThisOptions = {},
): SQL<"pg/bool@1"> {
  const type = keyTypes[column.returnType.codecId];
  if (typeof type !== "string") throw new Error("Unsupported key type");
  return moreLikeThis(
    column,
    sql`key_value => ${id}::${syntax(type)}`,
    options,
  );
}

function moreLikeThis(
  column: Field,
  source: SQL,
  options: MoreLikeThisOptions,
) {
  const args = namedArgs({
    fields: options.fields && renderStringArray(options.fields),
    min_term_frequency: options.minTermFrequency,
    min_doc_frequency: options.minDocFrequency,
    max_doc_frequency: options.maxDocFrequency,
    max_query_terms: options.maxQueryTerms,
    min_word_length: options.minWordLength,
    max_word_length: options.maxWordLength,
    stopwords: options.stopwords && renderStringArray(options.stopwords),
  });
  return predicate`${column} @@@ pdb.more_like_this(${join([source, ...args])})`;
}

export class Agg extends SqlExpr<{
  codecId: "pg/jsonb@1";
  nullable: false;
}> {
  private readonly windowExpr: SQL<"pg/jsonb@1">;
  private readonly windowBaseExpr: SQL;

  constructor(
    expr: SQL,
    windowExpr: SQL<"pg/jsonb@1">,
    windowBaseExpr: SQL = expr,
  ) {
    super(expr.buildAst(), { codecId: "pg/jsonb@1", nullable: false });
    this.windowExpr = windowExpr;
    this.windowBaseExpr = windowBaseExpr;
  }

  private filtered = false;

  filter(where: Field): Agg {
    if (this.filtered)
      throw new Error("Combine predicates in a single aggregate filter");
    const expr = json`${this} FILTER (WHERE ${where})`;
    const result = new Agg(
      expr,
      json`${this.windowBaseExpr} FILTER (WHERE ${where}) OVER ()`,
      expr,
    );
    result.filtered = true;
    return result;
  }

  over(): SQL<"pg/jsonb@1"> {
    return this.windowExpr;
  }
}

export type AggregateVisibility = "transaction" | "raw" | "threshold";

// Window aggregates require literal arguments so ParadeDB can plan them.
function windowAggregate(
  payload: string,
  visibility?: boolean | AggregateVisibility,
) {
  const spec = syntax(quote(payload));
  if (visibility === undefined) return json`pdb.agg(${spec})`;
  const mode =
    typeof visibility === "boolean" ? String(visibility) : quote(visibility);
  return json`pdb.agg(${spec}, ${syntax(mode)})`;
}

export function combineAgg(
  spec: Record<string, unknown>,
  visibility?: boolean | AggregateVisibility,
): SQL<"pg/jsonb@1"> {
  return json`pdb.combine_agg(${windowAggregate(JSON.stringify(spec), visibility)}) OVER ()`;
}

export function agg(
  spec: Record<string, unknown>,
  visibility?: boolean | AggregateVisibility,
): Agg {
  const payload = JSON.stringify(spec);
  const expr =
    visibility === undefined
      ? json`pdb.agg(${payload})`
      : json`pdb.agg(${payload}, ${visibility})`;
  const window = windowAggregate(payload, visibility);
  return new Agg(expr, json`${window} OVER ()`, window);
}

function renderSearchValue(value: SearchValue): SQL {
  return Array.isArray(value) ? renderStringArray(value) : sql`${value}`;
}

function renderStringArray(values: string[]): SQL {
  return sql`ARRAY[${join(values)}]::text[]`;
}

function vector(
  field: Field,
  value: readonly number[] | Field,
  kind: "pdb.vector" | "vector" = field.returnType.codecId === "pg/vector@1" ||
  columnType(field)?.startsWith("vector(")
    ? "vector"
    : "pdb.vector",
) {
  if ("buildAst" in value) return value;
  if (!value.length || !value.every(Number.isFinite))
    throw new TypeError("Expected a non-empty vector of finite numbers");
  return sql`${JSON.stringify(value)}::${syntax(kind === "vector" ? "vector" : "pdb.vector")}`;
}

function distance<
  L extends VectorField,
  R extends readonly number[] | VectorField,
>(
  field: L,
  value: R,
  operator: "<=>" | "<->" | "<#>",
  kind?: "pdb.vector" | "vector",
) {
  const nullable =
    field.returnType.nullable ||
    ("buildAst" in value && value.returnType.nullable);
  type Nullable = true extends
    | L["returnType"]["nullable"]
    | (R extends VectorField ? R["returnType"]["nullable"] : false)
    ? true
    : false;
  return expression({
    codecId: "pg/float8@1",
    nullable: nullable as Nullable,
  })`${field} ${syntax(operator)} ${vector(field, value, kind)}`;
}

export function cosineDistance<
  L extends VectorField,
  R extends readonly number[] | VectorField,
>(field: L, value: R, kind?: "pdb.vector" | "vector") {
  return distance(field, value, "<=>", kind);
}

export function l2Distance<
  L extends VectorField,
  R extends readonly number[] | VectorField,
>(field: L, value: R, kind?: "pdb.vector" | "vector") {
  return distance(field, value, "<->", kind);
}

/**
 * Returns the negative inner product (`<#>`) for both `pdb.vector` and pgvector.
 * Sort ascending to rank the largest inner products first.
 */
export function innerProduct<
  L extends VectorField,
  R extends readonly number[] | VectorField,
>(field: L, value: R, kind?: "pdb.vector" | "vector") {
  return distance(field, value, "<#>", kind);
}

/** Sum the reciprocal ranks of full-joined result sets. A missing id contributes zero. */
export function rrf(
  branches: readonly {
    id: Field;
    orderBy: Field;
    direction?: "asc" | "desc";
    weight?: number;
  }[],
  k = 60,
) {
  if (!branches.length || !Number.isSafeInteger(k) || k < 0)
    throw new RangeError(
      "Expected ranked branches and a non-negative integer k",
    );
  const terms = branches.map(({ id, orderBy, direction, weight = 1 }) => {
    if (!Number.isFinite(weight))
      throw new RangeError("Expected a finite weight");
    const order = syntax(direction === "desc" ? "DESC" : "ASC");
    return sql`CASE WHEN ${id} IS NULL THEN 0 ELSE ${weight}::float8 / (${k} + rank() OVER (ORDER BY ${orderBy} ${order} NULLS LAST, ${id} NULLS LAST)) END`;
  });
  return expression({
    codecId: "pg/float8@1",
    nullable: false,
  })`${terms.reduce((a, b) => sql`${a} + ${b}`)}`;
}
