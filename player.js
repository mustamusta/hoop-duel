// A player on the court. Nothing is pre-animated: every frame a pose (where hands, hips and head should be) is turned
// into joint angles, so the hands are always really on the ball.
// Inside this file: metres, y = up, z = the way the player faces, +x = the player's LEFT.
import { Vector3 as V, Quaternion as Q, Matrix4, Group, CanvasTexture, SRGBColorSpace, RepeatWrapping, DoubleSide, MeshStandardMaterial, MathUtils } from 'three';

const X = new V(1, 0, 0), Z = new V(0, 0, 1), BACK_BEND = ['spine_01', 'spine_02', 'spine_03'];
const lerp = MathUtils.lerp;

// ---- poses: numbers and [x, y, z] lists, so any two can be mixed ----
// hr/hl wrist, fr/fl where the fingers point, pr/pl where the palm faces, er/el where the elbow points
const STAND = {
  drop: 0.02, lean: 0.02, turn: 0, hop: 0, heel: 0, wide: 0.17, step: 0.05, look: 0, ball: [-0.3, 0.8, 0.3],
  hr: [-0.33, 0.9, 0.08], fr: [0, -1, 0.2], pr: [1, 0, 0], er: [-0.5, 0, -1], hl: [0.33, 0.9, 0.08], fl: [0, -1, 0.2], pl: [-1, 0, 0], el: [0.5, 0, -1],
};
const pose = o => ({ ...STAND, ...o });
const holding = ([x, y, z], o) => pose({ // both hands on the ball
  ball: [x, y, z], hr: [x - 0.135, y - 0.05, z - 0.115], fr: [0.12, 0.45, 0.9], pr: [1, 0, 0.35], er: [-0.8, -0.5, -0.5],
  hl: [x + 0.135, y - 0.05, z - 0.115], fl: [-0.12, 0.45, 0.9], pl: [-1, 0, 0.35], el: [0.8, -0.5, -0.5], ...o });
export const POSE = {
  stand: STAND,
  hold: holding([-0.03, 1.16, 0.36], { drop: 0.04, look: 0.25 }),
  dip: holding([-0.06, 0.98, 0.34], { drop: 0.17, lean: 0.2, look: 0.3 }),
  set: pose({ drop: 0.05, lean: 0.03, look: 0.3, heel: 0.02, ball: [-0.1, 1.93, 0.25],
    hr: [-0.12, 1.79, 0.15], fr: [-0.05, 0.75, -0.55], pr: [0.05, 0.6, 0.78], er: [-0.15, -0.7, 1], hl: [0.055, 1.86, 0.19], fl: [-0.1, 0.95, 0.25], pl: [-1, 0, 0.1], el: [0.6, -0.6, 0.5] }),
  let: pose({ drop: -0.01, lean: 0.03, look: 0.3, heel: 0.09, ball: [-0.1, 2.42, 0.42],
    hr: [-0.11, 2.25, 0.32], fr: [0, 1, 0.12], pr: [0, -0.1, 1], er: [-0.15, -0.7, 1], hl: [0.12, 2.0, 0.27], fl: [0, 0.97, 0.2], pl: [-1, 0, 0.1], el: [0.6, -0.6, 0.5] }),
  after: pose({ drop: 0.0, lean: 0.05, look: 0.25, heel: 0.05,
    hr: [-0.12, 2.16, 0.4], fr: [0.02, -0.5, 0.86], pr: [0, -0.86, -0.5], er: [-0.2, -0.7, 1], hl: [0.2, 1.75, 0.3], fl: [0, 0.9, 0.4], pl: [-1, 0, 0.1], el: [0.7, -0.6, 0.4] }),
  watch: pose({ drop: 0.03, hr: [-0.21, 1.03, 0.02], fr: [0.45, -0.75, 0.45], pr: [1, 0.3, -0.5], er: [-1, 0, -0.3], hl: [0.21, 1.03, 0.02], fl: [-0.45, -0.75, 0.45], pl: [-1, 0.3, -0.5], el: [1, 0, -0.3] }),
  joy: pose({ drop: 0.02, lean: -0.05, look: 0.2, heel: 0.05, hr: [-0.34, 2.02, 0.12], fr: [0, 1, 0.1], pr: [0.2, 0, 1], er: [-1, 0, -0.2], hl: [0.34, 2.02, 0.12], fl: [0, 1, 0.1], pl: [-0.2, 0, 1], el: [1, 0, -0.2] }),
  pity: pose({ drop: 0.05, lean: 0.1, look: -0.35, hr: [-0.13, 1.8, 0.05], fr: [0.7, 0.5, -0.4], pr: [0.5, -0.5, -0.6], er: [-1, 0.1, 0.4], hl: [0.13, 1.8, 0.05], fl: [-0.7, 0.5, -0.4], pl: [-0.5, -0.5, -0.6], el: [1, 0.1, 0.4] }),
};
export function mix(a, b, t) {
  const o = {};
  for (const k in a) o[k] = Array.isArray(a[k]) ? [lerp(a[k][0], b[k][0], t), lerp(a[k][1], b[k][1], t), lerp(a[k][2], b[k][2], t)] : lerp(a[k], b[k], t);
  return o;
}
const ease = t => t * t * (3 - 2 * t), unit = t => Math.max(0, Math.min(1, t));

