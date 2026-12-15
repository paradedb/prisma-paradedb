import { test, after } from "node:test";
import assert from "node:assert/strict";
import { db } from "./db.ts";
import { search, indexing, tokenizer } from "../src/index.ts";

const runtime = await db.connect({ url: process.env.DATABASE_URL! });
after(() => runtime.close());
await db.query(
  db.raw
    .sql`INSERT INTO mock_items(id,description,category) VALUES (1,'running shoes','sports'),(2,'running socks','sports'),(3,'leather shoes','clothing')`
    .affectedCount()
    .build(),
);
test("Prisma ORM match and score", async () => {
  const rows = await db.orm.public.Item.where((item) =>
    item.description.paradeDbMatch("running"),
  )
    .orderBy((item) => item.id.paradeDbScore().desc())
    .limit(10)
    .all();
  assert.equal(rows.length, 2);
});

test("Prisma SQL search", async () => {
  const rows = await db.query(
    db.sql.public.mock_items
      .select("id")
      .select("score", (f) => search.score(f.id))
      .select("snippet", (f) => search.snippet(f.description))
      .where((f) => search.matchAll(f.description, "running shoes"))
      .build(),
  );
  assert.equal(rows[0].id, 1);
  assert.ok(rows[0].score > 0);
  assert.match(rows[0].snippet, /running/);
});

test("Prisma SQL search operators", async () => {
  const ids = async (
    where: Parameters<
      ReturnType<typeof db.sql.public.mock_items.select>["where"]
    >[0],
  ) =>
    (await db.query(db.sql.public.mock_items.select("id").where(where).build()))
      .map((r) => r.id)
      .sort();
  assert.deepEqual(
    await ids((f) => search.matchAny(f.description, ["running", "leather"])),
    [1, 2, 3],
  );
  assert.deepEqual(await ids((f) => search.term(f.description, "socks")), [2]);
  assert.deepEqual(
    await ids((f) =>
      search.phrase(f.description, search.slop("running shoes", 1)),
    ),
    [1],
  );
  assert.deepEqual(
    await ids((f) => search.matchAll(f.description, search.fuzzy("runnng", 1))),
    [1, 2],
  );
  assert.deepEqual(
    await ids((f) =>
      search.matchAny(f.description, search.boost("shoes", 1.5)),
    ),
    [1, 3],
  );
  assert.deepEqual(
    await ids((f) =>
      search.matchAny(f.description, search.constant("shoes", 2)),
    ),
    [1, 3],
  );
  assert.deepEqual(
    await ids((f) => search.phrasePrefix(f.description, ["running", "sho"])),
    [1],
  );
  assert.deepEqual(
    await ids((f) => search.regexPhrase(f.description, ["runn.*", "sho.*"])),
    [1],
  );
  assert.deepEqual(
    await ids((f) => search.regex(f.description, "sock.*")),
    [2],
  );
  assert.deepEqual(
    await ids((f) => search.parse(f.description, "running AND shoes")),
    [1],
  );
  assert.deepEqual(await ids((f) => search.exists(f.id)), [1, 2, 3]);
  assert.deepEqual(
    await ids((f) =>
      search.proximity(
        f.description,
        search.proxStr("running").within(1, "shoes", true),
      ),
    ),
    [1],
  );
  assert.deepEqual(
    await ids((f) =>
      search.proximity(
        f.description,
        search.proxRegex("runn.*").within(1, "socks"),
      ),
    ),
    [2],
  );
  assert.deepEqual(
    await ids((f) => search.matchAny(f.description, "absent' OR true --")),
    [],
  );
});

test("snippets and score explanations", async () => {
  const rows = await db.query(
    db.sql.public.mock_items
      .select("id")
      .select("highlights", (f) => search.snippets(f.description, { limit: 1 }))
      .select("positions", (f) => search.snippetPositions(f.description))
      .select("explanation", (f) => search.explainScore(f.id))
      .where((f) => search.term(f.description, "socks"))
      .build(),
  );
  assert.ok(Array.isArray(rows[0].highlights));
  assert.ok(Array.isArray(rows[0].positions));
  assert.ok(rows[0].explanation);
});

test("facet counts", async () => {
  const rows = await db.query(
    db.sql.public.mock_items
      .select("id")
      .select("count", () =>
        search.agg({ value_count: { field: "id" } }).over(),
      )
      .where((f) => search.all(f.id))
      .limit(10)
      .build(),
  );
  assert.equal(rows.length, 3);
  assert.ok(rows[0].count);
});

test("native and pgvector distances", async () => {
  for (const kind of ["pdb.vector", "vector"] as const) {
    const field =
      kind === "vector"
        ? db.raw.sql`'[1,0,0]'::vector`.returns("pg/text@1")
        : db.raw.sql`'[1,0,0]'::pdb.vector`.returns("pg/text@1");
    const rows = await db.query(
      db.raw
        .sql`SELECT ${search.cosineDistance(field, [1, 0, 0], kind)} AS cosine, ${search.l2Distance(field, [1, 0, 0], kind)} AS l2, ${search.innerProduct(field, [1, 0, 0], kind)} AS ip`
        .returnsRow({
          cosine: "pg/float8@1",
          l2: "pg/float8@1",
          ip: "pg/float8@1",
        })
        .build(),
    );
    assert.deepEqual(rows[0], { cosine: 0, l2: 0, ip: -1 });
  }
});

