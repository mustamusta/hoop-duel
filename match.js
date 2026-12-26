// One match between two seats: who throws, what both phones know, and how they stay in step.
import { turnOf, winnerOf, scoreOf, readLog, packLog, makeThrow } from './rules.js';

export const QUIET = 6000, GONE = 20000; // ms without a word: "waiting for your friend" / the seat is free again

export class Match {
  constructor({ seat, id, peer = null }) {
    Object.assign(this, { seat, id, peer, g: 0, log: [], again: 0, hold: 0, noise: 0, away: false });
    this.heard = -Infinity; this.full = false; this.left = false; this.them = { hold: 0, noise: null, again: 0, away: false };
  }
  // the loser of the toss changes every game: seat 0 starts game 0, seat 1 starts game 1 ...
  seatOf(n) { return (turnOf(n) + this.g) & 1; }
  get turn() { return this.seatOf(this.log.length); }
  winner(log = this.log) { const w = winnerOf(log); return w === null ? null : (w + this.g) & 1; }
  score(log = this.log) { const s = scoreOf(log); return this.g & 1 ? [s[1], s[0]] : s; }

  add(side, long) { const t = side === null ? { late: true, made: false } : makeThrow(this.log.length, side, long); this.log.push(t); this.hold = 0; return t; }
  askAgain() { this.again = this.g + 1; this.agree(); }
  agree() { if (this.again === this.g + 1 && this.them.again === this.g + 1) this.restart(this.g + 1); }
  restart(g, log = []) { this.g = g; this.log = log; this.hold = 0; }

  packet() {
    const m = { id: this.id, g: this.g, log: packLog(this.log), hold: this.hold, noise: this.noise, again: this.again, away: this.away };
    if (this.seat === 0) m.guest = this.peer;
    return m;
  }
  linked(now) { return this.peer !== null && !this.left && now - this.heard < QUIET; }

  // Takes in what the other phone says. Returns false when it is not from the player on the other seat.
  hear(m, now) {
    if (this.seat === 0) {
      if (m.bye && m.id !== this.peer) return false;
      if (this.peer !== null && m.id !== this.peer && now - this.heard < GONE) return false; // a third visitor
      if (this.peer !== m.id) { this.peer = m.id; this.them.noise = null; }
    } else {
      this.full = typeof m.guest === 'string' && m.guest !== this.id;
      if (m.guest !== this.id && !m.bye) return false;
      this.peer = m.id;
    }
    this.heard = now; this.left = m.bye === true;
    if (this.left) return true;
    const log = readLog(m.log), g = Number.isInteger(m.g) && m.g >= 0 && m.g < 1e6 ? m.g : -1;
    if (log && g > this.g) this.restart(g, log);
    else if (log && g === this.g && log.length > this.log.length) this.log = log;
    const noise = Number.isInteger(m.noise) ? m.noise : 0;
    this.cheers = (this.cheers ?? 0) + (this.them.noise === null ? 0 : Math.max(0, Math.min(8, noise - this.them.noise)));
    this.them = { noise, hold: m.hold ? 1 : 0, again: Number.isInteger(m.again) ? m.again : 0, away: m.away === true };
    this.agree();
    return true;
  }
  takeCheers() { const c = this.cheers ?? 0; this.cheers = 0; return c; }
}