// Bouncing the ball at the line. t in seconds; the ball is on the floor once every 0.8 s.
export function dribble(t) {
  const u = (t / 0.8) % 1, h = 4 * (u - 0.5) ** 2, y = 0.12 + 0.72 * (1 - (1 - h) * (1 - h)) ** 0.9, hand = Math.max(y, 0.62);
  return pose({ drop: 0.07, lean: 0.12, look: 0.05, ball: [-0.36, y, 0.32], hr: [-0.36, hand + 0.16, 0.2], fr: [0, -0.25, 1], pr: [0, -1, -0.2], er: [-0.7, 0, -1], hl: [0.32, 1.0, 0.25], fl: [-0.1, -0.2, 1], pl: [-0.7, -0.7, 0], el: [0.7, 0, -1] });
}
// While the finger is down: p runs 0..1 along the meter. The ball reaches the forehead just before the green part.
export function windUp(p) {
  if (p < 0.12) return mix(POSE.hold, POSE.hold, 0);
  if (p < 0.42) return mix(POSE.hold, POSE.dip, ease((p - 0.12) / 0.3));
  if (p < 0.74) return mix(POSE.dip, POSE.set, ease((p - 0.42) / 0.32));
  return mix(POSE.set, pose({ ...POSE.set, drop: 0, heel: 0.07 }), unit((p - 0.74) / 0.3));
}

const tmp = new V(), tq = new Q(), tm = new Matrix4();
const basis = (f, n) => { // a turn that has fingers along f and palm along n
  const y = f.clone().normalize(), z = n.clone().addScaledVector(y, -n.dot(y)).normalize();
  return new Q().setFromRotationMatrix(tm.makeBasis(new V().crossVectors(y, z), y, z));
};

export class Player {
  constructor(gltf, kit, cloth) {
    this.group = new Group(); this.model = gltf.scene; this.group.add(this.model);
    this.model.updateMatrixWorld(true);
    this.bones = {}; this.order = [];
    this.model.traverse(o => {
      if (o.isBone) {
        const p = new V(), q = new Q(); o.matrixWorld.decompose(p, q, new V());
        const b = { o, up: this.bones[o.parent.name], q0: q, p0: p, d: new Q(), p: p.clone(), q: q.clone() };
        if (!b.up) { b.base = new Q(); o.parent.matrixWorld.decompose(new V(), b.base, new V()); }
        this.bones[o.name] = b; this.order.push(b);
      }
    });
    const B = this.bones, at = n => B[n].p0;
    this.k = at('upperarm_l').y / 1.5649;                     // poses are written for the taller player
    this.hipBase = new Matrix4().copy(B.pelvis.o.parent.matrixWorld).invert();
    for (const s of ['_l', '_r']) {
      const across = at('index_01' + s).clone().sub(at('pinky_01' + s)), f = at('middle_01' + s).clone().sub(at('hand' + s));
      const palm = s === '_l' ? new V().crossVectors(f, across) : new V().crossVectors(across, f);
      B['hand' + s].rest = basis(f, palm).invert();
      const len = (a, b) => at(a + s).distanceTo(at(b + s));
      B['hand' + s].arm = [len('upperarm', 'lowerarm'), len('lowerarm', 'hand')]; B['foot' + s].leg = [len('thigh', 'calf'), len('calf', 'foot')];
      // relaxed, slightly bent fingers: once is enough, they simply follow the hand
      const bend = new V().crossVectors(f, palm).normalize();
      for (const [name, a] of [['index', 0.16], ['middle', 0.2], ['ring', 0.24], ['pinky', 0.28]]) for (const j of ['_01', '_02', '_03']) {
        const b = B[name + j + s]; if (!b) continue;
        b.o.quaternion.copy(b.up.q0).invert().multiply(tq.setFromAxisAngle(bend, a)).multiply(b.q0); b.still = true;
        b.d.setFromAxisAngle(bend, a);
      }
    }
    this.pose = pose({}); this.time = Math.random() * 9;
    this.dress(kit, cloth);
  }