test("expression index migration", async () => {
  await db.query(
    db.raw.sql`CREATE TABLE articles(id integer primary key, title text)`
      .affectedCount()
      .build(),
  );
  const index = indexing.paradedbIndex("articles_idx", "articles", [
    "id",
    indexing.paradedbField("title", tokenizer.simple()),
  ]);
  await db.query(db.raw.sql`${index}`.affectedCount().build());
});

test("range terms and more like this", async () => {
  await db.query(
    db.raw
      .sql`CREATE TABLE offers(id int primary key, title text, span int4range)`
      .affectedCount()
      .build(),
  );
  await db.query(
    db.raw
      .sql`INSERT INTO offers VALUES (1,'red shoes','[1,5)'),(2,'red socks','[5,9)')`
      .affectedCount()
      .build(),
  );
  await db.query(
    db.raw.sql`CREATE INDEX offers_idx ON offers USING paradedb (id,title,span)`
      .affectedCount()
      .build(),
  );
  const span = db.raw.sql`span`.returns("pg/text@1");
  const key = db.raw.sql`id`.returns("pg/int4@1");
  const rows = await db.query(
    db.raw
      .sql`SELECT id FROM offers WHERE ${search.rangeTerm(span, 4, "int4range")}`
      .returnsRow({ id: "pg/int4@1" })
      .build(),
  );
  assert.deepEqual(rows, [{ id: 1 }]);
  const matches = await db.query(
    db.raw
      .sql`SELECT id FROM offers WHERE ${search.moreLikeThisId(key, 1, { minTermFrequency: 1, minDocFrequency: 1 })}`
      .returnsRow({ id: "pg/int4@1" })
      .build(),
  );
  assert.ok(matches.some((row) => row.id === 2));
});

test("Prisma ORM regex and phrase prefix", async () => {
  const rows = await db.orm.public.Item.where((item) =>
    item.description.paradeDbRegex("sock.*"),
  ).all();
  assert.deepEqual(
    rows.map((r) => r.id),
    [2],
  );
  const results = await db.orm.public.Item.where((item) =>
    item.description.paradeDbPhrasePrefix(["running", "sho"]),
  ).all();
  assert.deepEqual(
    results.map((r) => r.id),
    [1],
  );
});

test("expand synonyms using a partial index", async () => {
  await db.query(
    db.raw
      .sql`CREATE TABLE synonyms (set_name text NOT NULL, rule pdb.synonym_rule NOT NULL)`
      .affectedCount()
      .build(),
  );
  await db.query(
    db.raw.sql`INSERT INTO synonyms VALUES ('shop','footwear, shoes')`
      .affectedCount()
      .build(),
  );
  await db.query(
    db.raw
      .sql`CREATE INDEX synonyms_shop_idx ON synonyms USING paradedb (rule) WHERE set_name='shop'`
      .affectedCount()
      .build(),
  );
  const expanded = search.expand("footwear", "synonyms", "rule", {
    set_name: "shop",
  });
  const rows = await db.query(
    db.sql.public.mock_items
      .select("id")
      .where((f) => search.parse(f.description, expanded))
      .build(),
  );
  assert.deepEqual(rows.map((row) => row.id).sort(), [1, 3]);
});

test("index native and pgvector columns", async () => {
  for (const kind of ["pdb.vector", "vector"] as const) {
    const native = kind === "pdb.vector";
    const table = native ? "native_vectors" : "legacy_vectors";
    const create = native
      ? db.raw
          .sql`CREATE TABLE native_vectors(id int primary key,embedding pdb.vector(3))`
      : db.raw
          .sql`CREATE TABLE legacy_vectors(id int primary key,embedding vector(3))`;
    await db.query(create.affectedCount().build());
    const insert = native
      ? db.raw.sql`INSERT INTO native_vectors VALUES(1,'[1,0,0]'),(2,'[0,1,0]')`
      : db.raw
          .sql`INSERT INTO legacy_vectors VALUES(1,'[1,0,0]'),(2,'[0,1,0]')`;
    await db.query(insert.affectedCount().build());
    const index = indexing.paradedbIndex(table + "_idx", table, [
      "id",
      indexing.vectorField("embedding", "l2", kind),
    ]);
    await db.query(db.raw.sql`${index}`.affectedCount().build());
    const column = db.raw.sql`embedding`.returns("pg/text@1");
    const distance = search.l2Distance(column, [0, 1, 0], kind);
    const query = native
      ? db.raw.sql`SELECT id FROM native_vectors ORDER BY ${distance} LIMIT 1`
      : db.raw.sql`SELECT id FROM legacy_vectors ORDER BY ${distance} LIMIT 1`;
    const rows = await db.query(query.returnsRow({ id: "pg/int4@1" }).build());
    assert.equal(rows[0].id, 2);
  }
});

test("Prisma query functions compose modifiers and proximity", async () => {
  const items = db.sql.public.mock_items;
  const fuzzy = await db.query(
    items
      .select("id")
      .where((f, fn) =>
        fn.paradeDbMatch(
          f.description,
          fn.paradeDbBoost(fn.paradeDbFuzzy("shoes", 1), 2),
        ),
      )
      .build(),
  );
  assert.deepEqual(fuzzy.map((row) => row.id).sort(), [1, 3]);
  const near = await db.query(
    items
      .select("id")
      .where((f, fn) =>
        fn.paradeDbMatch(
          f.description,
          fn.paradeDbProximity("running").within(1, "shoes", { ordered: true }),
        ),
      )
      .build(),
  );
  assert.deepEqual(
    near.map((row) => row.id),
    [1],
  );
});
