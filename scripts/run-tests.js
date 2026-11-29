// Runs `node --test` on every *.test.js file in the given folder (works the same on Node 20+ and on Windows).
import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";

const dir = process.argv[2] || "test/unit";
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".test.js")).map((f) => path.join(dir, f));
if (!files.length) { console.error(`No tests in ${dir}`); process.exit(1); }
const r = spawnSync(process.execPath, ["--test", "--test-concurrency=1", ...files], { stdio: "inherit" });
process.exit(r.status ?? 1);
