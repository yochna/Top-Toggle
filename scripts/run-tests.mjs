#!/usr/bin/env node
/** Unit tests: node:test over tests/unit/*.test.ts (Node type stripping, no build step). */
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
const files = readdirSync("tests/unit").filter((f) => f.endsWith(".test.ts")).map((f) => `tests/unit/${f}`);
const r = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "--test", ...files], { stdio: "inherit" });
process.exit(r.status ?? 1);
