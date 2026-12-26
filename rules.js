// The match is nothing but a list of throws; score, turn and winner all follow from it.
// Two phones agree simply by keeping the longer list, so a lost or repeated message can never break a game.
import { launch, outcome } from './shot.js';

export const ROUNDS = 5;
export const CLOCK = 12; // seconds to throw

// Four free throws, then one from the top of the arc for three. A draw goes on with free throws.
const LINE = { x: 0, z: 4.35, worth: 1, name: 'Free throw' };
const ARC = { x: 0, z: 7.45, worth: 3, name: 'Last shot, 3 points' };
export const spotOf = n => (n >> 1 === ROUNDS - 1 ? ARC : LINE);
export const turnOf = n => n & 1;
export const RELEASE = { y: 2.42, ahead: 0.42 }; // where the ball leaves the hand

const pointsLeft = (n, seat) => {
  let sum = 0;
  for (let i = n; i < ROUNDS * 2; i++) if (turnOf(i) === seat) sum += spotOf(i).worth;
  return sum;
};

export function scoreOf(log) {
  const score = [0, 0];
  log.forEach((t, n) => { if (t.made) score[turnOf(n)] += spotOf(n).worth; });
  return score;
}

// 0 or 1 once nobody can catch up any more, otherwise null.
export function winnerOf(log) {
  const n = log.length, [a, b] = scoreOf(log);
  if (n < ROUNDS * 2) return a > b + pointsLeft(n, 1) ? 0 : b > a + pointsLeft(n, 0) ? 1 : null;
  return n % 2 === 0 && a !== b ? (a > b ? 0 : 1) : null;
}

const round = v => Math.round(v * 1000) / 1000;
const fits = (v, limit) => Number.isFinite(v) && Math.abs(v) <= limit;

// side and long: how many metres the throw is off. Nobody throwing in time is { late: true }.
export function makeThrow(n, side, long) {
  const t = { side: round(Math.max(-1.5, Math.min(1.5, side))), long: round(Math.max(-1.6, Math.min(1.6, long))) };
  return { ...t, made: outcome(shotOf(n, t)).made };
}

export function shotOf(n, t) {
  const spot = spotOf(n);
  return launch({ x: spot.x, y: RELEASE.y, z: spot.z - RELEASE.ahead }, t.side, t.long);
}

// A list from the other phone: rebuilt from its two numbers per throw, never trusted as it is.
export function readLog(raw) {
  if (!Array.isArray(raw) || raw.length > 200) return null;
  const log = [];
  for (const t of raw) {
    if (winnerOf(log) !== null) return null;
    if (t === 0) { log.push({ late: true, made: false }); continue; }
    if (!Array.isArray(t) || !fits(t[0], 1.5) || !fits(t[1], 1.6)) return null;
    log.push(makeThrow(log.length, t[0], t[1]));
  }
  return log;
}
export const packLog = log => log.map(t => (t.late ? 0 : [t.side, t.long]));
