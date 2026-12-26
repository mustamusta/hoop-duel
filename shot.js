// How a basketball flies and bounces. Metres and seconds; x = right, y = up, z = from the hoop towards the shooter.
// Both phones replay the same throw, so this uses only + - * / and sqrt: those give the same answer in every browser.
export const BALL_R = 0.12;
export const HOOP = { y: 3.048, r: 0.2366, tube: 0.009 };                              // ring centre is at x = 0, z = 0
export const BOARD = { z: -0.381, half: 0.914, low: 2.9, high: 3.966, thick: 0.04 };   // z = the front of the glass
export const STEP = 1 / 240;
const G = 9.81, TAN = 1.3;      // TAN = how steeply the ball leaves the hand (about 52 degrees)
const LIFE = 960;               // four seconds is always enough to see how it ends

// The throw that lands `side` metres right and `long` metres past the middle of the ring.
export function launch(from, side = 0, long = 0) {
  const dx = -from.x, dz = -from.z, d = Math.sqrt(dx * dx + dz * dz), fx = dx / d, fz = dz / d;
  const tx = fx * (d + long) - fz * side, tz = fz * (d + long) + fx * side; // right of the way we face is (-fz, fx)
  const far = Math.sqrt(tx * tx + tz * tz), flat = Math.sqrt((G * far * far) / (2 * (far * TAN - (HOOP.y - from.y))));
  return { x: from.x, y: from.y, z: from.z, vx: (tx / far) * flat, vy: flat * TAN, vz: (tz / far) * flat };
}

function bounce(b, nx, ny, nz, deep, keep, grip) {
  b.x += nx * deep; b.y += ny * deep; b.z += nz * deep;
  const vn = b.vx * nx + b.vy * ny + b.vz * nz;
  if (vn >= 0) return 0;
  const tx = b.vx - vn * nx, ty = b.vy - vn * ny, tz = b.vz - vn * nz;
  b.vx = tx * grip - vn * keep * nx; b.vy = ty * grip - vn * keep * ny; b.vz = tz * grip - vn * keep * nz;
  return -vn;
}

const between = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// One tiny step. Returns what was touched and how hard, or null.
export function step(b, dt = STEP) {
  let hit = null;
  const touch = (what, hard) => { if (hard > 0.25 && (!hit || hard > hit.hard)) hit = { what, hard }; };
  b.vy -= G * dt;
  b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;

  // ring
  const flat = Math.sqrt(b.x * b.x + b.z * b.z);
  if (flat > 1e-6 && b.y > HOOP.y - 0.3 && b.y < HOOP.y + 0.3) {
    const dx = b.x - (b.x / flat) * HOOP.r, dy = b.y - HOOP.y, dz = b.z - (b.z / flat) * HOOP.r;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz), reach = BALL_R + HOOP.tube;
    if (d < reach && d > 1e-6) touch('rim', bounce(b, dx / d, dy / d, dz / d, reach - d, 0.55, 0.97));
  }
  // the bracket between ring and glass
  if (b.x > -0.09 - BALL_R && b.x < 0.09 + BALL_R && b.z < -HOOP.r && b.z > BOARD.z && b.y > HOOP.y && b.y < HOOP.y + BALL_R && b.vy < 0)
    touch('rim', bounce(b, 0, 1, 0, HOOP.y + BALL_R - b.y, 0.5, 0.95));
  // glass: a flat box
  {
    const px = between(b.x, -BOARD.half, BOARD.half), py = between(b.y, BOARD.low, BOARD.high), pz = between(b.z, BOARD.z - BOARD.thick, BOARD.z);
    const dx = b.x - px, dy = b.y - py, dz = b.z - pz, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < BALL_R && d > 1e-6) touch('board', bounce(b, dx / d, dy / d, dz / d, BALL_R - d, 0.66, 0.96));
  }
  // net: slows the ball down and guides it out below the ring
  if (flat < HOOP.r && b.y < HOOP.y - 0.02 && b.y > HOOP.y - 0.45 && b.vy < 0) {
    b.vx -= (b.vx * 9 + b.x * 30) * dt; b.vz -= (b.vz * 9 + b.z * 30) * dt;
    if (b.vy < -2.2) b.vy += 26 * dt;
  }
  if (b.y < BALL_R) touch('floor', bounce(b, 0, 1, 0, BALL_R - b.y, 0.74, 0.985));
  return hit;
}

// Plays the throw to its end. `at` is the moment (in steps) the ball drops through, or -1.
export function outcome(shot) {
  const b = { ...shot };
  let clean = true;
  for (let i = 0; i < LIFE; i++) {
    const above = b.y >= HOOP.y, hit = step(b);
    if (hit?.what === 'rim' || hit?.what === 'board') clean = false;
    if (above && b.y < HOOP.y && b.x * b.x + b.z * b.z < HOOP.r * HOOP.r) return { made: true, clean, at: i };
    if (b.y < 1.5 && b.vy < 0) break;
  }
  return { made: false, clean: false, at: -1 };
}
