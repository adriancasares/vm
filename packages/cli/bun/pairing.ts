import { randomInt } from "node:crypto";

// One challenge per live project. Keep the attempt limit and cooldown across
// registrations of the same project, but never persist a code on disk.
export class TerminalPairing {
  private pending?: { code: string; expires: number; attempts: number };
  private nextRequest = 0;

  request(print: (code: string) => void, now = Date.now()) {
    if (now < this.nextRequest) return false;
    const code = randomInt(100_000_000).toString().padStart(8, "0");
    this.pending = { code, expires: now + 120_000, attempts: 5 };
    this.nextRequest = now + 30_000;
    print(code);
    return true;
  }

  redeem(code: string, now = Date.now()) {
    const pending = this.pending;
    if (!pending || pending.expires <= now || !pending.attempts) return false;
    pending.attempts--;
    if (pending.code !== code) return false;
    this.pending = undefined;
    return true;
  }
}
