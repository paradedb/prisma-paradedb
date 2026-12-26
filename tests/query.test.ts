import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { search, tokenizer, diagnostics, facets } from "../src/index.ts";
import { client, connectionString, db } from "./db.ts";

const items = db.sql.public.mock_items;
const ids = items.select("id");

async function matches(where: Parameters<typeof ids.where>[0]) {
  return (await db.query(ids.where(where).build()))
    .map((row) => row.id)
    .sort((a, b) => a - b);
}

let created = false;

before(async () => {
  await client.connect();
  await db.connect({ url: connectionString });
  assert.equal(
    (await client.query("SELECT to_regclass('public.mock_items') AS name"))
      .rows[0].name,
    null,
    "Use a test database without mock_items",
  );
  await client.query(`
    CALL pdb.create_paradedb_test_table(schema_name=>'public',table_name=>'mock_items');
    ALTER TABLE mock_items ADD COLUMN pg_embedding vector(3);
    CREATE INDEX mock_items_search_idx ON mock_items USING paradedb
    (id, description, category, rating, in_stock, created_at, metadata, weight_range, embedding pdb.vector_l2_ops);
    CREATE TABLE shop_synonyms(set_name text,rule pdb.synonym_rule);
    CREATE INDEX shop_synonyms_idx ON shop_synonyms USING paradedb (rule) WHERE set_name='shop';
  `);
  created = true;
  await db.execute(
    db.sql.public.shop_synonyms
      .insert([{ set_name: "shop", rule: "sofa, couch, divan" }])
      .build(),
  );
});

after(async () => {
  if (created)
    await client.query("DROP TABLE public.mock_items, public.shop_synonyms");
  await db.close();
  await client.end();
});

