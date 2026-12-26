import * as T from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import qrcode from './vendor/qrcode.mjs';
import { BALL_R, HOOP, STEP, step, outcome } from './shot.js';
import { ROUNDS, CLOCK, spotOf, shotOf, RELEASE } from './rules.js';
import { Match } from './match.js';
import { openRoom, newCode, readCode } from './net.js';
import { loadSounds, unlock, play, hush, mute } from './sound.js';
import { Player, POSE, mix, dribble, windUp } from './player.js';
import { makeFloor, Mirror, makeStands, makeScreens, makeRoof, makeHoop, Net, makeGlow } from './arena.js';

const $ = s => document.querySelector(s), V = T.Vector3, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), lerp = T.MathUtils.lerp;
const RED = '#d3202c', BLUE = '#1f5fd6', TINT = [RED, BLUE];

// ---- how a throw is judged: the meter gives the distance, the aim gives the side ----
const HOLD = 1.0, BEST = 0.8, BAND = 0.052;          // seconds for a full meter, middle and half width of the green part
const longOf = p => { const e = p - BEST; return 0.08 + e * 2 + Math.max(0, e - 0.1) * 4; };

// ================= the world =================
const canvas = $('#view');
const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap;
renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
const scene = new T.Scene(); scene.background = new T.Color(0x030407); scene.fog = new T.Fog(0x05060b, 26, 62);
const camera = new T.PerspectiveCamera(50, 1, 0.1, 120);
scene.environment = makeGlow(renderer); scene.environmentIntensity = 0.55;
const key = new T.DirectionalLight(0xfff1dc, 3.0); key.position.set(3.2, 13, 9); key.target.position.set(0, 0, 3.6); key.castShadow = true;
Object.assign(key.shadow.camera, { left: -6, right: 6, top: 8, bottom: -7, near: 4, far: 24 }); key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.018; key.shadow.radius = 4;
const rimLight = new T.DirectionalLight(0xb4ccff, 0.9); rimLight.position.set(-7, 9, -6); rimLight.target.position.set(0, 1, 4);
scene.add(key, key.target, rimLight, rimLight.target);

const manager = new T.LoadingManager(), images = new T.TextureLoader(manager), models = new GLTFLoader(manager);
manager.onProgress = (_, n, all) => { $('#load u').style.transform = `scaleX(${n / Math.max(all, 11)})`; };
const image = (name, colour) => images.loadAsync(`assets/${name}.webp`).then(t => { if (colour) t.colorSpace = T.SRGBColorSpace; return t; });

const KIT = [
  { main: '#c81a27', dark: '#4a070d', trim: '#ffffff', ink: '#ffffff', word: 'DUEL', number: '7', low: 0.4788, waist: 1.0988, shoulder: 1.5649, neck: 1.6772, knee: 0.5843 },
  { main: '#1a4fc4', dark: '#071a4d', trim: '#ffc93c', ink: '#ffffff', word: 'HOOP', number: '11', low: 0.4174, waist: 1.0374, shoulder: 1.4774, neck: 1.5843, knee: 0.5295 }];
const mirror = new Mirror(512);
let players, ball, floor, stands, screens, hoop, net, dots, hiddenInMirror;

async function build() {
  const [wood, wood_n, wood_r, cloth, crowd, skin, skin_n, a, b] = await Promise.all([image('wood', 1), image('wood_n'), image('wood_r'), image('cloth_n'), image('crowd', 1), image('ball', 1), image('ball_n'), models.loadAsync('assets/a.glb'), models.loadAsync('assets/b.glb'), loadSounds()]);
  floor = makeFloor({ wood, wood_n, wood_r }, mirror); stands = makeStands(crowd); screens = makeScreens(); hoop = makeHoop(); net = new Net();
  const far = makeHoop().group; far.rotation.y = Math.PI; far.position.z = 25.44;
  scene.add(floor, stands.group, screens.group, makeRoof(), hoop.group, far, net.mesh);
  players = [a, b].map((g, i) => new Player(g, KIT[i], cloth)); players.forEach(p => scene.add(p.group));
  skin.anisotropy = 4;
  ball = new T.Mesh(new T.SphereGeometry(BALL_R, 48, 32), new T.MeshStandardMaterial({ map: skin, normalMap: skin_n, roughness: 0.62, normalScale: new T.Vector2(0.9, 0.9) })); ball.castShadow = true; scene.add(ball);
  // the dotted line that shows where the throw would go
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(new Float32Array(30 * 3), 3));
  dots = new T.Points(g, new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { col: { value: new T.Color() }, size: { value: 1 } },
    vertexShader: 'uniform float size; varying float k; void main(){ k = float(gl_VertexID) / 29.; vec4 p = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * p; gl_PointSize = size * (k > .99 ? .15 : .05) / -p.z; }',
    fragmentShader: 'uniform vec3 col; varying float k; void main(){ float d = length(gl_PointCoord - .5) * 2.; float a = k > .99 ? smoothstep(.12, .0, abs(d - .8)) + step(d, .28) : smoothstep(1., .7, d) * (.25 + .6 * k); if (a < .01) discard; gl_FragColor = vec4(col, a); }' }));
  dots.frustumCulled = false; dots.visible = false; dots.renderOrder = 5; scene.add(dots);
  hiddenInMirror = [floor, dots];
}

