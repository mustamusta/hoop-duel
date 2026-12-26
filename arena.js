// Everything that stands around the players: floor, stands, fans, screens, lamps, hoops and nets.
import * as T from 'three';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';
import { HOOP, BOARD, BALL_R } from './shot.js';

const MID = 12.72;                         // z of the half-way line
const EDGE = { x: 9.7, near: -4.6, far: MID * 2 + 4.6 };   // where the stands begin

const box = (w, h, d, x, y, z, rx = 0) => { const g = new T.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); return g.translate(x, y, z); };

// ---------- floor ----------
export function makeFloor(tex, mirror) {
  for (const t of [tex.wood, tex.wood_n, tex.wood_r]) { t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; }
  const mat = new T.MeshStandardMaterial({ map: tex.wood, normalMap: tex.wood_n, roughnessMap: tex.wood_r, roughness: 0.62, envMapIntensity: 0.25 });
  mat.normalScale.set(0.35, 0.35);
  mat.onBeforeCompile = s => {
    s.uniforms.tMirror = { value: mirror.texture }; s.uniforms.mirrorAt = { value: mirror.matrix }; s.uniforms.mirrorOn = mirror.on;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSpot; varying vec4 vMirror; uniform mat4 mirrorAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = (modelMatrix * vec4(position, 1.)).xyz; vMirror = mirrorAt * vec4(vSpot, 1.);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vSpot; varying vec4 vMirror; uniform sampler2D tMirror; uniform float mirrorOn;
      float ink(float d) { float w = fwidth(d) * .75; return 1. - smoothstep(.025 - w, .025 + w, abs(d)); }
      float fill(float d) { float w = fwidth(d) * .75; return 1. - smoothstep(-w, w, d); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      vec2 c = vec2(abs(vSpot.x), ${MID} - abs(vSpot.z - ${MID}));   // both halves are the same
      float lane = max(c.x - 2.44, max(c.y - 4.19, -1.6 - c.y));
      float outside = max(c.x - 7.62, -1.6 - c.y);
      float ring = length(c - vec2(0., 4.19)) - 1.83;
      diffuseColor.rgb = pow(diffuseColor.rgb, vec3(1.12)) * vec3(1.32, 1.12, .92);
      vec3 grain = vec3(.25 + 2.1 * diffuseColor.g);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.24, .016, .022) * grain, fill(lane) * .95);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.012, .022, .055) * grain, fill(-outside));
      float l = fill(outside - .025) * max(ink(outside), max(ink(lane), ink(ring)));
      float arc = c.y > 2.75 ? length(c) - 7.24 : c.x - 6.70;
      l = max(l, ink(arc) * fill(outside));
      l = max(l, ink(c.y - ${MID}) * fill(outside)); l = max(l, ink(length(c - vec2(0., ${MID})) - 1.83));
      l = max(l, ink(length(c) - 1.22) * step(0., c.y));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86, .86, .82), l * .95);`)
      .replace('#include <opaque_fragment>', `
      if (mirrorOn > .5) {
        vec2 at = vMirror.xy / vMirror.w + (normal.xz - (viewMatrix * vec4(0., 1., 0., 0.)).xz) * .035;
        float blur = 1.4 + roughnessFactor * 2.2;
        vec3 m = textureLod(tMirror, at, blur).rgb * .6 + textureLod(tMirror, at, blur + 1.5).rgb * .4;
        float f = .055 + .6 * pow(1. - clamp(dot(normalize(vViewPosition), normal), 0., 1.), 4.);
        outgoingLight = outgoingLight * (1. - f * .5) + m * f;
      }
      #include <opaque_fragment>`);
  };
  const g = new T.PlaneGeometry(2 * EDGE.x + 1, EDGE.far - EDGE.near + 1).rotateX(-Math.PI / 2).translate(0, 0, MID);
  const uv = g.attributes.uv, p = g.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getZ(i) / 2.6, p.getX(i) / 2.6); // boards run along the court
  const mesh = new T.Mesh(g, mat); mesh.receiveShadow = true;
  return mesh;
}