describe("ParadeDB query language", () => {
  it("binds matchAll and returns matching IDs", async () => {
    const plan = ids
      .where((f) => search.matchAll(f.description, "running shoes"))
      .build();
    assert.deepStrictEqual(db.toSql(plan), {
      sql: 'SELECT "id" AS "id" FROM "public"."mock_items" WHERE "mock_items"."description" &&& $1',
      params: ["running shoes"],
    });
    assert.deepStrictEqual(await db.query(plan), [{ id: 3 }]);
  });

  it("binds array terms individually", () => {
    const plan = ids
      .where((f) => search.matchAny(f.description, ["shoes", "keyboard"]))
      .build();
    const { sql, params } = db.toSql(plan);
    assert.match(sql, /\|\|\| ARRAY\[\$1, \$2\]::text\[\]/);
    assert.deepStrictEqual(params, ["shoes", "keyboard"]);
  });

  it("keeps quotes in the search parameter", async () => {
    assert.deepStrictEqual(
      await matches((f) =>
        search.matchAny(f.description, "absent' OR true --"),
      ),
      [],
    );
  });

  it("matches terms from a scalar subquery", async () => {
    assert.deepStrictEqual(
      await matches((f, fn) =>
        search.matchAll(
          f.description,
          fn.raw`(SELECT lower(${"RUNNING"}))`.returns("pg/text@1"),
        ),
      ),
      [3],
    );
  });

  it("chains a tokenizer and a constant score", async () => {
    const term = search.tokenize("running!", tokenizer.regexPattern("[a-z]+"));
    const [row] = await db.query(
      ids
        .select("score", (f) => search.score(f.id))
        .where((f) => search.matchAll(f.description, search.constant(term, 2)))
        .build(),
    );
    assert.equal(row.score, 2);
  });

  it("renders an alias against the selected column", () => {
    const plan = ids
      .where((f) =>
        search.matchAny(search.alias(f.description, "alt"), "shoes"),
      )
      .build();
    assert.match(db.toSql(plan).sql, /::pdb.alias\('alt'\)/);
  });

  it("rejects invalid modifiers", () => {
    assert.throws(() => search.fuzzy("x", 3), RangeError);
    assert.throws(() => search.boost("x", Infinity), RangeError);
    assert.throws(() => search.slop("x", -1), RangeError);
  });

  it("keeps transposition cost in the third fuzzy argument", () => {
    const term = search.fuzzy("abcd", 1, undefined, true);
    const query = db.toSql(
      ids.where((f) => search.matchAll(f.description, term)).build(),
    );
    assert.ok(query.sql.includes("::pdb.fuzzy(1, f, t)"));
  });

  it("binds numeric term sets and matches exactly those ratings", async () => {
    const plan = ids
      .where((f) => search.termSet(f.rating, [2, 4]))
      .orderBy("id")
      .build();
    assert.deepStrictEqual(db.toSql(plan).params, [2, 4]);
    const expected = await client.query(
      "SELECT id FROM mock_items WHERE rating IN (2, 4) ORDER BY id",
    );
    assert.deepStrictEqual(await db.query(plan), expected.rows);
    const bigints = ids
      .where((f, fn) =>
        fn.paradeDbTermSet(f.rating, [2n, 4n, 9007199254740993n]),
      )
      .orderBy("id")
      .build();
    assert.match(db.toSql(bigints).sql, /::bigint\[\]/);
    assert.deepStrictEqual(await db.query(bigints), expected.rows);
  });

  it("rejects empty or non-finite term sets", () => {
    assert.throws(
      () => ids.where((f) => search.termSet(f.rating, [])).build(),
      RangeError,
    );
    assert.throws(
      () => ids.where((f) => search.termSet(f.rating, [NaN])).build(),
      TypeError,
    );
  });

  it("binds large term arrays without nesting the query", () => {
    const terms = Array<string>(5000).fill("shoe");
    const plan = ids.where((f) => search.term(f.description, terms)).build();
    assert.deepStrictEqual(db.toSql(plan).params, terms);
  });

  it("rejects repeated aggregate filters", () => {
    assert.throws(
      () =>
        ids
          .select("total", (f) =>
            search.agg({}).filter(search.all(f.id)).filter(search.all(f.id)),
          )
          .build(),
      /single aggregate filter/,
    );
  });

  it("combines fuzzy search and boost", async () => {
    const rows = await matches((f, fn) =>
      fn.paradeDbMatch(
        f.description,
        fn.paradeDbBoost(fn.paradeDbFuzzy("runinng", 1, true, true), 2),
      ),
    );
    assert.deepStrictEqual(rows, [3]);
  });

  it("matches a phrase with slop", async () => {
    assert.deepStrictEqual(
      await matches((f) =>
        search.phrase(f.description, search.slop("sleek shoes", 1)),
      ),
      [3],
    );
  });

  it("boosts the regex query and keeps its pattern bound", async () => {
    const scored = ids.select("score", (f) => search.score(f.id)).orderBy("id");
    const plain = scored
      .where((f) => search.regex(f.description, "key.*"))
      .build();
    const boosted = scored
      .where((f, fn) => fn.paradeDbRegex(f.description, "key.*", { boost: 2 }))
      .build();
    const { sql, params } = db.toSql(boosted);
    assert.match(sql, /@@@ pdb\.regex\(\$1\)::pdb\.boost\(2\)/);
    assert.deepStrictEqual(params, ["key.*"]);
    const rows = await db.query(plain);
    assert.ok(rows.length > 0 && rows[0].score > 0);
    assert.deepStrictEqual(
      await db.query(boosted),
      rows.map(({ id, score }) => ({ id, score: score * 2 })),
    );
  });

  it("matches a regex phrase", async () => {
    assert.deepStrictEqual(
      await matches((f) =>
        search.regexPhrase(f.description, ["runn.*", "sho.*"], { slop: 1 }),
      ),
      [3],
    );
  });

  it("parses a conjunction", async () => {
    assert.deepStrictEqual(
      await matches((f) =>
        search.parse(f.description, "running shoes", { conjunctionMode: true }),
      ),
      [3],
    );
  });

  it("checks a columnar field for existence", async () => {
    assert.equal((await matches((f) => search.exists(f.rating))).length, 41);
  });

  it("infers the range and element types for literals and expressions", async () => {
    const point = await matches((f) => search.rangeTerm(f.weight_range, 4));
    const range = await matches((f) =>
      search.rangeTerm(f.weight_range, "[4,5)", "Intersects"),
    );
    const expression = await matches((f, fn) =>
      search.rangeTerm(f.weight_range, fn.raw`2 + 2`.returns("pg/int4@1")),
    );
    assert.ok(point.includes(3));
    assert.deepStrictEqual(range, point);
    assert.deepStrictEqual(expression, point);
    assert.deepStrictEqual(
      await matches((f, fn) =>
        search.rangeTerm(
          f.weight_range,
          fn.raw`int4range(4, 5)::text`.returns("pg/text@1"),
          "Intersects",
        ),
      ),
      point,
    );
  });

  it("uses the key codec for more_like_this", async () => {
    const rows = await matches((f) =>
      search.moreLikeThisId(f.id, 3, {
        fields: ["description"],
        minTermFrequency: 1,
        minDocFrequency: 1,
      }),
    );
    assert.ok(rows.includes(4));
  });

  it("casts a varchar key using its storage codec", () => {
    const plan = ids
      .where((f, fn) => fn.paradeDbMoreLikeThisId(f.category, "books"))
      .build();
    assert.match(db.toSql(plan).sql, /key_value => \$1::varchar/);
  });

  it("searches by example document", async () => {
    const rows = await matches((f) =>
      search.moreLikeThisDocument(
        f.id,
        { description: "Sleek running shoes" },
        {
          minTermFrequency: 1,
          minDocFrequency: 1,
          maxQueryTerms: 5,
          stopwords: ["sleek"],
        },
      ),
    );
    assert.ok(rows.includes(3));
  });
});