// ---- screen size and quality: starts sharp, steps down only when the phone cannot keep up ----
const LEVELS = [{ px: 2, mirror: 1 }, { px: 1.6, mirror: 1 }, { px: 1.25, mirror: 1 }, { px: 1, mirror: 0 }, { px: 0.75, mirror: 0 }];
let level = 0;
function fit() {
  const w = innerWidth, h = innerHeight; renderer.setPixelRatio(Math.min(devicePixelRatio, LEVELS[level].px)); renderer.setSize(w, h, false);
  camera.aspect = w / h; mirror.on.value = LEVELS[level].mirror; if (dots) dots.material.uniforms.size.value = renderer.domElement.height * 1.1;
}
addEventListener('resize', fit);
let slow = 0, frames = 0;
function watchSpeed(dt) { // dt in seconds, real
  if (dt > 0.25) return; slow += dt; if (++frames < 90) return;
  const average = slow / frames; slow = frames = 0;
  if (average > 1 / 42 && level < LEVELS.length - 1) { level++; fit(); }
}

// ================= the match =================
let match = null, room = null, bot = null, code = null;
const me = () => match.seat;
const S = { phase: 'menu', t: 0, seen: 0, n: 0, clock: CLOCK, hold: null, steer: 0, grab: null, noise: 0, joy: 0, fly: null, time: 0, still: 0 };
const say = (el, text) => { if (el.textContent !== text) el.textContent = text; };
const tell = () => { if (!room) return; match.away = document.hidden; room.send(match.packet()); };

function begin() { // a new game, or one that goes on after a reload
  S.game = match.g; S.seen = match.log.length; menu(null); $('#hud').hidden = false; S.noise = S.joy = 0;
  navigator.wakeLock?.request('screen').catch(() => {});
  if (S.seen === 0) play('whistle', 0.35);
  next();
}
function next() {
  const log = match.log.slice(0, S.seen);
  if (match.winner(log) !== null) return finish();
  S.n = S.seen; S.phase = 'wipe'; S.t = 0; S.set = false; S.hold = null; S.steer = 0; S.clock = CLOCK; S.waved = 0; dots.visible = false; $('#meter').className = '';
  const mine = match.seatOf(S.n) === me(), w = $('#wipe'); w.style.setProperty('--c', TINT[match.seatOf(S.n)]);
  say(w.children[0], mine ? 'Your shot' : bot ? 'Computer' : 'Rival'); say(w.children[1], S.n >= ROUNDS * 2 ? 'Sudden death' : spotOf(S.n).name);
  w.classList.remove('go'); void w.offsetWidth; w.classList.add('go'); say($('#hint'), ''); board();
}
function setPlaces() { // the shooter on the line, the other one waiting beside the lane
  const s = match.seatOf(S.n), spot = spotOf(S.n);
  players[s].place(spot.x - 0.1, spot.z, Math.PI); players[1 - s].place(3.35, spot.z - 1.5, -Math.PI / 2 - 0.35);
  players.forEach((p, i) => p.update(0, i === s ? POSE.hold : POSE.watch, Infinity)); S.fly = null; S.joy = 0; S.camera = null; ball.visible = true;
}
function board() {
  const log = match.log.slice(0, S.seen), score = match.score(log), name = i => (i === me() ? 'You' : bot ? 'Computer' : 'Rival'), turn = match.seatOf(S.seen), over = match.winner(log) !== null;
  for (const i of [0, 1]) {
    const el = $('#s' + i); el.style.setProperty('--c', TINT[i]); say(el.children[0], name(i)); say(el.children[2], String(score[i])); el.classList.toggle('turn', i === turn && !over);
    const first = match.seatOf(0) === i ? 0 : 1, all = Math.max(ROUNDS, Math.ceil(S.seen / 2)), from = Math.max(0, all - 6); let h = '';
    for (let r = from; r < all; r++) { const t = log[r * 2 + first]; h += `<i class="${t ? (t.made ? 'in' : 'out') : ''} ${spotOf(r * 2).worth === 3 ? 'three' : ''}"></i>`; } el.children[1].innerHTML = h;
  }
  screens.draw(score, [0, 1].map(i => (i === me() ? 'YOU' : bot ? 'CPU' : 'RIVAL')), over ? 'FINAL' : S.seen >= ROUNDS * 2 ? 'SUDDEN DEATH' : `SHOT ${(S.seen >> 1) + 1} OF ${ROUNDS}`, TINT);
}
function call(big, small, kind) { const c = $('#call'); say(c.children[0], big); say(c.children[1], small); c.className = ''; void c.offsetWidth; c.className = 'on ' + kind; clearTimeout(S.callOff); S.callOff = setTimeout(() => { c.className = ''; }, 1500); }

