// Server-side debounce for alerts: one alert per key (e.g. "obstacle:chair") per cooldown,
// and never two confirmations of the same key at the same time.
export class EventGate {
  constructor({ cooldownMs = 20000, rejectedMs = 8000 } = {}) {
    this.cooldownMs = cooldownMs;
    this.rejectedMs = rejectedMs; // after the AI said "false alarm", ignore the same key this long
    this.until = new Map(); // key → time before which it is blocked
    this.inFlight = new Set();
  }
  /** May an alert with this key start now? Marks it as in progress. */
  begin(key, now = Date.now()) {
    if (this.inFlight.has(key)) return false;
    if ((this.until.get(key) ?? -Infinity) > now) return false;
    this.inFlight.add(key);
    return true;
  }
  /** outcome: "spoken" (full cooldown), "rejected" (short block), anything else (no block). */
  end(key, outcome, now = Date.now()) {
    this.inFlight.delete(key);
    if (outcome === "spoken") this.until.set(key, now + this.cooldownMs);
    else if (outcome === "rejected") this.until.set(key, now + this.rejectedMs);
  }
  clear() {
    this.until.clear();
  }
}