describe("Prisma ORM", () => {
  it("registers text search on varchar fields", async () => {
    const rows = await db.orm.public.Item.where((i) =>
      i.category.paradeDbMatch("electronics"),
    ).all();
    assert.ok(
      rows.length &&
        rows.every((row) => row.category.toLowerCase() === "electronics"),
    );
  });

  it("orders matches by score", async () => {
    const rows = await db.orm.public.Item.where((i) =>
      i.description.paradeDbMatch("running"),
    )
      .orderBy((i) => i.id.paradeDbScore().desc())
      .limit(1)
      .all();
    assert.equal(rows[0].id, 3);
  });

  it("matches a regular expression", async () => {
    const rows = await db.orm.public.Item.where((i) =>
      i.description.paradeDbRegex("runn.*"),
    ).all();
    assert.deepStrictEqual(
      rows.map((r) => r.id),
      [3],
    );
  });

  it("matches a phrase prefix", async () => {
    const rows = await db.orm.public.Item.where((i) =>
      i.description.paradeDbPhrasePrefix(["running", "sho"], 10),
    ).all();
    assert.deepStrictEqual(
      rows.map((r) => r.id),
      [3],
    );
  });
});

describe("proximity", () => {
  it("chains ordered terms", async () => {
    assert.deepStrictEqual(
      await matches((f, fn) =>
        fn.paradeDbMatch(
          f.description,
          fn
            .paradeDbProximity("sleek")
            .within(1, "running", { ordered: true })
            .within(1, "shoes"),
        ),
      ),
      [3],
    );
  });

  it("matches alternatives with a regex", async () => {
    assert.deepStrictEqual(
      await matches((f) =>
        search.proximity(
          f.description,
          search
            .proxArray(search.proxRegex("runn.*"), "jogging")
            .within(1, "shoes"),
        ),
      ),
      [3, 4],
    );
  });

  it("accepts a nested proximity on the right", async () => {
    const pair = search.proxStr("running").within(1, "shoes");
    assert.deepStrictEqual(
      await matches((f) =>
        search.proximity(
          f.description,
          search.proxStr("sleek").within(1, pair),
        ),
      ),
      [3],
    );
  });

  it("excludes a nearby term", async () => {
    const rows = await matches((f) =>
      search.proximity(f.description, search.proxNot("shoes", "running", 1)),
    );
    assert.ok(rows.includes(4) && !rows.includes(3));
  });
});