function press() {
  if (S.phase === 'aim' && match.seatOf(S.n) === me() && S.hold === null) { S.hold = 0; match.hold = 1; tell(); say($('#hint'), ''); return true; }
  if ((S.phase === 'aim' || S.phase === 'wipe') && match.seatOf(S.n) !== me() && S.time - (S.lastNoise ?? 0) > 0.22) { // noise for the rival
    S.lastNoise = S.time; match.noise++; S.noise = Math.min(1, S.noise + 0.2); if (bot) bot.shaken = Math.min(1, bot.shaken + 0.12); if (Math.random() < 0.3) play('boo', 0.35, 0.95 + Math.random() * 0.1); play('crowd', 0.05); tell();
  }
}
function release() {
  if (S.hold === null || S.phase !== 'aim') return;
  const p = S.hold; S.hold = null; S.let = p; S.first = true;
  match.add(aim(), longOf(p)); tell(); fly();
  $('#meter').classList.add(Math.abs(p - BEST) <= BAND ? 'hit' : 'off');
  try { localStorage.setItem('hoopduel-learned', '1'); } catch {}
}
// where the throw points, metres right of the ring: a slow sway, worse with noise, that the finger corrects
function aim() {
  const t = S.time, calm = S.hold === null ? 1 : 1 - 0.55 * clamp(S.hold / 0.6);
  return clamp((Math.sin(t * 2.7) * 0.2 + Math.sin(t * 1.63 + 1) * 0.07) * calm + S.noise * (Math.sin(t * 8.3) * 0.1 + Math.sin(t * 13.1) * 0.05) + S.steer, -1.4, 1.4);
}

function fly() {
  const t = match.log[S.n], end = t.late ? null : outcome(shotOf(S.n, t));
  S.phase = 'fly'; S.t = 0; S.fly = { ...t, end, b: t.late ? null : shotOf(S.n, t), steps: 0, rest: 0, told: false, from: players[match.seatOf(S.n)].pose, lead: t.late ? 0 : 0.16, spin: 0 };
  dots.visible = false; say($('#hint'), ''); hush(false);
}
function tellResult() {
  const f = S.fly, s = match.seatOf(S.n), mine = s === me(); f.told = true; f.toldAt = S.t; S.seen = S.n + 1; board();
  if (f.late) { play('buzzer', 0.4); call('Too late', 'Twelve seconds to shoot', 'miss'); return; }
  if (f.made) {
    play('swish', f.end.clean ? 1 : 0.6); play('cheer', mine ? 0.85 : 0.55); S.joy = spotOf(S.n).worth === 3 ? 1 : 0.8;
    call(f.end.clean ? 'Swish' : f.long > 0.4 ? 'Bank shot' : 'Good', spotOf(S.n).worth === 3 ? '3 points' : '1 point', 'in'); if (mine) navigator.vibrate?.(40);
  } else { play('aww', mine ? 0.6 : 0.45); call('No good', Math.abs(f.side) > 0.14 ? (f.side > 0 ? 'Right of the ring' : 'Left of the ring') : f.long > 0.1 ? 'Too long' : 'Too short', 'miss'); }
}
function finish() {
  S.phase = 'over'; S.t = 0; S.camera = null; const w = match.winner(), won = w === me(), score = match.score(); say($('#hint'), ''); say($('#clock'), ''); $('#meter').className = '';
  board(); play('buzzer', 0.35); play('cheer', won ? 1 : 0.6); S.joy = won ? 1 : 0.5;
  players[w].place(0, 3.6, 0); players[1 - w].place(1.25, 2.7, -0.35); S.fly = null; ball.visible = false;
  say($('#result'), won ? 'You win' : bot ? 'The computer wins' : 'Your rival wins'); say($('#final'), `${score[me()]} : ${score[1 - me()]}`); say($('#endline'), ''); $('#again').disabled = false; say($('#again'), 'Play again');
  setTimeout(() => { if (S.phase === 'over') { menu('end'); $('#hud').hidden = true; } }, 1900);
}