// What the shiny floor shows: the scene seen from under the floor, small and soft.
export class Mirror {
  constructor(size) {
    this.target = new T.WebGLRenderTarget(size, size, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter });
    this.texture = this.target.texture; this.matrix = new T.Matrix4(); this.on = { value: 1 }; this.cam = new T.PerspectiveCamera();
  }
  render(renderer, scene, camera, hidden) {
    const c = this.cam, e = camera.matrixWorld.elements, dir = new T.Vector3(-e[8], e[9], -e[10]), up = new T.Vector3(e[4], -e[5], e[6]);
    c.position.set(e[12], -e[13], e[14]); c.up.copy(up).negate(); c.lookAt(dir.add(c.position)); c.projectionMatrix.copy(camera.projectionMatrix); c.projectionMatrixInverse.copy(camera.projectionMatrixInverse); c.updateMatrixWorld();
    this.matrix.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    const auto = renderer.shadowMap.autoUpdate, tone = renderer.toneMapping; renderer.shadowMap.autoUpdate = false; renderer.toneMapping = T.NoToneMapping;
    const was = hidden.map(o => o.visible); for (const o of hidden) o.visible = false;
    renderer.setRenderTarget(this.target); renderer.clear(); renderer.render(scene, c); renderer.setRenderTarget(null);
    hidden.forEach((o, i) => { o.visible = was[i]; });
    renderer.shadowMap.autoUpdate = auto; renderer.toneMapping = tone;
  }
}

