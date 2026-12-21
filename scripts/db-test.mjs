#!/usr/bin/env node
/**
 * Database test runner.
 *
 * Creates a throwaway database on a local Postgres, loads a minimal Supabase
 * stub (roles, auth.uid(), storage schema), applies every migration in
 * supabase/migrations in order (v1 + v2, mirroring the real project), then
 * runs supabase/tests/*.test.sql. Each test file must raise on failure.
 *
 * Usage:
 *   PGHOST=/var/tmp/ttpg PGPORT=54329 PGUSER=postgres node scripts/db-test.mjs
 */
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const db = process.env.TT_TEST_DB || "tt_test";

function psql(args, opts = {}) {
  return execFileSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", ...args], {
    stdio: opts.capture ? ["ignore", "pipe", "pipe"] : "inherit",
    encoding: "utf8",
    env: process.env,
  });
}

psql(["-d", "postgres", "-c", `DROP DATABASE IF EXISTS ${db} WITH (FORCE)`]);
psql(["-d", "postgres", "-c", `CREATE DATABASE ${db}`]);

const run = (file) => {
  process.stdout.write(`  ${file.replace(root + "/", "")}\n`);
  // Query output is discarded; errors and \echo lines still reach the console.
  psql(["-d", db, "-o", "/dev/null", "-f", file]);
};

console.log("Supabase stub");
run(join(root, "supabase/tests/00_supabase_stub.sql"));

console.log("Migrations");
const migDir = join(root, "supabase/migrations");
for (const f of readdirSync(migDir).filter((f) => f.endsWith(".sql")).sort()) run(join(migDir, f));

console.log("Tests");
const testDir = join(root, "supabase/tests");
const tests = readdirSync(testDir).filter((f) => f.endsWith(".test.sql")).sort();
let failed = 0;
for (const f of tests) {
  try {
    run(join(testDir, f));
  } catch {
    failed++;
    console.error(`  FAILED: ${f}`);
  }
}
if (failed) {
  console.error(`${failed} test file(s) failed`);
  process.exit(1);
}
console.log(`All ${tests.length} test file(s) passed`);