// ---- the computer: about as good as a careful player, and it can be rattled ----
const bell = () => (Math.random() + Math.random() + Math.random() + Math.random() - 2) * 1.0; // about -1.2 .. 1.2
function botThinks(dt) {
  bot.shaken = Math.max(0, bot.shaken - dt * 0.12);
  if (match.seatOf(S.n) === me()) { if (S.hold === null && Math.random() < dt * 0.25) S.noise = Math.min(1, S.noise + 0.35); return; }
  if (S.phase !== 'aim') return;
  bot.wait -= dt; if (bot.wait < 0 && !match.them.hold) { match.them.hold = 1; bot.p = 0; bot.until = clamp(BEST + bell() * (0.055 + bot.shaken * 0.07), 0.5, 1.05); }
  if (match.them.hold && (bot.p += dt / HOLD) >= bot.until) { match.add(bell() * (0.13 + bot.shaken * 0.12), longOf(bot.p)); match.them.hold = 0; bot.wait = 1.6 + Math.random() * 1.8; }
}

// ================= every frame =================
const camAt = new V(0, 2, 12), camTo = new V(0, 2, 0), wantAt = new V(), wantTo = new V(), tmp = new V(); let camFov = 50;
function shotCamera(dt) {
  const tall = clamp((1.25 - camera.aspect) / 0.75), t = S.time; let fov = lerp(42, 62, tall), quick = 5;
  if (S.phase === 'menu') { const a = Math.sin(t * 0.16) * 0.35 + 0.12, r = lerp(5.4, 6.6, tall); wantAt.set(Math.sin(a) * r, 1.5 + tall * 0.15, 4.4 + Math.cos(a) * r - 1.2); wantTo.set(lerp(-1.4, 0, tall), lerp(1.45, 1.55, tall), 3.6); fov = lerp(40, 50, tall); }
  else if (S.phase === 'over') { const a = 0.25 + Math.sin(t * 0.25) * 0.25, r = lerp(4.4, 5.2, tall); wantAt.set(Math.sin(a) * r + 0.3, 1.35, 3.4 + Math.cos(a) * r); wantTo.set(0.45, 1.5, 3.2); fov = lerp(38, 50, tall); quick = 2.5; }
  else {
    const spot = spotOf(S.n), mine = match.seatOf(S.n) === me(), far = spot.z > 6, f = S.fly;
    if (mine) {
      wantAt.set(lerp(1.05, 0.62, tall), lerp(2.0, 2.1, tall), spot.z + lerp(2.7, 3.15, tall)); wantTo.set(lerp(0.15, 0.13, tall), lerp(2.35, 2.12, tall), 0); fov = lerp(44, 56, tall) - (far ? 6 : 0);
      if (S.hold !== null) wantAt.z -= clamp(S.hold) * 0.35;
      if (f?.b && S.t > f.lead) { const k = clamp((S.t - f.lead) / 0.9); wantAt.set(lerp(0.62, 0.5, k), lerp(2.1, 2.55, k), lerp(spot.z + 3, 3.0, k)); wantTo.set(f.b.x * 0.3, lerp(2.4, f.told ? 2.65 : 2.95, k), 0); quick = 3.2; }
    } else {
      wantAt.set(lerp(1.9, 1.15, tall), lerp(2.35, 2.5, tall), -2.7); wantTo.set(-0.05, lerp(1.75, 1.9, tall), spot.z); fov = lerp(40, 52, tall) - (far ? 8 : 0);
      if (f?.b && S.t > f.lead) { const k = clamp((S.t - f.lead - 0.15) / 0.8); wantTo.lerp(tmp.set(0, 2.85, 0.2), k); wantAt.lerp(tmp.set(1.7, 2.2, 2.9), k * k * (3 - 2 * k)); quick = 5.5; }
    }
  }
  if (!S.camera) { S.camera = true; camAt.copy(wantAt); camTo.copy(wantTo); camFov = fov; }
  const k = 1 - Math.exp(-quick * dt); camAt.lerp(wantAt, k); camTo.lerp(wantTo, k); camFov = lerp(camFov, fov, k);
  const shake = S.noise * 0.012 * (S.phase === 'aim' ? 1 : 0);
  camera.position.copy(camAt).add(tmp.set(Math.sin(t * 0.7) * 0.012 + Math.sin(t * 31) * shake, Math.sin(t * 0.9) * 0.01 + Math.sin(t * 37) * shake, 0)); camera.lookAt(camTo); camera.fov = camFov; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
}