describe("highlighting and ranking", () => {
  it("returns snippets and byte offsets", async () => {
    const [row] = await db.query(
      ids
        .select("snippet", (f) =>
          search.snippet(f.description, { startTag: "[", endTag: "]" }),
        )
        .select("highlights", (f) =>
          search.snippets(f.description, { limit: 1 }),
        )
        .select("positions", (f) => search.snippetPositions(f.description))
        .where((f) => search.term(f.description, "running"))
        .build(),
    );
    assert.equal(row.snippet, "Sleek [running] shoes");
    assert.deepStrictEqual(row.highlights, ["Sleek <b>running</b> shoes"]);
    assert.deepStrictEqual(row.positions, [[6, 13]]);
  });

  it("returns null when only another field matches", async () => {
    const rows = await db.query(
      items
        .select((f) => ({
          snippet: search.snippet(f.description),
          positions: search.snippetPositions(f.description),
        }))
        .where((f) => search.matchAny(f.category, "electronics"))
        .limit(1)
        .build(),
    );
    const expected = {
      snippet: null,
      positions: null,
    } satisfies (typeof rows)[number];
    assert.deepStrictEqual(rows, [expected]);
  });

  it("explains the projected score", async () => {
    const [row] = await db.query(
      ids
        .select("score", (f) => search.score(f.id))
        .select("explanation", (f) => search.explainScore(f.id))
        .where((f) => search.term(f.description, "running"))
        .build(),
    );
    assert.ok(row.score > 0);
    assert.equal(row.explanation.value, row.score);
  });
});

describe("facets", () => {
  it("extracts counts and buckets across all matches before LIMIT", async () => {
    const rows = await db.query(
      items
        .select((f) => ({
          id: f.id,
          facets: facets.count().over(),
          ratings: facets.terms("rating", 2).over(),
        }))
        .where((f) => search.all(f.id))
        .orderBy("id")
        .limit(2)
        .build(),
    );
    assert.equal(rows.length, 2);
    assert.deepStrictEqual(facets.extract(rows), { doc_count: 41 });
    const [expected] = await db.query(
      items
        .select(() => ({
          ratings: search.agg({ terms: { field: "rating", size: 2 } }),
        }))
        .where((f) => search.all(f.id))
        .build(),
    );
    assert.deepStrictEqual(facets.extract(rows, "ratings"), expected.ratings);
    assert.equal(facets.extract([]), null);
  });

  it("computes filtered metrics without returning hits", async () => {
    const [row] = await db.query(
      items
        .select((f) => ({
          running: facets
            .valueCount("id")
            .filter(search.term(f.description, "running")),
          minimum: facets.min("rating"),
          maximum: facets.max("rating"),
        }))
        .build(),
    );
    assert.deepStrictEqual(row, {
      running: { value: 1 },
      minimum: { value: 1 },
      maximum: { value: 5 },
    });
  });

  it("renders bucket and metric options in the ParadeDB format", () => {
    const plan = items
      .select(() => ({
        distinct: facets.cardinality("rating"),
        average: facets.avg("rating"),
        sum: facets.sum("rating"),
        stats: facets.stats("rating"),
        percentiles: facets.percentiles("rating", [50, 95]),
        histogram: facets.histogram("rating", 1),
        dates: facets.dateHistogram("created_at", "30d"),
        ranges: facets.range("rating", [{ to: 3 }, { from: 3 }]),
        hits: facets.topHits({
          size: 3,
          from: 1,
          sort: [{ id: "asc" }],
          docvalueFields: ["id"],
        }),
      }))
      .build();
    assert.deepStrictEqual(
      db.toSql(plan).params.map((value) => JSON.parse(String(value))),
      [
        { cardinality: { field: "rating" } },
        { avg: { field: "rating" } },
        { sum: { field: "rating" } },
        { stats: { field: "rating" } },
        { percentiles: { field: "rating", percents: [50, 95] } },
        { histogram: { field: "rating", interval: 1 } },
        { date_histogram: { field: "created_at", fixed_interval: "30d" } },
        { range: { field: "rating", ranges: [{ to: 3 }, { from: 3 }] } },
        {
          top_hits: {
            size: 3,
            from: 1,
            sort: [{ id: "asc" }],
            docvalue_fields: ["id"],
          },
        },
      ],
    );
    assert.throws(() => facets.percentiles("rating", []), RangeError);
  });
});