// ---------- stands and fans ----------
export function makeStands(sheet) {
  const group = new T.Group(), steps = [], seats = [], fans = [];
  const sides = [ // a side: where its front middle is, which way is back, how long it is
    { x: 0, z: EDGE.near, bx: 0, bz: -1, long: 2 * EDGE.x }, { x: 0, z: EDGE.far, bx: 0, bz: 1, long: 2 * EDGE.x },
    { x: -EDGE.x, z: MID, bx: -1, bz: 0, long: EDGE.far - EDGE.near }, { x: EDGE.x, z: MID, bx: 1, bz: 0, long: EDGE.far - EDGE.near }];
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const s of sides) for (let r = 0; r < 17; r++) {
    const gap = r > 9 ? 1.9 : 0, back = 0.75 + r * 0.86 + gap, y = 0.35 + r * 0.4 + (r > 9 ? 1.5 : 0), long = s.long + back * 1.5;
    const across = s.bx !== 0;
    steps.push(box(across ? 0.9 : long, y, across ? long : 0.9, s.x + s.bx * back, y / 2, s.z + s.bz * back));
    if (r === 10) steps.push(box(across ? 0.3 : long, y + 1.5, across ? long : 0.3, s.x + s.bx * (back - 0.75), (y + 1.5) / 2 - 0.3, s.z + s.bz * (back - 0.75)));
    for (let a = -long / 2 + 0.4; a < long / 2 - 0.3; a += 0.58) {
      if (Math.abs(((a + 400) % 7.4) - 3.7) < 0.55) continue; // stairs
      const x = s.x + s.bx * back + (across ? 0 : a), z = s.z + s.bz * back + (across ? a : 0);
      seats.push([x + s.bx * 0.24, y, z + s.bz * 0.24, across]);
      if (rnd() < 0.9) fans.push(x - s.bx * 0.02, y, z - s.bz * 0.02, Math.floor(rnd() * 12), rnd(), 0.72 + rnd() * 0.4 - r * 0.018);
    }
  }
  const concrete = new T.Mesh(mergeGeometries(steps), new T.MeshStandardMaterial({ color: 0x15171d, roughness: 0.95, envMapIntensity: 0.3 })); group.add(concrete);
  const chairs = new T.InstancedMesh(box(0.5, 0.85, 0.07, 0, 0.45, 0), new T.MeshStandardMaterial({ color: 0x2a0d12, roughness: 0.7, envMapIntensity: 0.4 }), seats.length), m = new T.Matrix4();
  seats.forEach(([x, y, z, across], i) => { m.makeRotationY(across ? Math.PI / 2 : 0).setPosition(x, y, z); chairs.setMatrixAt(i, m); }); group.add(chairs);

  const g = new T.InstancedBufferGeometry(), q = new T.PlaneGeometry(1.26, 2.4).translate(0, 1.16, 0); g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv);
  const data = new T.InstancedInterleavedBuffer(new Float32Array(fans), 6);
  g.setAttribute('at', new T.InterleavedBufferAttribute(data, 3, 0)); g.setAttribute('who', new T.InterleavedBufferAttribute(data, 3, 3)); g.instanceCount = fans.length / 6;
  sheet.generateMipmaps = true; sheet.minFilter = T.LinearMipmapLinearFilter; sheet.anisotropy = 4;
  const u = { sheet: { value: sheet }, time: { value: 0 }, joy: { value: 0 }, noise: { value: 0 }, flash: { value: 0 } };
  const people = new T.Mesh(g, new T.ShaderMaterial({ uniforms: u, side: T.DoubleSide,
    vertexShader: `attribute vec3 at, who; uniform float time, joy, noise; varying vec2 vUv; varying float vLit;
      void main() {
        float s = who.y, up = step(s, joy * 1.15), loud = step(fract(s * 7.3), noise);
        float pose = 0., beat = time * (5. + 3. * s) + s * 40.;
        if (loud > .5) pose = sin(beat * 1.6) > 0. ? 3. : 1.;
        if (up > .5) pose = sin(beat) > -.3 ? 3. : 2.;
        if (pose < .5 && fract(s * 13.7 + floor(time * .23 + s * 9.) * .37) < .12) pose = 1.;
        float hop = up * abs(sin(beat)) * .16 + loud * abs(sin(beat * 1.6)) * .06;
        vec3 to = cameraPosition - at; vec2 d = normalize(to.xz);
        vec3 right = vec3(d.y, 0., -d.x);
        vec3 p = at + right * (position.x + sin(time * (.6 + s) + s * 30.) * .02) + vec3(0., position.y + hop, 0.);
        vUv = vec2((who.x + uv.x) / 12., (3. - pose + uv.y) / 4.); vLit = who.z;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: `uniform sampler2D sheet; varying vec2 vUv; varying float vLit;
      void main() { vec4 c = texture2D(sheet, vUv); if (c.a < .45) discard; gl_FragColor = vec4(c.rgb * vLit * vec3(.40, .42, .50), 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }` })); people.frustumCulled = false; group.add(people);
  return { group, crowd: u };
}

// ---------- screens ----------
export function makeScreens() {
  const group = new T.Group(), c = document.createElement('canvas'); c.width = 2048; c.height = 64; const g = c.getContext('2d');
  g.fillStyle = '#05070d'; g.fillRect(0, 0, 2048, 64); g.textBaseline = 'middle'; g.font = '900 44px "Arial Narrow", "Roboto Condensed", Impact, sans-serif';
  [['HOOP DUEL', '#fff'], ['ONE ON ONE', '#ff3b30'], ['FIVE SHOTS', '#fff'], ['MAKE SOME NOISE', '#4d8dff']].forEach(([t, col], i) => { g.fillStyle = col; g.textAlign = 'center'; g.fillText(t, 256 + i * 512, 34); g.fillStyle = '#ffb02e'; g.fillRect(i * 512 - 14, 28, 28, 8); });
  const strip = new T.CanvasTexture(c); strip.colorSpace = T.SRGBColorSpace; strip.wrapS = T.RepeatWrapping; strip.anisotropy = 8;
  const glow = new T.MeshBasicMaterial({ map: strip, color: new T.Color(1.5, 1.5, 1.5) });
  const dark = new T.MeshStandardMaterial({ color: 0x08090c, roughness: 0.6 });
  const board = (w, h, x, y, z, turn) => {
    const p = new T.PlaneGeometry(w, h), uv = p.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * w / (h * 32));
    const m = new T.Mesh(p, glow); m.position.set(x, y, z); m.rotation.y = turn; group.add(m);
  };
  for (const [h, y, out] of [[0.75, 0.45, 0], [0.7, 5.3, 9.9]]) {
    const L = EDGE.far - EDGE.near + 2 * out, W = 2 * (EDGE.x + out);
    board(W, h, 0, y, EDGE.near - out + 0.05, 0); board(W, h, 0, y, EDGE.far + out - 0.05, Math.PI);
    board(L, h, -EDGE.x - out + 0.05, y, MID, Math.PI / 2); board(L, h, EDGE.x + out - 0.05, y, MID, -Math.PI / 2);
  }
  // the big screens: one behind the hoop, one behind the shooter, showing the score
  const s = document.createElement('canvas'); s.width = 1024; s.height = 512; const big = new T.CanvasTexture(s); big.colorSpace = T.SRGBColorSpace;
  const face = new T.MeshBasicMaterial({ map: big, color: new T.Color(1.25, 1.25, 1.25) });
  for (const [z, turn] of [[-17.5, 0], [MID * 2 + 14, Math.PI]]) {
    const m = new T.Mesh(new T.PlaneGeometry(8.4, 4.2), face); m.position.set(0, 9.9, z); m.rotation.y = turn; group.add(m);
    const b = new T.Mesh(box(8.8, 4.6, 0.4, 0, 9.9, z - Math.cos(turn) * 0.25), dark); group.add(b);
  }
  const draw = (score, names, line, tint) => { // without a score the screens are off
    const g = s.getContext('2d'); g.fillStyle = '#05070d'; g.fillRect(0, 0, 1024, 512); big.needsUpdate = true; if (!score) return; g.textAlign = 'center'; g.textBaseline = 'middle';
    names.forEach((n, i) => {
      const x = i ? 768 : 256; g.fillStyle = tint[i]; g.fillRect(i * 512 + 14, 14, 484, 92); g.fillStyle = '#fff'; g.font = '900 66px "Arial Narrow", "Roboto Condensed", sans-serif'; g.fillText(n, x, 64);
      g.font = '900 290px "Arial Narrow", "Roboto Condensed", sans-serif'; g.fillText(score[i], x, 258);
    });
    g.fillStyle = '#ffb02e'; g.font = '800 62px "Arial Narrow", "Roboto Condensed", sans-serif'; g.fillText(line, 512, 456); big.needsUpdate = true;
  };
  return { group, draw, scroll: dt => { strip.offset.x += dt * 0.012; } };
}

// ---------- roof and lamps ----------
export function makeRoof() {
  const group = new T.Group(), H = 15.5;
  const roof = new T.Mesh(new T.PlaneGeometry(70, 80).rotateX(Math.PI / 2).translate(0, 19, MID), new T.MeshBasicMaterial({ color: 0x030407 })); group.add(roof);
  const walls = new T.Mesh(new T.BoxGeometry(56, 24, 66).translate(0, 10, MID), new T.MeshBasicMaterial({ color: 0x05060b, side: T.BackSide })); group.add(walls);
  const bars = [], lamps = [];
  for (const x of [-8, 8]) { bars.push(box(0.35, 0.35, 44, x, H + 0.5, MID)); }
  for (let z = -7; z <= 33; z += 5) { bars.push(box(30, 0.22, 0.22, 0, H + 0.6, z)); for (const x of [-8, -7, 7, 8]) lamps.push([x, H, z]); }
  group.add(new T.Mesh(mergeGeometries(bars), new T.MeshBasicMaterial({ color: 0x0b0d12 })));
  const lamp = new T.InstancedMesh(new T.BoxGeometry(0.62, 0.12, 0.62), new T.MeshBasicMaterial({ color: new T.Color(9, 8.8, 8.2) }), lamps.length), m = new T.Matrix4();
  lamps.forEach((p, i) => { m.makeTranslation(...p); lamp.setMatrixAt(i, m); }); group.add(lamp);
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,248,232,.9)'); r.addColorStop(0.12, 'rgba(255,244,225,.32)'); r.addColorStop(0.45, 'rgba(190,210,255,.07)'); r.addColorStop(1, 'rgba(160,190,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  const pos = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(lamps.flat(), 3));
  group.add(new T.Points(pos, new T.PointsMaterial({ map: new T.CanvasTexture(c), size: 6.5, transparent: true, depthWrite: false, blending: T.AdditiveBlending, color: 0xfff2dd, opacity: 0.8 })));
  return group;
}

// ---------- hoop ----------
export function makeHoop() {
  const group = new T.Group(), steel = new T.MeshStandardMaterial({ color: 0x20242c, roughness: 0.45, metalness: 0.6 });
  const pad = new T.MeshStandardMaterial({ color: 0x5c0a10, roughness: 0.55 }), white = new T.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.5 });
  const add = (geo, mat, shadow = true) => { const m = new T.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = true; group.add(m); return m; };
  const { z, half, low, high, thick } = BOARD, midY = (low + high) / 2, tall = high - low, zc = z - thick / 2;
  const glass = add(new T.BoxGeometry(half * 2, tall, thick).translate(0, midY, zc), new T.MeshStandardMaterial({ color: 0xbfd8e6, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.13, envMapIntensity: 2.2, depthWrite: false }), false); glass.renderOrder = 3;
  const w = 0.05, frame = (hw, y0, y1, zz, d) => [box(2 * hw, w, d, 0, y0 + w / 2, zz), box(2 * hw, w, d, 0, y1 - w / 2, zz), box(w, y1 - y0, d, -hw + w / 2, (y0 + y1) / 2, zz), box(w, y1 - y0, d, hw - w / 2, (y0 + y1) / 2, zz)];
  add(mergeGeometries([...frame(half, low, high, zc, thick + 0.004), ...frame(0.305, HOOP.y + 0.02, HOOP.y + 0.475, z - 0.001, 0.006)]), white);
  add(mergeGeometries([box(half * 2 + 0.05, 0.09, 0.09, 0, low - 0.02, zc), box(0.07, 0.42, 0.08, -half - 0.01, low + 0.17, zc), box(0.07, 0.42, 0.08, half + 0.01, low + 0.17, zc)]), pad);
  // ring, its plate and the little hooks for the net
  const orange = new T.MeshStandardMaterial({ color: 0xe8400c, roughness: 0.35, metalness: 0.35 }), hooks = [];
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; hooks.push(new T.TorusGeometry(0.011, 0.0028, 5, 8).rotateY(-a).translate(Math.cos(a) * HOOP.r, HOOP.y - 0.016, Math.sin(a) * HOOP.r)); }
  add(mergeGeometries([new T.TorusGeometry(HOOP.r, HOOP.tube, 10, 48).rotateX(Math.PI / 2).translate(0, HOOP.y, 0), box(0.18, 0.012, -z - HOOP.r + 0.02, 0, HOOP.y - 0.004, (z - HOOP.r) / 2), box(0.17, 0.14, 0.02, 0, HOOP.y - 0.06, z + 0.012),
    box(0.012, 0.09, 0.13, -0.07, HOOP.y - 0.05, z + 0.07), box(0.012, 0.09, 0.13, 0.07, HOOP.y - 0.05, z + 0.07), ...hooks]), orange);
  // arm and base
  const beam = (x1, y1, z1, x2, y2, z2, t) => { const a = new T.Vector3(x1, y1, z1), b = new T.Vector3(x2, y2, z2), d = b.clone().sub(a), g = new T.BoxGeometry(t, d.length(), t); g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize())); a.add(b).multiplyScalar(0.5); return g.translate(a.x, a.y, a.z); };
  const back = z - thick;
  add(mergeGeometries([beam(0, 3.25, back - 0.12, 0, 2.0, -3.1, 0.17), beam(0, 3.7, back - 0.1, 0, 2.6, -3.35, 0.09), beam(-0.6, 3.75, back - 0.02, 0, 3.35, back - 0.4, 0.05), beam(0.6, 3.75, back - 0.02, 0, 3.35, back - 0.4, 0.05), beam(-0.6, 3.05, back - 0.02, 0, 3.2, back - 0.4, 0.05), beam(0.6, 3.05, back - 0.02, 0, 3.2, back - 0.4, 0.05), box(0.4, 0.7, 0.06, 0, 3.3, back - 0.05)]), steel);
  add(mergeGeometries([box(0.42, 2.1, 0.36, 0, 1.5, -3.2), box(1.1, 0.62, 1.7, 0, 0.36, -3.75)]), pad);
  // shot clock
  const c = document.createElement('canvas'); c.width = 256; c.height = 160; const digits = new T.CanvasTexture(c); digits.colorSpace = T.SRGBColorSpace;
  add(box(0.62, 0.4, 0.12, 0, high + 0.3, zc - 0.05), steel);
  for (const [dz, turn] of [[0.075, 0], [-0.075, Math.PI]]) { const m = add(new T.PlaneGeometry(0.56, 0.35), new T.MeshBasicMaterial({ map: digits, color: new T.Color(1.6, 1.6, 1.6) }), false); m.position.set(0, high + 0.3, zc - 0.05 + dz); m.rotation.y = turn; m.receiveShadow = false; }
  let shown = null;
  const clock = n => {
    if (n === shown) return; shown = n; const g = c.getContext('2d'); g.fillStyle = '#080406'; g.fillRect(0, 0, 256, 160); g.fillStyle = '#ff2a1a';
    const on = ['1110111', '0010010', '1011101', '1011011', '0111010', '1101011', '1101111', '1010010', '1111111', '1111011'], t = 17;
    String(n).padStart(2, ' ').split('').forEach((d, i) => { if (d === ' ') return; const x = 34 + i * 102, y = 18, W = 82, H = 124, k = on[+d], b = (a, X, Y, w, h) => a === '1' && g.fillRect(X, Y, w, h);
      b(k[0], x + 6, y, W - 12, t); b(k[1], x, y + 6, t, H / 2 - 9); b(k[2], x + W - t, y + 6, t, H / 2 - 9); b(k[3], x + 6, y + H / 2 - t / 2, W - 12, t); b(k[4], x, y + H / 2 + 3, t, H / 2 - 9); b(k[5], x + W - t, y + H / 2 + 3, t, H / 2 - 9); b(k[6], x + 6, y + H - t, W - 12, t); });
    digits.needsUpdate = true;
  };
  clock(12);
  return { group, clock };
}

// ---------- net: a mesh of little ropes that the ball really pushes ----------
export class Net {
  constructor() {
    const N = this.N = 12, R = this.R = 7; this.p = []; this.links = [];
    for (let j = 0; j < R; j++) for (let i = 0; i < N; i++) {
      const a = (i + (j % 2) / 2) / N * Math.PI * 2, t = j / (R - 1), r = HOOP.r * (1 - 0.40 * Math.pow(t, 0.75)), y = HOOP.y - 0.025 - t * 0.43;
      this.p.push({ x: Math.cos(a) * r, y, z: Math.sin(a) * r, ox: 0, oy: 0, oz: 0, fixed: j === 0 });
    }
    for (const n of this.p) { n.ox = n.x; n.oy = n.y; n.oz = n.z; n.hx = n.x; n.hy = n.y; n.hz = n.z; }
    for (let j = 0; j < R - 1; j++) for (let i = 0; i < N; i++) {
      const a = j * N + i, below = (j + 1) * N, o = j % 2 ? [i, (i + 1) % N] : [(i + N - 1) % N, i];
      for (const k of o) this.links.push([this.p[a], this.p[below + k]]);
    }
    for (let i = 0; i < N; i++) this.links.push([this.p[(R - 1) * N + i], this.p[(R - 1) * N + (i + 1) % N], true]);
    for (const l of this.links) l[3] = Math.hypot(l[0].x - l[1].x, l[0].y - l[1].y, l[0].z - l[1].z);
    this.mesh = new T.InstancedMesh(new T.CylinderGeometry(0.0042, 0.0042, 1, 5, 1, true), new T.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.8, emissive: 0x2a2a2a }), this.links.length);
    this.mesh.castShadow = true; this.mesh.frustumCulled = false; this.calm = 0; this.draw();
  }
  step(dt, ball) {
    const near = ball && Math.hypot(ball.x, ball.z) < 0.5 && Math.abs(ball.y - HOOP.y + 0.2) < 0.6;
    if (near) this.calm = 0; else if ((this.calm += dt) > 4) return;
    const h = Math.min(dt, 1 / 30) / 3;
    for (let s = 0; s < 3; s++) {
      for (const n of this.p) {
        if (n.fixed) continue;
        const vx = (n.x - n.ox) * 0.985, vy = (n.y - n.oy) * 0.985, vz = (n.z - n.oz) * 0.985; n.ox = n.x; n.oy = n.y; n.oz = n.z;
        n.x += vx + (n.hx - n.x) * 60 * h * h; n.y += vy - 6 * h * h + (n.hy - n.y) * 60 * h * h; n.z += vz + (n.hz - n.z) * 60 * h * h;
        if (near) { const dx = n.x - ball.x, dy = n.y - ball.y, dz = n.z - ball.z, d = Math.hypot(dx, dy, dz), r = BALL_R + 0.006; if (d < r && d > 1e-5) { const k = (r - d) / d; n.x += dx * k; n.y += dy * k * 0.5; n.z += dz * k; } }
      }
      for (let it = 0; it < 4; it++) for (const [a, b, hoop, len] of this.links) {
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz) || 1e-6; if (d < len * (hoop ? 0.9 : 0.97)) continue;
        const most = hoop ? len * 1.45 : len; if (d < most) continue;
        const k = (d - most) / d * (a.fixed ? 1 : 0.5); if (!a.fixed) { a.x += dx * k; a.y += dy * k; a.z += dz * k; } b.x -= dx * k; b.y -= dy * k; b.z -= dz * k;
      }
    }
    this.draw();
  }
  draw() {
    const m = new T.Matrix4(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0), d = new T.Vector3(), at = new T.Vector3(), s = new T.Vector3(1, 1, 1);
    this.links.forEach(([a, b], i) => { d.set(b.x - a.x, b.y - a.y, b.z - a.z); s.y = d.length(); q.setFromUnitVectors(up, d.divideScalar(s.y || 1)); at.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); this.mesh.setMatrixAt(i, m.compose(at, q, s)); });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// Bright panels that skin, glass and the ball reflect.
export function makeGlow(renderer) {
  const s = new T.Scene(), panel = (x, y, z, w, h, l, col = 0xffffff) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(col).multiplyScalar(l), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  s.add(new T.Mesh(new T.SphereGeometry(20, 16, 12), new T.ShaderMaterial({ side: T.BackSide, vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying float h; void main(){ gl_FragColor = vec4(mix(vec3(.20,.12,.07), vec3(.05,.06,.10), smoothstep(-.35, .15, h)), 1.); }' })));
  for (const x of [-6, 6]) for (const z of [-8, -2, 4, 10]) panel(x, 9, z, 2.6, 2.6, 13, 0xfff3e0);
  for (const a of [0.4, 1.9, 3.5, 5.1]) panel(Math.cos(a) * 14, 1.5, Math.sin(a) * 14, 7, 1.2, 1.6, a > 3 ? 0x6fa0ff : 0xff7a5c);
  const p = new T.PMREMGenerator(renderer), t = p.fromScene(s, 0.03).texture; p.dispose(); return t;
}