const turnBall = new T.Quaternion(), axis = new V(1, 0, 0), ballWas = new V();
function playPhase(dt) {
  S.t += dt; const s = S.phase === 'menu' ? 0 : match.seatOf(S.n), shooter = players[s], other = players[1 - s];
  S.noise = Math.max(0, S.noise - dt * 0.35); S.joy = Math.max(0, S.joy - dt * 0.22);
  if (S.phase === 'menu') { players[0].update(dt, POSE.hold, 6); players[1].update(dt, POSE.watch, 6); players[0].ballAt(ball.position); return; }
  if (S.phase === 'over') { const w = match.winner() ?? 0; players[w].update(dt, mix(POSE.joy, { ...POSE.joy, hop: 0.16 }, Math.abs(Math.sin(S.time * 5)) * (S.t < 6 ? 1 : 0)), 12); players[1 - w].update(dt, S.t < 3 ? POSE.pity : POSE.watch, 5); return; }

  if (S.phase === 'wipe') {
    if (!S.set && S.t > 0.45) { S.set = true; setPlaces(); }
    if (S.t > 1.1) { S.phase = 'aim'; S.t = 0; const mine = s === me(); $('#meter').className = mine ? 'on' : ''; hush(mine); if (bot && !mine) bot.wait = 1.4 + Math.random() * 1.6; }
    if (!S.set) { if (S.fly) flight(dt); return; }
  }
  other.update(dt, S.fly?.told ? ((S.fly.made ? POSE.pity : POSE.watch)) : POSE.watch, 6);
  if (S.phase === 'wipe') { shooter.update(dt, POSE.hold, 8); shooter.ballAt(ball.position); return; }

  if (S.phase === 'aim') {
    const mine = s === me(), ready = bot || (match.linked(Date.now()) && !match.them.away);
    if (mine) {
      if (S.hold !== null) { S.hold += dt / HOLD; $('#meter .fill').style.transform = `scaleY(${clamp(S.hold)})`; if (S.hold > 1.08) { release(); return; } }
      else if (ready && (S.clock -= dt) <= 0) { match.add(null); tell(); fly(); return; }
      say($('#hint'), S.hold !== null ? '' : S.trouble ? S.trouble : S.learned ? (S.noise > 0.3 ? 'Your rival is making noise' : '') : 'Hold, slide to aim, let go in the green'); showAim();
    } else {
      if (ready && !match.them.hold) S.clock = Math.max(0, S.clock - dt); S.waved = match.them.hold ? S.waved + dt / HOLD : 0;
      say($('#hint'), S.trouble ? S.trouble : S.noise > 0.75 ? 'Loud!' : 'Tap fast to make noise');
    }
    const p = mine ? S.hold : match.them.hold ? Math.min(S.waved, 0.95) : null;
    const loop = S.t % 5.6, bouncing = p === null && loop < 2.4 && S.t > 0.3;
    if (p !== null) shooter.update(dt, windUp(p), 22); else shooter.update(dt, bouncing ? dribble(loop) : POSE.hold, bouncing ? 26 : 9);
    if (bouncing && (loop / 0.8) % 1 > 0.5 && Math.floor(loop / 0.8) !== S.bounced) { S.bounced = Math.floor(loop / 0.8); play('bounce', 0.4); } if (!bouncing) S.bounced = -1;
    ballWas.copy(ball.position); shooter.ballAt(ball.position); ball.quaternion.premultiply(turnBall.setFromAxisAngle(axis, (ball.position.y - ballWas.y) * (bouncing ? 3 : 1)));
    if (S.hold === null && match.log.length > S.n) fly();
    return;
  }
  flight(dt);
  if (S.fly.told && S.t - S.fly.toldAt > 1.55) next();
}
function flight(dt) {
  const f = S.fly, s = match.seatOf(S.n), shooter = players[s], jump = { ...POSE.let, hop: RELEASE.y * (1 - shooter.k) };
  if (f.late) { shooter.update(dt, POSE.pity, 5); if (!f.told) { tellResult(); f.b = { ...shotOf(S.n, { side: 0, long: 0 }), x: 0.35, y: 1, vx: 0.4, vy: 0, vz: 0.2 }; } }
  else if (S.t < f.lead) { const k = clamp(S.t / f.lead); shooter.update(dt, mix(f.from, jump, k * k * (3 - 2 * k)), Infinity); shooter.ballAt(ball.position); return; }
  else shooter.update(dt, f.told ? (f.made ? (S.t - f.toldAt > 0.25 ? POSE.joy : POSE.after) : S.t - f.toldAt > 0.3 ? POSE.pity : POSE.after) : POSE.after, f.told ? 7 : 11);
  // slow motion just as a good throw drops in
  const close = f.made && !f.told ? clamp(1 - (Math.hypot(f.b.x, f.b.y - HOOP.y, f.b.z) - 0.15) / 0.5) : 0;
  f.rest += dt * (1 - 0.6 * close); 
  while (f.rest >= STEP) {
    f.rest -= STEP; f.steps++; const hit = step(f.b);
    if (hit) {
      const v = clamp(hit.hard / 5); play(hit.what === 'floor' ? 'bounce' : hit.what, hit.what === 'floor' ? v * 0.7 : 0.25 + v * 0.75, 0.94 + Math.random() * 0.1);
      f.spin = hit.what === 'floor' ? -f.b.vz * 5 : f.spin * -0.4;
    }
    if (!f.told && (f.made ? f.steps > f.end.at : f.steps > 160 && f.b.vy < 0 && f.b.y < HOOP.y - 0.35)) tellResult();
  }
  if (f.steps < 5) f.spin = 11;
  ball.position.set(f.b.x, f.b.y, f.b.z); ball.quaternion.premultiply(turnBall.setFromAxisAngle(axis, f.spin * dt)); net.step(dt * (1 - 0.6 * close), f.b);
}
const GREEN = new T.Color(0.25, 1.5, 0.45), WHITE = new T.Color(1.3, 1.3, 1.3);
function showAim() {
  const x = aim(), b = shotOf(S.n, { side: x, long: 0 }), p = dots.geometry.attributes.position, flight = (spotOf(S.n).z - RELEASE.ahead) / Math.abs(b.vz);
  for (let i = 0; i < 30; i++) { const t = flight * (0.12 + 0.88 * i / 29); p.setXYZ(i, b.x + b.vx * t, b.y + b.vy * t - 4.905 * t * t, b.z + b.vz * t); } p.needsUpdate = true;
  dots.material.uniforms.col.value.copy(Math.abs(x) < 0.11 ? GREEN : WHITE); dots.visible = true;
}