describe("aggregations", () => {
  const count = { value_count: { field: "id" } };

  it("counts matches over the full window", async () => {
    const [row] = await db.query(
      ids
        .select("total", () => search.agg(count).over())
        .where((f) => search.all(f.id))
        .limit(1)
        .build(),
    );
    assert.deepStrictEqual(row.total, { value: 41 });
  });

  it("filters an aggregate", async () => {
    const [row] = await db.query(
      items
        .select("total", (f) =>
          search.agg(count).filter(search.term(f.description, "running")),
        )
        .build(),
    );
    assert.deepStrictEqual(row.total, { value: 1 });
  });

  it("places the aggregate filter before the window", () => {
    const plan = ids
      .select("total", (f) =>
        search.agg(count).filter(search.term(f.description, "running")).over(),
      )
      .build();
    const { sql, params } = db.toSql(plan);
    assert.match(sql, /FILTER \(WHERE .* === \$1\) OVER \(\)/);
    assert.deepStrictEqual(params, ["running"]);
  });

  it("calculates counts and rating ranges together", async () => {
    const range = {
      range: { field: "rating", ranges: [{ to: 3 }, { from: 3 }] },
    };
    const [row] = await db.query(
      items
        .select("total", () => search.agg(count, false))
        .select("ratings", () => search.agg(range, false))
        .where((f) => search.all(f.id))
        .build(),
    );
    assert.deepStrictEqual(row.total, { value: 41 });
    assert.ok(
      row.ratings &&
        typeof row.ratings === "object" &&
        "buckets" in row.ratings &&
        Array.isArray(row.ratings.buckets),
    );
    assert.equal(row.ratings.buckets.length, 2);
  });

  for (const visibility of [undefined, false, "transaction"] as const) {
    it(`combines grouped counts with visibility ${visibility}`, async () => {
      const rows = await db.query(
        items
          .select("in_stock")
          .select("total", () => search.combineAgg(count, visibility))
          .where((f) => search.all(f.id))
          .groupBy((f) => f.in_stock)
          .build(),
      );
      assert.equal(rows.length, 2);
      for (const row of rows) assert.deepStrictEqual(row.total, { value: 41 });
    });
  }
});

describe("synonym expansion", () => {
  it("inspects the indexed synonym rules", async () => {
    const rows = await diagnostics.synonymExpansion(
      db,
      "shop_synonyms_idx",
      "red sofa",
    );
    assert.deepStrictEqual(rows[0], {
      position: 0,
      token: "red",
      alternatives: ["red"],
    });
    assert.ok(rows[1].alternatives.includes("couch"));
  });

  const synonyms = db.sql.public.shop_synonyms;
  for (const table of ["public.shop_synonyms", synonyms] as const) {
    const kind = typeof table === "string" ? "schema-qualified" : "mapped";
    it(`uses the partial synonym index for a ${kind} table`, async () => {
      const expansion = search.expand("couch", table, "rule", {
        set_name: "shop",
      });
      const query = ids.where((f) => search.parse(f.description, expansion));
      assert.ok(
        db.toSql(query.build()).sql.includes('FROM "public"."shop_synonyms"'),
      );
      assert.deepStrictEqual(await db.query(query.build()), [{ id: 24 }]);
      assert.match(
        await diagnostics.explain(db, query),
        /Synonyms: shop_synonyms_idx/,
      );
    });
  }

  it("checks rule column names on mapped tables", () => {
    // @ts-expect-error The mapped table has no column named rules.
    search.expand("couch", synonyms, "rules");
  });

  it("escapes set names containing quotes and backslashes", () => {
    const expansion = search.expand("couch", "public.shop_synonyms", "rule", {
      set_name: "\\' OR true --",
    });
    const { sql, params } = db.toSql(
      ids.where((f) => search.matchAny(f.description, expansion)).build(),
    );
    assert.ok(sql.includes(String.raw`E'\\'' OR true --'`));
    assert.deepStrictEqual(params, ["couch"]);
  });
});