  dress(kit, cloth) {
    const weave = cloth.clone(); weave.wrapS = weave.wrapT = RepeatWrapping; weave.repeat.set(9, 9); weave.needsUpdate = true;
    this.model.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true; o.frustumCulled = false;
      const m = o.material, n = m.name.split('.')[0];
      if (n === 'jersey' || n === 'shorts') {
        o.material = new MeshStandardMaterial({ name: n, map: kitPicture(n, kit), normalMap: weave, roughness: 0.78, side: DoubleSide, alphaTest: n === 'jersey' ? 0.5 : 0 });
        o.material.normalScale.set(0.7, 0.7);
      } else {
        m.metalness = 0;
        if (n === 'skin') { m.roughness = 0.52; m.envMapIntensity = 0.9; }
        if (n === 'eyes') { m.roughness = 0.12; m.color.setScalar(0.72); }
        if (n === 'shoes') m.roughness = 0.55;
        if (['hair', 'brows', 'lashes', 'eyes'].includes(n)) { m.transparent = false; m.depthWrite = true; m.alphaTest = n === 'hair' ? 0.35 : 0.3; if (n !== 'eyes') { m.roughness = 0.75; m.side = DoubleSide; } if (n !== 'hair') o.castShadow = false; }
      }
    });
  }

  place(x, z, facing) { this.group.position.set(x, 0, z); this.group.rotation.y = facing; }
  // where the ball is when it is in the hands, in the world
  ballAt(out) { const [x, y, z] = this.pose.ball; return this.group.localToWorld(out.set(x, y * lerp(1, this.k, unit((y - 0.12) / 0.8)), z)); }

  // Moves towards `target`; quick = how fast (per second), Infinity = at once.
  update(dt, target, quick = 10) {
    this.time += dt;
    this.pose = quick === Infinity ? mix(target, target, 0) : mix(this.pose, target, 1 - Math.exp(-quick * dt));
    this.solve();
  }

  aim(name, child, dir) { // turn a bone so that it points along dir, with as little twist as possible
    const b = this.bones[name], r = tmp.copy(this.bones[child].p0).sub(b.p0).normalize().applyQuaternion(b.up.d);
    b.d.setFromUnitVectors(r, dir).multiply(b.up.d);
  }
  settle(b) { // position and local turn of a bone from its parent
    if (b.up) b.p.copy(b.p0).sub(b.up.p0).applyQuaternion(b.up.d).add(b.up.p);
  }
  limb(from, to, l1, l2, pole) { // where the elbow or knee goes; `to` is pulled in when it is out of reach
    const d = to.clone().sub(from), far = Math.min(d.length(), l1 + l2 - 0.003); d.normalize();
    const a = (l1 * l1 - l2 * l2 + far * far) / (2 * far), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    const side = pole.addScaledVector(d, -pole.dot(d)).normalize();
    return [from.clone().addScaledVector(d, a).addScaledVector(side, h), to.copy(from).addScaledVector(d, far)];
  }

  solve() {
    const B = this.bones, P = this.pose, k = this.k, v = a => new V(a[0], a[1] * k, a[2]), breath = Math.sin(this.time * 1.9);
    this.group.position.y = P.hop;
    const hips = B.pelvis; B.Root.d.identity();
    hips.d.setFromAxisAngle(X, P.lean * 0.55);
    hips.p.copy(hips.p0).add(tmp.set(0, -P.drop + P.heel * 0.9 + breath * 0.002, -P.drop * 0.28 - P.lean * 0.12));
    hips.o.position.copy(hips.p).applyMatrix4(this.hipBase);
    let up = hips;
    for (const n of BACK_BEND) { const b = B[n]; this.settle(b); b.d.setFromAxisAngle(X, P.lean * 0.4 + breath * 0.004).multiply(up.d); tq.setFromAxisAngle(new V(0, 1, 0), P.turn / 3); b.d.premultiply(tq); up = b; }
    for (const n of ['neck_01', 'head']) { const b = B[n]; this.settle(b); b.d.setFromAxisAngle(X, -P.look * (n === 'head' ? 1 : 0.4)); b.d.premultiply(tq.setFromAxisAngle(new V(0, 1, 0), P.turn * 0.6)); }
    for (const [s, m] of [['_l', 1], ['_r', -1]]) {
      const left = m > 0, hand = B['hand' + s], coll = B['clavicle' + s], arm = B['upperarm' + s], fore = B['lowerarm' + s];
      // arm
      const to = v(left ? P.hl : P.hr);
      this.settle(coll);
      coll.d.setFromAxisAngle(Z, m * 0.42 * unit((to.y - arm.p0.y + 0.1) / 0.6)).multiply(coll.up.d);
      this.settle(arm);
      const [elbow] = this.limb(arm.p, to, ...hand.arm, new V(...(left ? P.el : P.er)));
      this.aim('upperarm' + s, 'lowerarm' + s, elbow.clone().sub(arm.p).normalize());
      this.settle(fore); const along = to.clone().sub(elbow).normalize(); this.aim('lowerarm' + s, 'hand' + s, along);
      this.settle(hand); hand.d.copy(basis(new V(...(left ? P.fl : P.fr)), new V(...(left ? P.pl : P.pr)))).multiply(hand.rest);
      // the forearm shares the twist of the hand
      const rel = hand.d.clone().multiply(fore.d.clone().invert()), w = rel.x * along.x + rel.y * along.y + rel.z * along.z;
      let ang = 2 * Math.atan2(w, rel.w); if (ang > Math.PI) ang -= 2 * Math.PI; if (ang < -Math.PI) ang += 2 * Math.PI;
      fore.d.premultiply(tq.setFromAxisAngle(along, ang * 0.55));
      arm.d.premultiply(tq.setFromAxisAngle(elbow.sub(arm.p).normalize(), ang * 0.18));
      // leg
      const thigh = B['thigh' + s], calf = B['calf' + s], foot = B['foot' + s], toe = B['ball' + s];
      this.settle(thigh);
      const ground = new V(m * P.wide, foot.p0.y, foot.p0.z + (left ? -P.step : P.step)), toes = toe.p0.clone().sub(foot.p0).add(ground);
      const ankle = ground.add(tmp.set(0, P.heel, P.heel * 0.45));
      const [knee] = this.limb(thigh.p, ankle, ...foot.leg, new V(m * 0.22, 0, 1));
      this.aim('thigh' + s, 'calf' + s, knee.clone().sub(thigh.p).normalize());
      this.settle(calf); this.aim('calf' + s, 'foot' + s, ankle.clone().sub(knee).normalize());
      this.settle(foot); foot.d.setFromUnitVectors(tmp.copy(toe.p0).sub(foot.p0).normalize(), toes.sub(ankle).normalize());
      toe.d.identity();
    }
    for (const b of this.order) {
      if (b.still) continue;
      if (b.up) { b.o.quaternion.copy(b.up.d).multiply(b.up.q0).invert().multiply(tq.copy(b.d).multiply(b.q0)); }
      else b.o.quaternion.copy(b.base).invert().multiply(tq.copy(b.d).multiply(b.q0));
    }
  }
}

