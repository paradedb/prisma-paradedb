import { SqlExpression } from "@prisma/orm-family-sql/contract/sql-expression";
import { ExpressionImpl } from "@prisma/orm-family-sql/relational-core/expression";
import {
  type Field,
  type SQL,
  raw,
  columnType,
  sql,
  predicate,
  json,
  scoreExpr,
  distance,
  syntax,
  identifier,
  tableName,
  quote,
  numeric,
  join,
} from "./sql.ts";
import { type Tokenizer, renderTokenizer } from "./tokenizer.ts";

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
  if (prefix !== undefined) args.push(prefix ? "t" : "f");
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

export function alias(column: Field, alias: string): SQL {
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

export function scoreExplanation(value: unknown): ScoreExplanation {
  if (
    !value ||
    typeof value !== "object" ||
    !("value" in value) ||
    typeof value.value !== "number"
  )
    throw new TypeError("Expected a score explanation");
  return { ...value, value: value.value };
}

/** Explain the BM25 score of the row. Pass the same column as to `score`. */
export function explainScore(column: Field) {
  return raw`pdb.explain_score(${column})`.returns("paradedb/score@1");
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

export function snippet(
  column: Field,
  options?: SnippetOptions,
): SQL<"pg/text@1"> {
  return sql`pdb.snippet(${column}${renderSnippetOptions(options)})`;
}

export function snippets(column: Field, options?: SnippetsOptions) {
  return raw`pdb.snippets(${column}${renderSnippetOptions(options)})`.returns({
    codecId: "pg/text@1",
    many: { elementNullable: false },
  });
}

function renderSnippetOptions(options: SnippetsOptions = {}): SQL {
  const args: SQL[] = [];

  if (options.startTag !== undefined)
    args.push(sql`start_tag => ${options.startTag}`);
  if (options.endTag !== undefined)
    args.push(sql`end_tag => ${options.endTag}`);
  if (options.maxNumChars !== undefined)
    args.push(sql`max_num_chars => ${options.maxNumChars}`);
  if (options.limit !== undefined) args.push(sql`"limit" => ${options.limit}`);
  if (options.offset !== undefined)
    args.push(sql`"offset" => ${options.offset}`);
  if (options.sortBy !== undefined)
    args.push(sql`sort_by => ${options.sortBy}`);

  return args.length ? sql`, ${join(args)}` : sql``;
}

export function snippetPositions(
  column: Field,
  options: { limit?: number; offset?: number } = {},
) {
  return raw`to_jsonb(pdb.snippet_positions(${column}${renderSnippetOptions(options)}))`.returns(
    "paradedb/positions@1",
  );
}

/** Decode the JSON result of snippetPositions into byte offset pairs. */
export function snippetOffsets(value: unknown): [number, number][] {
  if (
    !Array.isArray(value) ||
    !value.every(
      (pair) =>
        Array.isArray(pair) &&
        pair.length === 2 &&
        pair.every(Number.isSafeInteger),
    )
  )
    throw new TypeError("Expected snippet offset pairs");
  return value;
}

export function match(column: Field, value: string | Field) {
  return predicate`${column} @@@ ${value}`;
}

export function matchAll(column: Field, value: SearchValue): SQL<"pg/bool@1"> {
  return predicate`${column} &&& ${renderSearchValue(value)}`;
}

export function matchAny(column: Field, value: SearchValue): SQL<"pg/bool@1"> {
  return predicate`${column} ||| ${renderSearchValue(value)}`;
}

// Inline the set predicate so PostgreSQL can select a partial synonym index.
export type ExpandOptions =
  Record<string, string | number | boolean | readonly string[]> | SqlExpression;
export function expand(
  text: string | Field,
  table: string,
  rule: string,
  where: ExpandOptions = {},
) {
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
  return sql`(SELECT pdb.expand(${text}, ${syntax(identifier(rule))}) FROM ${syntax(tableName(table) + clause)})`;
}

export function phrase(column: Field, value: SearchValue): SQL<"pg/bool@1"> {
  return predicate`${column} ### ${renderSearchValue(value)}`;
}

export function phrasePrefix(
  column: Field,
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
  column: Field,
  phrases: string[],
  options: RegexPhraseOptions = {},
): SQL<"pg/bool@1"> {
  const args = [renderStringArray(phrases)];

  if (options.slop !== undefined) args.push(sql`slop => ${options.slop}`);
  if (options.maxExpansions !== undefined)
    args.push(sql`max_expansions => ${options.maxExpansions}`);

  return predicate`${column} @@@ pdb.regex_phrase(${join(args)})`;
}

export function term(column: Field, value: SearchValue): SQL<"pg/bool@1"> {
  return predicate`${column} === ${renderSearchValue(value)}`;
}

export function regex(column: Field, pattern: string): SQL<"pg/bool@1"> {
  return predicate`${column} @@@ pdb.regex(${pattern})`;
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

export class ProximityExpr extends ExpressionImpl<{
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
  query: string,
  options?: ParseOptions,
): SQL<"pg/bool@1">;
export function parse(column: Field, query: Field): SQL<"pg/bool@1">;
export function parse(
  column: Field,
  query: string | Field,
  options?: ParseOptions,
): SQL<"pg/bool@1">;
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

  const args = [sql`${query}`];

  if (options.lenient !== undefined)
    args.push(sql`lenient => ${options.lenient}`);
  if (options.conjunctionMode !== undefined)
    args.push(sql`conjunction_mode => ${options.conjunctionMode}`);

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
  const args = collectMoreLikeThisOptions(options);
  return args.length
    ? predicate`${column} @@@ pdb.more_like_this(document => ${JSON.stringify(document)}, ${join(args)})`
    : predicate`${column} @@@ pdb.more_like_this(document => ${JSON.stringify(document)})`;
}

export function moreLikeThisId(
  column: Field,
  id: number | string | bigint,
  options: MoreLikeThisOptions = {},
): SQL<"pg/bool@1"> {
  const types: Record<string, string> = {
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
  const type = types[column.returnType.codecId];
  if (typeof type !== "string") throw new Error("Unsupported key type");
  const sqlType = syntax(type);
  const args = collectMoreLikeThisOptions(options);
  return args.length
    ? predicate`${column} @@@ pdb.more_like_this(key_value => ${id}::${sqlType}, ${join(args)})`
    : predicate`${column} @@@ pdb.more_like_this(key_value => ${id}::${sqlType})`;
}

function collectMoreLikeThisOptions(options: MoreLikeThisOptions): SQL[] {
  const args: SQL[] = [];
  if (options?.fields !== undefined)
    args.push(sql`fields => ${renderStringArray(options.fields)}`);
  if (options?.minTermFrequency !== undefined)
    args.push(sql`min_term_frequency => ${options.minTermFrequency}`);
  if (options?.minDocFrequency !== undefined)
    args.push(sql`min_doc_frequency => ${options.minDocFrequency}`);
  if (options?.maxDocFrequency !== undefined)
    args.push(sql`max_doc_frequency => ${options.maxDocFrequency}`);
  if (options?.maxQueryTerms !== undefined)
    args.push(sql`max_query_terms => ${options.maxQueryTerms}`);
  if (options?.minWordLength !== undefined)
    args.push(sql`min_word_length => ${options.minWordLength}`);
  if (options?.maxWordLength !== undefined)
    args.push(sql`max_word_length => ${options.maxWordLength}`);
  if (options?.stopwords !== undefined)
    args.push(sql`stopwords => ${renderStringArray(options.stopwords)}`);
  return args;
}

export class Agg extends ExpressionImpl<{
  codecId: "pg/jsonb@1";
  nullable: false;
}> {
  private windowExpr: SQL<"pg/jsonb@1">;
  private windowBaseExpr: SQL;

  constructor(
    expr: SQL,
    windowExpr: SQL<"pg/jsonb@1">,
    windowBaseExpr: SQL = expr,
  ) {
    super(expr.buildAst(), { codecId: "pg/jsonb@1", nullable: false });
    this.windowExpr = windowExpr;
    this.windowBaseExpr = windowBaseExpr;
  }

  filter(where: Field): Agg {
    const expr = json`${this} FILTER (WHERE ${where})`;
    return new Agg(
      expr,
      json`${this.windowBaseExpr} FILTER (WHERE ${where}) OVER ()`,
      expr,
    );
  }

  over(): SQL<"pg/jsonb@1"> {
    return this.windowExpr;
  }
}

export type AggregateVisibility = "transaction" | "raw" | "threshold";

/** Combine a facet across GROUP BY groups.
 * Emits pdb.combine_agg(pdb.agg(...)) OVER ().
 */
export function combineAgg(
  spec: Record<string, unknown>,
  visibility?: boolean | AggregateVisibility,
): SQL<"pg/jsonb@1"> {
  return json`pdb.combine_agg(${aggregateExpression(spec, visibility, true)}) OVER ()`;
}

export function agg(
  agg: Record<string, unknown>,
  visibility?: boolean | AggregateVisibility,
): Agg {
  const expr = aggregateExpression(agg, visibility, false);
  const windowBaseExpr = aggregateExpression(agg, visibility, true);
  return new Agg(expr, json`${windowBaseExpr} OVER ()`, windowBaseExpr);
}

function aggregateExpression(
  spec: Record<string, unknown>,
  visibility: boolean | AggregateVisibility | undefined,
  inline: boolean,
): SQL {
  if (!inline) {
    const payload = JSON.stringify(spec);
    return visibility === undefined
      ? json`pdb.agg(${payload})`
      : json`pdb.agg(${payload}, ${visibility})`;
  }
  const payload = JSON.stringify(spec);
  return visibility === undefined
    ? json`pdb.agg(${syntax(quote(payload))})`
    : json`pdb.agg(${syntax(quote(payload))}, ${syntax(typeof visibility === "string" ? quote(visibility) : visibility === true ? "true" : "false")})`;
}

function renderSearchValue(value: SearchValue): SQL {
  return Array.isArray(value) ? renderStringArray(value) : sql`${value}`;
}

function renderStringArray(values: string[]): SQL {
  return sql`ARRAY[${join(values)}]::text[]`;
}

/** Prisma raw columns are read as text. Validate before exposing the vector. */
export function vectorValues(value: unknown): number[] {
  const values = typeof value === "string" ? JSON.parse(value) : value;
  if (
    !Array.isArray(values) ||
    !values.length ||
    !values.every(Number.isFinite)
  )
    throw new TypeError("Expected a non-empty vector of finite numbers");
  return values;
}

function vector(
  field: Field,
  value: readonly number[] | Field,
  kind: "pdb.vector" | "vector" = columnType(field)?.startsWith("vector(")
    ? "vector"
    : "pdb.vector",
) {
  if ("buildAst" in value) return value;
  return sql`${JSON.stringify(vectorValues(value))}::${syntax(kind === "vector" ? "vector" : "pdb.vector")}`;
}

export function cosineDistance(
  field: Field,
  value: readonly number[] | Field,
  kind?: "pdb.vector" | "vector",
) {
  return distance`${field} <=> ${vector(field, value, kind)}`;
}

export function l2Distance(
  field: Field,
  value: readonly number[] | Field,
  kind?: "pdb.vector" | "vector",
) {
  return distance`${field} <-> ${vector(field, value, kind)}`;
}

export function innerProduct(
  field: Field,
  value: readonly number[] | Field,
  kind?: "pdb.vector" | "vector",
) {
  return distance`${field} <#> ${vector(field, value, kind)}`;
}