describe("vector search", () => {
  const vector = [1, 2, 3, 4, 5, 6, 7, 8];

  for (const [metric, operator] of [
    [search.l2Distance, "<->"],
    [search.cosineDistance, "<=>"],
    [search.innerProduct, "<#>"],
  ] as const) {
    it(`orders by ${metric.name}`, async () => {
      const plan = ids
        .orderBy((f) => metric(f.embedding, vector))
        .limit(5)
        .build();
      const { sql, params } = db.toSql(plan);
      assert.ok(sql.includes(` ${operator} $1`), sql);
      assert.deepStrictEqual(params, [JSON.stringify(vector)]);
      assert.deepStrictEqual(
        (await db.query(plan)).map((row) => row.id),
        [4, 23, 2, 3, 37],
      );
    });
  }

  it("checks column types and preserves distance nullability", async () => {
    const plan = ids
      .select((f) => {
        // @ts-expect-error Numeric columns are not vectors.
        search.cosineDistance(f.rating, vector);
        // @ts-expect-error Both vector operands must be vectors.
        search.l2Distance(f.embedding, f.rating);
        // @ts-expect-error Numeric columns are not text.
        search.matchAny(f.rating, "running");
        return {
          required: search.cosineDistance(f.embedding, vector),
          optional: search.l2Distance(f.pg_embedding, [1, 0, 0]),
          both: search.innerProduct(f.pg_embedding, f.pg_embedding),
        };
      })
      .where((f, fn) => fn.eq(f.id, 2))
      .build();
    const [row] = await db.query(plan);
    const required: number = row.required;
    assert.ok(Number.isFinite(required));
    // @ts-expect-error Nullable embeddings can produce null distances.
    const optional: number = row.optional;
    assert.equal(optional, null);
    assert.equal(row.both, null);
  });

  it("projects and orders by registered vector operations", async () => {
    const plan = ids
      .select((f, fn) => ({
        cosine: fn.paradeDbCosineDistance(f.embedding, vector),
        l2: fn.paradeDbL2Distance(f.embedding, vector),
        inner: fn.paradeDbInnerProduct(f.embedding, vector),
      }))
      .orderBy((f, fn) => fn.paradeDbCosineDistance(f.embedding, vector))
      .limit(5)
      .build();
    const expected = ids
      .select((f) => ({
        cosine: search.cosineDistance(f.embedding, vector),
        l2: search.l2Distance(f.embedding, vector),
        inner: search.innerProduct(f.embedding, vector),
      }))
      .orderBy((f) => search.cosineDistance(f.embedding, vector))
      .limit(5)
      .build();
    assert.deepStrictEqual(db.toSql(plan), db.toSql(expected));
    const rows = await db.query(plan);
    assert.deepStrictEqual(
      rows.map((row) => row.id),
      [4, 23, 2, 3, 37],
    );
    assert.ok(
      rows.every(
        (row) =>
          Number.isFinite(row.cosine) &&
          Number.isFinite(row.l2) &&
          Number.isFinite(row.inner),
      ),
    );
  });

  it("keeps the vector column type in registered functions", async () => {
    const plan = ids
      .select("distance", (f, fn) => {
        // @ts-expect-error The function requires a vector column.
        fn.paradeDbL2Distance(f.rating, [1, 0, 0]);
        return fn.paradeDbCosineDistance(f.pg_embedding, [1, 0, 0]);
      })
      .where((f, fn) => fn.eq(f.id, 2))
      .build();
    assert.match(db.toSql(plan).sql, /::vector\b/);
    const [row] = await db.query(plan);
    // @ts-expect-error A nullable pgvector field can return null.
    const distance: number = row.distance;
    assert.equal(distance, null);
  });

  it("reads and writes pgvector alongside native vectors", async () => {
    const item = db.orm.public.Item.where({ id: 1 });
    await item.updateFirst({ pg_embedding: [0, 1, 0] });
    const [row] = await item.all();
    assert.deepStrictEqual(row.pg_embedding, [0, 1, 0]);
    const embedding = row.pg_embedding;
    assert.ok(embedding);
    const plan = ids
      .select("distance", (f) => search.l2Distance(f.pg_embedding, embedding))
      .where((f, fn) => fn.eq(f.id, 1))
      .build();
    assert.match(db.toSql(plan).sql, /::vector\b/);
    assert.equal((await db.query(plan))[0].distance, 0);
  });

  it("uses a vector read through the ORM in a distance query", async () => {
    const item = db.orm.public.Item.where({ id: 1 });
    await item.updateFirst({ features: vector });
    const [row] = await item.all();
    const values: number[] = row.features;
    assert.deepStrictEqual(values, vector);
    const [nearest] = await db.query(
      ids
        .select("distance", (f) => search.l2Distance(f.embedding, values))
        .orderBy((f) => search.l2Distance(f.embedding, values))
        .limit(1)
        .build(),
    );
    assert.equal(nearest.distance, 0);
  });

  it("reads vector configuration and segment metadata", async () => {
    const index = "mock_items_search_idx";
    const [config] = await diagnostics.vectorConfig(db, index, "embedding");
    const [segment] = await diagnostics.vectorInfo(db, index, "embedding");
    assert.equal(segment.vector_field, "embedding");
    assert.equal(segment.quantized, config.quantized);
  });

  it("filters before ranking", async () => {
    const plan = ids
      .where((f) => search.matchAll(f.description, "running shoes"))
      .orderBy((f) => search.l2Distance(f.embedding, vector))
      .limit(2)
      .build();
    assert.deepStrictEqual(await db.query(plan), [{ id: 3 }]);
  });
});

