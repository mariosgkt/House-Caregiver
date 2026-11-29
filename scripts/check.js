// `npm run check`: syntax-checks every JavaScript file and every inline <script> in the pages,
// checks that local imports exist and that the JSON files parse. No extra tools needed.
import { spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const skip = new Set(["node_modules", ".git"]);
const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else files.push(p);
  }
})(root);

let failed = 0;
const rel = (p) => path.relative(root, p);
const fail = (what, msg) => { failed++; console.error(`✗ ${what}\n  ${String(msg).trim().split("\n").slice(0, 6).join("\n  ")}`); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "voithos-check-"));

function nodeCheck(file, label) {
  const r = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (r.status !== 0) fail(label, r.stderr);
}

// Local imports ("./x.js", "/js/x.js") must point at real files.
function checkImports(code, fromFile, label) {
  for (const m of code.matchAll(/(?:import|export)[^"'`]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)) {
    const spec = m[1] || m[2];
    if (!spec.startsWith(".") && !spec.startsWith("/")) continue;
    const target = spec.startsWith("/") ? path.join(root, "public", spec) : path.resolve(path.dirname(fromFile), spec);
    if (!fs.existsSync(target)) fail(label, `import not found: ${spec}`);
  }
}

let n = 0;
for (const f of files) {
  if (/\.(m?js)$/.test(f)) {
    n++;
    nodeCheck(f, rel(f));
    checkImports(fs.readFileSync(f, "utf8"), f, rel(f));
  } else if (f.endsWith(".html")) {
    const html = fs.readFileSync(f, "utf8");
    let i = 0;
    for (const m of html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
      const attrs = m[1] || "";
      const src = attrs.match(/src="([^"]+)"/)?.[1];
      if (src) {
        if (src.startsWith("/") && !fs.existsSync(path.join(root, "public", src))) fail(rel(f), `script not found: ${src}`);
        continue;
      }
      n++;
      const isModule = /type="module"/.test(attrs);
      const out = path.join(tmp, `${path.basename(f)}.${i++}.${isModule ? "mjs" : "cjs"}`);
      fs.writeFileSync(out, m[2]);
      nodeCheck(out, `${rel(f)} inline script #${i}`);
      if (isModule) checkImports(m[2], path.join(root, "public", "x.html"), `${rel(f)} inline script #${i}`);
    }
    for (const m of html.matchAll(/(?:href|src)="(\/[^"]*\.(?:css|js|webmanifest|png))"/g)) {
      if (!fs.existsSync(path.join(root, "public", m[1]))) fail(rel(f), `file not found: ${m[1]}`);
    }
  } else if (/\.(json|webmanifest)$/.test(f)) {
    try { JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { fail(rel(f), e.message); }
  }
}
fs.rmSync(tmp, { recursive: true, force: true });
if (failed) { console.error(`\n${failed} problem(s) found.`); process.exit(1); }
console.log(`✓ check passed: ${n} scripts, all local imports and files found.`);
