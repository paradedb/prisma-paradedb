import { agg } from "./search.ts";

/** Select an aggregate directly or call .over() to include it with each hit. */
export function count() {
  return agg({ filter: "*" });
}

export const valueCount = (field: string) => agg({ value_count: { field } });
export const cardinality = (field: string) => agg({ cardinality: { field } });
export const avg = (field: string) => agg({ avg: { field } });
export const sum = (field: string) => agg({ sum: { field } });
export const min = (field: string) => agg({ min: { field } });
export const max = (field: string) => agg({ max: { field } });
export const stats = (field: string) => agg({ stats: { field } });

export function percentiles(field: string, percents: readonly number[]) {
  if (!percents.length)
    throw new RangeError("Expected at least one percentile");
  return agg({ percentiles: { field, percents } });
}

export function terms(field: string, size?: number) {
  return agg({ terms: { field, size } });
}

export function histogram(field: string, interval: number) {
  return agg({ histogram: { field, interval } });
}

export function dateHistogram(field: string, fixedInterval: string) {
  return agg({ date_histogram: { field, fixed_interval: fixedInterval } });
}

export function range(
  field: string,
  ranges: readonly { from?: number; to?: number }[],
) {
  return agg({ range: { field, ranges } });
}

export function topHits(
  options: {
    size?: number;
    from?: number;
    sort?: readonly Record<string, "asc" | "desc">[];
    docvalueFields?: readonly string[];
  } = {},
) {
  const { docvalueFields, ...rest } = options;
  return agg({ top_hits: { ...rest, docvalue_fields: docvalueFields } });
}

/** Read a window aggregate once, even when the search returns multiple hits. */
export function extract<T>(rows: readonly { facets: T }[]): T | null;
export function extract<Row, Key extends keyof Row>(
  rows: readonly Row[],
  key: Key,
): Row[Key] | null;
export function extract(
  rows: readonly Record<string, unknown>[],
  key = "facets",
) {
  return rows[0]?.[key] ?? null;
}
