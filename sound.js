const NAMES = ['swish', 'rim', 'board', 'bounce', 'cheer', 'aww', 'boo', 'crowd', 'buzzer', 'whistle'];
let ctx, out, hum, muted = false;
const files = {}, ready = {};
export const loadSounds = () => Promise.all(NAMES.map(async n => { try { files[n] = await (await fetch(`sounds/${n}.mp3`)).arrayBuffer(); } catch {} }));

// Phones only allow sound after a touch.
export async function unlock() {
  if (ctx) return void ctx.resume();
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  out = ctx.createGain(); out.gain.value = muted ? 0 : 1; out.connect(ctx.destination);
  await Promise.all(NAMES.map(async n => { try { ready[n] = await ctx.decodeAudioData(files[n].slice(0)); } catch {} }));
  if (ready.crowd) {
    const s = ctx.createBufferSource(); hum = ctx.createGain(); hum.gain.value = 0.22;
    s.buffer = ready.crowd; s.loop = true; s.connect(hum).connect(out); s.start();
  }
}
export function play(name, volume = 1, speed = 1) {
  if (!ready[name] || ctx.state !== 'running') return;
  const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = ready[name]; s.playbackRate.value = speed; g.gain.value = volume;
  s.connect(g).connect(out); s.start();
}
export const hush = quiet => hum?.gain.setTargetAtTime(quiet ? 0.1 : 0.22, ctx.currentTime, 0.4);
export function mute(on) { muted = on; if (out) out.gain.value = on ? 0 : 1; }
addEventListener('visibilitychange', () => { if (ctx) document.hidden ? ctx.suspend() : ctx.resume(); });