// ---- jersey and shorts are drawn here: front on the left half, back on the right half, 1.44 m from edge to edge ----
function kitPicture(part, k) {
  const S = 1024, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  const m = S / 1.44, px = (x, half) => S * (half ? 0.75 : 0.25) + x * 0.98 * m * (half ? -1 : 1), py = y => S - (y - k.low) * m;
  g.fillStyle = k.main; g.fillRect(0, 0, S, S);
  const hem = k.waist - 0.15, sh = k.shoulder, nk = k.neck;
  for (const half of [0, 1]) {
    const X_ = x => px(x, half);
    for (const s of [-1, 1]) { // dark side panels with a thin edge
      const [x1, y1, x2, y2] = part === 'shorts' ? [0.15, k.waist + 0.1, 0.185, k.knee] : [0.15, sh - 0.12, 0.128, hem - 0.05];
      g.fillStyle = k.dark; g.beginPath(); g.moveTo(X_(s * x1), py(y1)); g.lineTo(X_(s * 0.36), py(y1)); g.lineTo(X_(s * 0.36), py(y2)); g.lineTo(X_(s * x2), py(y2)); g.fill();
      g.strokeStyle = k.trim; g.lineWidth = 0.012 * m; g.beginPath(); g.moveTo(X_(s * x1), py(y1)); g.lineTo(X_(s * x2), py(y2)); g.stroke();
    }
    if (part === 'shorts') { g.fillStyle = k.trim; g.fillRect(half * S / 2, py(k.knee + 0.075), S / 2, 0.012 * m); g.fillStyle = k.dark; g.fillRect(half * S / 2, py(k.knee + 0.06), S / 2, 0.04 * m); continue; }
    g.fillStyle = k.trim; g.fillRect(half * S / 2, py(hem + 0.03), S / 2, 0.01 * m);
    // words and number
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    const word = (t, y, h, w) => { g.font = `900 ${h * m}px "Arial Narrow", "Roboto Condensed", Impact, sans-serif`; g.save(); g.translate(X_(0), py(y)); g.scale(Math.min(1, w * m / g.measureText(t).width), 1); g.strokeStyle = k.dark; g.lineWidth = h * m * 0.12; g.strokeText(t, 0, 0); g.fillStyle = k.ink; g.fillText(t, 0, 0); g.restore(); };
    if (half) { word(k.word, sh - 0.095, 0.055, 0.24); word(k.number, sh - 0.25, 0.23, 0.26); } else { word(k.word, sh - 0.15, 0.07, 0.22); word(k.number, sh - 0.28, 0.16, 0.2); }
    // neck and arm holes, first the coloured edge, then the cut itself
    const holes = grow => {
      g.beginPath(); const d = half ? 0.045 : 0.075, w = 0.088 + grow;
      g.moveTo(X_(-w), py(nk + 0.2)); g.lineTo(X_(-w), py(sh + 0.05)); g.bezierCurveTo(X_(-w), py(sh - d - grow), X_(w), py(sh - d - grow), X_(w), py(sh + 0.05)); g.lineTo(X_(w), py(nk + 0.2)); g.closePath(); g.fill();
      for (const s of [-1, 1]) { g.beginPath(); g.moveTo(X_(s * 0.35), py(nk + 0.1)); g.lineTo(X_(s * (0.146 - grow)), py(nk + 0.1)); g.lineTo(X_(s * (0.148 - grow)), py(sh + 0.02)); g.bezierCurveTo(X_(s * (0.15 - grow)), py(sh - 0.09), X_(s * (0.155 - grow)), py(sh - 0.15 - grow), X_(s * 0.35), py(sh - 0.17 - grow)); g.closePath(); g.fill(); }
    };
    g.save(); g.beginPath(); g.rect(half * S / 2, 0, S / 2, S); g.clip();
    g.fillStyle = k.trim; holes(0.014); g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; holes(0); g.restore();
  }
  const t = new CanvasTexture(c); t.flipY = false; t.colorSpace = SRGBColorSpace; t.anisotropy = 4;
  return t;
}
