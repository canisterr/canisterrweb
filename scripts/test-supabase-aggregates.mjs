import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

// Optional isolated test dependency. Never opens a network/database connection.
const modulePath = process.env.PGLITE_TEST_MODULE;
test("SQL aggregates preserve counts, do not mutate data, and reject non-service roles", { skip: !modulePath }, async () => {
  const { PGlite } = await import(pathToFileURL(modulePath).href);
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table users(id uuid primary key, created_at timestamptz not null);
      create table movie_logs(id integer primary key, user_id uuid references users(id), content_type text,
        watched_date date, watch_later boolean not null default false);
      create table honour_unlocks(honour_id text, user_id uuid references users(id), primary key(honour_id,user_id));
      create table game_movie_cooldown(content_id bigint primary key, used_at timestamptz);
      alter table users enable row level security;
      alter table movie_logs enable row level security;
      alter table honour_unlocks enable row level security;
      insert into users values
        ('00000000-0000-0000-0000-000000000001', '2025-01-01Z'),
        ('00000000-0000-0000-0000-000000000002', '2026-12-14Z'),
        ('00000000-0000-0000-0000-000000000003', '2026-12-16Z'),
        ('00000000-0000-0000-0000-000000000004', '2026-12-17Z');
      insert into movie_logs values
        (1,'00000000-0000-0000-0000-000000000001','movie','2026-12-15',false),
        (2,'00000000-0000-0000-0000-000000000001','tv','2026-10-15',false),
        (3,'00000000-0000-0000-0000-000000000002','tv','2026-12-14',false),
        (4,'00000000-0000-0000-0000-000000000003','movie',null,true);
      insert into honour_unlocks values
        ('a','00000000-0000-0000-0000-000000000001'),
        ('a','00000000-0000-0000-0000-000000000002'),
        ('b','00000000-0000-0000-0000-000000000001');
    `);
    await db.exec(fs.readFileSync(new URL("../supabase/migrations/202612240001_infrastructure_aggregates.sql", import.meta.url), "utf8"));
    // Idempotent and additive.
    await db.exec(fs.readFileSync(new URL("../supabase/migrations/202612240001_infrastructure_aggregates.sql", import.meta.url), "utf8"));
    const analytics = (await db.query("select admin_analytics_snapshot('2026-11-16T12:00:00Z') as value")).rows[0].value;
    assert.deepEqual(analytics.totals, { users:4, newUsers30d:3, activeUsers30d:2, logs:3, movieLogs:1, tvLogs:2 });
    assert.deepEqual(analytics.audience, { movieOnly:0, tvOnly:1, both:1, noLogs:2 });
    const population = (await db.query("select honour_population_snapshot(array[0,1,7,365], '2026-12-16T00:00:00Z') as value")).rows[0].value;
    assert.deepEqual(population, { eligible:{ 0:3, 1:2, 7:1, 365:1 }, unlocked:{ a:2, b:1 } });
    await assert.rejects(db.query("select honour_population_snapshot(array[-1], now())"), /Invalid/);
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      await assert.rejects(db.query("select admin_analytics_snapshot(now())"), /permission denied/);
      await assert.rejects(db.query("select honour_population_snapshot(array[1], now())"), /permission denied/);
      await db.exec("reset role");
    }
    await db.exec("set role service_role");
    assert.equal((await db.query("select admin_analytics_snapshot(now()) as value")).rows[0].value.totals.users, 4);
    await db.exec("reset role");
    assert.equal((await db.query("select count(*)::int as count from movie_logs")).rows[0].count, 4);
    assert.equal((await db.query("select count(*)::int as count from users")).rows[0].count, 4);
    // Test the >1000-row population that the former unpaginated path could truncate.
    await db.exec(`insert into users select md5(i::text)::uuid, '2025-01-01Z' from generate_series(100,2100) i`);
    const large = (await db.query("select honour_population_snapshot(array[365], '2026-12-16Z') as value")).rows[0].value;
    assert.equal(large.eligible[365], 2002);
    if (process.env.PGLITE_METRICS_OUTPUT) {
      const oldRows = (await db.query("select created_at from users")).rows;
      fs.writeFileSync(process.env.PGLITE_METRICS_OUTPUT, JSON.stringify({
        methodology: "Synthetic isolated PostgreSQL fixture, 2005 user rows; serialized users payload versus one population aggregate. Not production egress, CPU or query-plan benchmarks.",
        users: oldRows.length, beforeUserPayloadBytes: Buffer.byteLength(JSON.stringify(oldRows)),
        afterAggregatePayloadBytes: Buffer.byteLength(JSON.stringify(large)),
        postgresPermissionsTested: ["anon denied", "authenticated denied", "service_role permitted"],
      }, null, 2) + "\n");
    }
  } finally {
    await db.close();
  }
});