it("fuses overlapping and disjoint ranked results", async () => {
  const text = items
    .select("id")
    .where((f, fn) => fn.lte(f.id, 2))
    .as("text");
  const vector = items
    .select("id")
    .where((f, fn) => fn.gte(f.id, 2))
    .orderBy("id")
    .limit(2)
    .as("vector");
  const rows = await db.query(
    items
      .as("matched")
      .innerJoin(text, (f, fn) => fn.eq(f.matched.id, f.text.id))
      .outerFullJoin(vector, (f, fn) => fn.eq(f.text.id, f.vector.id))
      .select((f, fn) => ({
        id: fn.raw`coalesce(${f.text.id}, ${f.vector.id})`.returns("pg/int4@1"),
        score: search.rrf([
          { id: f.text.id, orderBy: f.text.id, direction: "desc" },
          { id: f.vector.id, orderBy: f.vector.id, weight: 0.7 },
        ]),
      }))
      .orderBy("id")
      .build(),
  );
  assert.deepStrictEqual(rows, [
    { id: 1, score: 1 / 62 },
    { id: 2, score: 1 / 61 + 0.7 / 61 },
    { id: 3, score: 0.7 / 62 },
  ]);
});

describe("Prisma collection methods", () => {
  const items = db.orm.public.Item;
  it("ranks whole rows with and without a primary key", async () => {
    await client.query(`
      CREATE TABLE documents (heading text, body text);
      INSERT INTO documents VALUES ('first', 'shoes shoes shoes'), ('shoes', 'second'), ('other', 'third');
      CREATE INDEX documents_search ON documents USING paradedb (heading, body);
    `);
    try {
      for (const keyed of [false, true]) {
        if (keyed)
          await client.query(
            "ALTER TABLE documents ADD COLUMN id serial PRIMARY KEY",
          );
        const rows = await db.orm.public.Document.select("title")
          .using.documents_search("shoes")
          .all();
        const expected = await client.query(`
          SELECT heading AS title FROM documents
          WHERE documents @@@ pdb.parse('shoes')
          ORDER BY pdb.score(documents) DESC
        `);
        assert.equal(rows.length, 2);
        assert.deepStrictEqual(rows, expected.rows);
      }
    } finally {
      await client.query("DROP TABLE documents");
    }
  });

  it("searches by logical index name and ranks matches", async () => {
    const rows = await items.using
      .mock_items_search_idx("running shoes")
      .limit(5)
      .all();
    assert.equal(rows[0].id, 3);
    const filtered = await items
      .where({ id: 3 })
      .select("id")
      .using.mock_items_search_idx("description:running", { parse: true })
      .all();
    assert.deepStrictEqual(filtered, [{ id: 3 }]);
    const absent = await items.using
      .mock_items_search_idx("nonexistentterm")
      .all();
    assert.deepStrictEqual(absent, []);
  });

  it("treats punctuation and field syntax as plain text by default", async () => {
    for (const input of [
      "what's new?",
      "size: 10",
      "C++ (beginner",
      'shoes "running',
      "foo:shoes",
      "AND",
      "",
    ]) {
      await items.select("id").using.mock_items_search_idx(input).all();
    }
    const rows = await items
      .select("id")
      .using.mock_items_search_idx("NOT running")
      .all();
    assert.ok(rows.some((row) => row.id === 3));
  });

  it("uses model names and skips null pgvector embeddings", async () => {
    const model = items.select("id");
    await items.where({ id: 2 }).updateFirst({ pg_embedding: [1, 0, 0] });
    await items.where({ id: 3 }).updateFirst({ pg_embedding: [0, 1, 0] });
    const rows = await model
      .where((i) => i.id.gt(1))
      .using.pg_embedding_nearest([1, 0, 0])
      .all();
    assert.deepStrictEqual(rows, [{ id: 2 }, { id: 3 }]);
    await items.where({ id: 3 }).updateFirst({ pg_embedding: [10, 1, 0] });
    const cosine = await model
      .where((i) => i.id.gt(1))
      .using.pg_embedding_nearest([1, 0.1, 0], {
        metric: "cosine",
        maxDistance: 0.001,
      })
      .all();
    assert.deepStrictEqual(cosine, [{ id: 3 }]);
    const ip = await model
      .where((i) => i.id.gt(1))
      .using.pg_embedding_nearest([1, 0, 0], { metric: "ip" })
      .all();
    assert.deepStrictEqual(ip, [{ id: 3 }, { id: 2 }]);
    await items.where({ id: 3 }).updateFirst({ pg_embedding: [10, 0, 0] });
    const closest = await model
      .where((i) => i.id.gt(1))
      .using.pg_embedding_nearest([1, 0.1, 0], 0.2)
      .all();
    assert.deepStrictEqual(closest, [{ id: 2 }]);
    const exact = await model
      .where((i) => i.id.gt(1))
      .using.pg_embedding_nearest([1, 0, 0], 0)
      .all();
    assert.deepStrictEqual(exact, [{ id: 2 }]);
  });

  it("orders by L2 distance on a mapped field", async () => {
    const [row] = await items.where({ id: 3 }).all();
    const near = await items.using
      .features_nearest(row.features, 0.001)
      .limit(3)
      .all();
    assert.ok(near.some((item) => item.id === 3));
  });
});
