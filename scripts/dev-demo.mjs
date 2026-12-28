// Starts the portal with sample data switched on: `npm run dev:dummy` (full year 2026) or `npm run dev:dummy2027` (six months of 2027).
// A normal `npm run dev` never shows sample data.
import { spawn } from "node:child_process";

const child = spawn("npx", ["next", "dev", "--turbopack"], {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, DEMO_DATA: "1", ...(process.argv[2] === "2027" ? { DEMO_ERA: "2027" } : {}) },
});
child.on("exit", (code) => process.exit(code ?? 0));