let last = performance.now();
function frame(nowMs) {
  requestAnimationFrame(frame);
  const real = (nowMs - last) / 1000, dt = clamp(real, 0, 0.05); last = nowMs; S.time += dt; watchSpeed(real);
  if (match) {
    const c = match.takeCheers(); if (c) { S.noise = Math.min(1, S.noise + c * 0.16); if (Math.random() < 0.5) play('boo', 0.4, 0.95 + Math.random() * 0.1); }
    if (bot) botThinks(dt); else online();
  }
  playPhase(dt); shotCamera(dt); if (!S.fly) net.step(dt, null);
  if (S.phase === 'aim') { const left = Math.ceil(S.clock); say($('#clock'), String(left)); $('#clock').classList.toggle('low', left <= 4); hoop.clock(left); } else if (S.phase !== 'fly') say($('#clock'), '');
  const u = stands.crowd; u.time.value = S.time; u.joy.value = lerp(u.joy.value, S.joy, 1 - Math.exp(-7 * dt)); u.noise.value = S.noise; screens.scroll(dt);
  if (LEVELS[level].mirror) mirror.render(renderer, scene, camera, hiddenInMirror);
  renderer.render(scene, camera);
}

// ================= two phones =================
const keep = { get() { try { return JSON.parse(sessionStorage.getItem('hoopduel')) ?? {}; } catch { return {}; } }, set(o) { try { sessionStorage.setItem('hoopduel', JSON.stringify(o)); } catch {} } };
const linkOf = c => `${location.origin}${location.pathname}?r=${c}`;
let beat = null;
function enterRoom(c, seat) {
  leave(false); const old = keep.get(), mine = old.code === c && old.seat === seat ? old : { code: c, seat, id: newCode() + newCode(), peer: null };
  code = c; match = new Match(mine); bot = null; keep.set(mine); history.replaceState(null, '', `?r=${c}`);
  const here = match; // a room that was left can still deliver a last message
  room = openRoom(c, seat, m => {
    if (match !== here) return;
    const before = match.log.length + match.g * 1000;
    if (!match.hear(m, Date.now())) return void (match.seat === 0 && tellSoon());
    if (match.peer !== keep.get().peer) keep.set({ ...keep.get(), peer: match.peer });
    if (match.log.length + match.g * 1000 !== before) tellSoon();
  }, () => tell());
  beat = setInterval(tell, 900); S.phase = 'menu'; S.game = -1;
}
let soon = 0; function tellSoon() { if (soon) return; soon = setTimeout(() => { soon = 0; if (match) tell(); }, 60); }
function leave(bye = true) {
  clearInterval(beat); if (room) { if (bye) room.send({ ...match.packet(), bye: true }); const r = room; room = null; setTimeout(() => r.close(), bye ? 400 : 0); }
  match = null; bot = null; code = null; S.trouble = ''; $('#hud').hidden = true; S.phase = 'menu'; S.fly = null; S.camera = null; S.joy = S.noise = 0; if (dots) { dots.visible = false; ball.visible = true; poseForMenu(); screens.draw(null); } hush(false);
}
function online() { // called every frame: what the connection means for the screen
  const now = Date.now(), linked = match.linked(now);
  if (linked && S.game !== match.g && (S.game === -1 || S.phase === 'over')) return begin();
  if (S.phase === 'aim' && match.log.length - S.seen > 1) { S.seen = match.log.length; return next(); }
  const line = !room.online ? 'Connecting' : match.full ? 'Two people are already playing here. Ask your friend for a new link.' : match.seat === 0 ? 'Waiting for your friend to open the link' : 'Connected. Waiting for your friend\'s phone';
  if (S.game === -1) { say($('#line'), line); say($('#joinline'), S.joined ? line : ''); return; }
  if (S.phase === 'over') { say($('#endline'), match.left ? 'Your friend has left' : !linked ? 'Your friend\'s phone is quiet' : match.them.again > match.g && match.again <= match.g ? 'Your friend wants to play again' : match.again > match.g ? 'Waiting for your friend' : ''); return; }
  S.trouble = !(match.left || !linked || match.them.away) ? '' : match.left ? 'Your friend has left the match' : !room.online ? 'Connection lost, trying again' : 'Waiting for your friend to come back';
}
addEventListener('visibilitychange', () => { if (match && room) { if (!document.hidden) room.wake(); if (document.hidden && S.hold !== null) { S.hold = null; match.hold = 0; } tell(); } });
addEventListener('pagehide', () => { if (match && room) { match.away = true; room.send(match.packet()); } });
addEventListener('pageshow', () => { if (match && room) { room.wake(); tell(); } });

