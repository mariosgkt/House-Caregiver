// Finds the Claude Code CLI on Windows, macOS and Linux and says how to start it without a shell
// (so the system prompt and JSON schema are passed exactly as-is).
//   - CLAUDE_BIN in .env wins.
//   - Windows: the native installer gives claude.exe (fine); an npm install gives claude.cmd, which
//     Node can't spawn without a shell, so we run its cli.js with this Node instead.
import { spawnSync, execFile } from "child_process";
import fs from "fs";
import path from "path";

let cached = null;

/** @returns {{ cmd: string, pre: string[] }} command + leading arguments */
export function resolveClaude() {
  if (cached) return cached;
  const configured = process.env.CLAUDE_BIN || "claude";
  cached = { cmd: configured, pre: [] };
  if (process.platform !== "win32") return cached;

  const candidates = [];
  if (path.isAbsolute(configured) || configured.includes("\\") || configured.includes("/")) candidates.push(configured);
  else {
    const where = spawnSync("where", [configured], { encoding: "utf8", windowsHide: true });
    if (where.status === 0) candidates.push(...where.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
    const home = process.env.USERPROFILE || "";
    candidates.push(path.join(home, ".local", "bin", "claude.exe"));
    if (process.env.APPDATA) candidates.push(path.join(process.env.APPDATA, "npm", "claude.cmd"));
  }
  for (const c of candidates) {
    if (!fs.existsSync(c)) continue;
    if (/\.exe$/i.test(c)) return (cached = { cmd: c, pre: [] });
    if (/\.(cmd|bat|ps1)$/i.test(c) || !path.extname(c)) {
      const dir = path.dirname(c);
      for (const rel of ["node_modules/@anthropic-ai/claude-code/cli.js", "node_modules/@anthropic-ai/claude-code/cli.mjs"]) {
        const js = path.join(dir, rel);
        if (fs.existsSync(js)) return (cached = { cmd: process.execPath, pre: [js] });
      }
    }
  }
  return cached;
}

/** Runs `claude <args>` (short commands only) → { status, stdout, stderr, error }. */
export function runClaude(args, timeout = 15000) {
  const { cmd, pre } = resolveClaude();
  return new Promise((resolve) => {
    execFile(cmd, [...pre, ...args], { encoding: "utf8", windowsHide: true, timeout }, (error, stdout, stderr) => {
      resolve({ status: error ? (typeof error.code === "number" ? error.code : 1) : 0, stdout: stdout || "", stderr: stderr || "", error: error && typeof error.code !== "number" ? error : null });
    });
  });
}

/**
 * Is the CLI installed and logged in?
 * @returns {Promise<{ installed: boolean, version: string|null, loggedIn: boolean|null }>}
 */
export async function checkClaude() {
  const v = await runClaude(["--version"]);
  if (v.error || v.status !== 0) return { installed: false, version: null, loggedIn: false };
  const version = v.stdout.trim();
  const a = await runClaude(["auth", "status"]);
  let loggedIn = null; // unknown on CLI versions without `auth status`
  try { loggedIn = Boolean(JSON.parse(a.stdout).loggedIn); } catch {
    const text = a.stdout + a.stderr;
    if (/not logged in|please log in|login required/i.test(text)) loggedIn = false;
    else if (/logged in/i.test(text)) loggedIn = true;
  }
  return { installed: true, version, loggedIn };
}
