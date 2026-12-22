import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Performance advice for the React Compiler, which this app doesn't use. Kept
// as warnings: the effects flagged restore saved drafts, start the landing page
// demo and watch the phone's location.
const advice = { "react-hooks/set-state-in-effect": "warn", "react-hooks/refs": "warn" };

export default defineConfig([
  ...nextVitals.map((c) => (c.plugins?.["react-hooks"] ? { ...c, rules: { ...c.rules, ...advice } } : c)),
  ...nextTs,
  { files: ["**/*.cjs"], rules: { "@typescript-eslint/no-require-imports": "off" } }, // loaded with node --require
  globalIgnores([".next/**", "node_modules/**", "public/**", "next-env.d.ts"]),
]);
