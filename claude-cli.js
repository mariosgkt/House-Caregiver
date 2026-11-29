// The AI brain of the backend: Claude Code CLI sessions that stay OPEN.
// Each session is one long-running `claude -p --input-format stream-json` process;
// a question is one line written to its stdin, and the answer is its next "result" event.
// No CLI start-up per request (≈1.5 s per image check with Haiku instead of ≈4.5 s).
// Uses the login of the `claude` CLI on this laptop: no API key needed.
import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { resolveClaude } from "./lib/claude-bin.js";

// Empty folder to run in, so the CLI picks up no project files or CLAUDE.md.
const WORK_DIR = path.join(os.tmpdir(), "voithos-claude");
fs.mkdirSync(WORK_DIR, { recursive: true });

// One running CLI process.
class CliProcess {
  constructor(args, name) {
    this.name = name;
    this.turns = 0;
    this.waiters = [];
    this.dead = false;
    const { cmd, pre } = resolveClaude();
    this.child = spawn(cmd, [...pre, ...args], {
      cwd: WORK_DIR,
      windowsHide: true, // no shell: arguments (system prompt, JSON schema) are passed exactly as-is
      env: { ...process.env, CLAUDECODE: "" },
    });
    let buf = "";
    let stderr = "";
    this.child.stdout.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let ev;
        try { ev = JSON.parse(line); } catch { continue; }
        if (ev.type === "result") this.waiters.shift()?.resolve(ev);
      }
    });
    this.child.stderr.on("data", (d) => (stderr = (stderr + d).slice(-500)));
    const die = (why) => {
      if (this.dead) return;
      this.dead = true;
      for (const w of this.waiters.splice(0)) w.reject(new Error(`claude CLI (${name}) stopped: ${why} ${stderr}`));
    };
    this.child.on("error", (e) => die(e.message));
    this.child.stdin.on("error", (e) => die(e.message)); // writing to a process that already quit
    this.child.on("close", (code) => die(`exit ${code}`));
  }
  send(content, timeoutMs) {
    if (this.dead) return Promise.reject(new Error("claude CLI process is not running"));
    this.turns++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { reject(new Error("claude CLI timed out")); this.kill(); }, timeoutMs);
      this.waiters.push({
        resolve: (ev) => { clearTimeout(timer); resolve(ev); },
        reject: (err) => { clearTimeout(timer); reject(err); },
      });
      this.child.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content } }) + "\n");
    });
  }
  kill() {
    try { this.child.stdin.end(); } catch {}
    setTimeout(() => { try { this.child.kill(); } catch {} }, 2000);
  }
}

/**
 * An always-open Claude session for one kind of question (fixed system prompt + optional JSON schema).
 * Requests are handled one at a time. After `maxTurns` requests the process is swapped for a fresh one
 * (already started in the background), so old pictures don't pile up and slow it down.
 */
export class ClaudeSession {
  constructor({ name, system, schema, model, effort = "low", maxTurns = 8, timeoutMs = 60000 }) {
    this.name = name;
    this.schema = schema;
    this.maxTurns = maxTurns;
    this.timeoutMs = timeoutMs;
    this.args = [
      "-p",
      "--input-format", "stream-json",
      "--output-format", "stream-json",
      "--verbose",
      "--tools", "",
      "--strict-mcp-config",
      "--no-session-persistence",
      "--effort", effort,
      "--system-prompt", system + "\n\nΚάθε μήνυμα είναι ανεξάρτητο: κοίτα ΜΟΝΟ τις εικόνες του τελευταίου μηνύματος.",
    ];
    if (model) this.args.push("--model", model);
    if (schema) this.args.push("--json-schema", JSON.stringify(schema));
    this.current = new CliProcess(this.args, name);
    this.spare = null; // fresh process waiting to take over
    this.queue = Promise.resolve();
  }

  ask(content) {
    this.pending = (this.pending || 0) + 1;
    const run = () => this.#run(content);
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    p.then(() => this.pending--, () => this.pending--);
    return p;
  }

  async #run(content) {
    if (this.current.dead) this.#swap();
    // Start the replacement a little before it is needed, so it is ready (no start-up wait).
    if (!this.spare && this.current.turns >= this.maxTurns - 2) this.spare = new CliProcess(this.args, this.name);
    if (this.current.turns >= this.maxTurns) this.#swap();

    const ev = await this.current.send(content, this.timeoutMs);
    if (ev.is_error) throw new Error(`claude CLI error: ${ev.result || ev.subtype}`);
    if (this.schema) {
      if (ev.structured_output) return ev.structured_output;
      const m = String(ev.result || "").match(/\{[\s\S]*\}/);
      if (m) return JSON.parse(m[0]);
      throw new Error("claude CLI returned no JSON");
    }
    return String(ev.result || "").trim();
  }

  #swap() {
    const old = this.current;
    this.current = this.spare && !this.spare.dead ? this.spare : new CliProcess(this.args, this.name);
    this.spare = null;
    old.kill();
  }

  close() {
    this.current.kill();
    this.spare?.kill();
  }
}