// ================= menus =================
function menu(which) { $('#menu').hidden = !which; for (const s of $('#menu').children) s.hidden = s.id !== which; }
function poseForMenu() { players[0].place(-0.5, 3.7, 0.12); players[1].place(0.55, 3.45, -0.12); players[0].update(0, POSE.hold, Infinity); players[1].update(0, POSE.watch, Infinity); }
function invite() { const q = qrcode(0, 'M'); q.addData(linkOf(code)); q.make(); $('#qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); say($('#mycode'), code); say($('#copy'), 'Copy the link'); $('#share').hidden = !navigator.share; $('#copy').classList.toggle('plain', !!navigator.share); menu('invite'); }
$('#friend').onclick = () => { unlock(); enterRoom(newCode(), 0); invite(); };
$('#share').onclick = () => navigator.share({ title: 'Hoop Duel', text: 'Free-throw duel, you and me:', url: linkOf(code) }).catch(() => {});
$('#copy').onclick = async () => { try { await navigator.clipboard.writeText(linkOf(code)); say($('#copy'), 'Copied'); } catch { prompt('Copy this link', linkOf(code)); } };
$('#solo').onclick = () => { unlock(); leave(false); match = new Match({ seat: 0, id: 'me' }); match.g = Math.random() < 0.5 ? 0 : 1; bot = { wait: 2, shaken: 0, p: 0 }; begin(); };
$('#enter').onsubmit = e => { e.preventDefault(); const c = readCode($('#code').value); if (!c) { $('#code').value = ''; $('#code').placeholder = '6 letters'; $('#code').focus(); return; } $('#code').blur(); unlock(); S.joined = true; enterRoom(c, 1); $('#accept').hidden = true; menu('join'); };
$('#accept').onclick = () => { unlock(); S.joined = true; $('#accept').hidden = true; enterRoom(code, 1); };
$('#again').onclick = () => { unlock(); if (bot) { match.restart(match.g + 1); match.them.hold = 0; return begin(); } match.askAgain(); $('#again').disabled = true; tell(); };
for (const b of [...document.querySelectorAll('.back'), $('#quit')]) b.onclick = () => { leave(); history.replaceState(null, '', location.pathname); keep.set({}); menu('home'); };
let on = true; try { on = localStorage.getItem('hoopduel-sound') !== 'off'; } catch {}
const showSound = () => { $('#sound').setAttribute('aria-pressed', on); mute(!on); }; showSound();
$('#sound').onclick = () => { on = !on; showSound(); try { localStorage.setItem('hoopduel-sound', on ? 'on' : 'off'); } catch {} unlock(); };

canvas.addEventListener('pointerdown', e => { unlock(); if (S.grab !== null && S.hold !== null) return; if (press()) { S.grab = e.pointerId; S.x = e.clientX; try { canvas.setPointerCapture(e.pointerId); } catch {} } });
canvas.addEventListener('pointermove', e => { if (e.pointerId !== S.grab || S.hold === null) return; S.steer = clamp(S.steer + (e.clientX - S.x) / Math.min(innerWidth, 520) * 1.5, -0.9, 0.9); S.x = e.clientX; });
canvas.addEventListener('pointerup', e => { if (e.pointerId === S.grab) { S.grab = null; release(); } });
canvas.addEventListener('pointercancel', e => { if (e.pointerId === S.grab) { S.grab = null; S.hold = null; if (match) { match.hold = 0; tell(); } $('#meter .fill').style.transform = ''; } });
addEventListener('keydown', e => { if (e.code !== 'Space' || e.repeat || !match || !$('#menu').hidden || e.target.tagName === 'BUTTON') { if (S.hold !== null && e.key.startsWith('Arrow')) S.steer += e.key === 'ArrowLeft' ? -0.05 : e.key === 'ArrowRight' ? 0.05 : 0; return; } e.preventDefault(); press(); });
addEventListener('keyup', e => { if (e.code === 'Space' && S.grab === null) release(); });
addEventListener('contextmenu', e => e.preventDefault());

// ================= start =================
Object.assign($('#meter .good').style, { bottom: `${(BEST - BAND) * 100}%`, height: `${BAND * 200}%` }); $('#meter .mark').style.bottom = `${BEST * 100}%`;
try { S.learned = localStorage.getItem('hoopduel-learned') === '1'; } catch {}
try {
  await build(); fit(); poseForMenu(); screens.draw(null); await renderer.compileAsync(scene, camera);
  const asked = readCode(new URLSearchParams(location.search).get('r')), old = keep.get();
  if (asked && old.code === asked) { enterRoom(asked, old.seat); if (old.seat === 0) invite(); else { S.joined = true; $('#accept').hidden = true; menu('join'); } }
  else if (asked) { code = asked; menu('join'); }
  else menu('home');
  requestAnimationFrame(t => { last = t; frame(t); setTimeout(() => $('#load').classList.add('done'), 120); });
} catch (e) { console.error(e); say($('#load span'), 'The game could not start on this phone. Try the newest Chrome or Safari.'); }
if (location.hostname === 'localhost') window.game = { S, renderer, scene, camera, press, release, get match() { return match; }, get bot() { return bot; }, get level() { return level; }, get room() { return room; } }; // for testing at home
