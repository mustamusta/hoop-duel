import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../match.js';
const pair = () => [new Match({ seat: 0, id: 'host' }), new Match({ seat: 1, id: 'guest' })];
const talk = (a, b, now = 0) => { b.hear(JSON.parse(JSON.stringify(a.packet())), now); a.hear(JSON.parse(JSON.stringify(b.packet())), now); b.hear(JSON.parse(JSON.stringify(a.packet())), now); };

test('two phones find each other and play a whole match, even with lost messages', () => {
  const [a, b] = pair(); talk(a, b); assert.ok(a.linked(1) && b.linked(1));
  for (let i = 0; i < 60 && a.winner() === null; i++) {
    const me = [a, b][a.turn], other = [a, b][1 - a.turn]; me.add(me === a ? 0 : 0.5, 0.07);
    me.packet(); me.packet(); // lost
    talk(me, other); talk(b, a); assert.deepEqual(a.log, b.log);
  }
  assert.equal(a.winner(), 0); assert.equal(b.winner(), 0); assert.ok(a.score()[0] > a.score()[1]);
});
test('a rematch needs both, and the other player starts', () => {
  const [a, b] = pair(); talk(a, b);
  while (a.winner() === null) { const me = [a, b][a.turn]; me.add(me === a ? 0 : 0.5, 0.07); talk(a, b); talk(b, a); }
  a.askAgain(); talk(a, b); assert.equal(b.g, 0); b.askAgain(); assert.equal(b.g, 1); talk(b, a);
  assert.equal(a.g, 1); assert.equal(a.log.length, 0); assert.equal(a.turn, 1); assert.equal(b.turn, 1);
  b.add(0, 0.07); talk(a, b); assert.deepEqual(a.score(), [0, 1]); assert.deepEqual(b.score(), [0, 1]);
});
test('a phone that reloads gets the match back', () => {
  let [a, b] = pair(); talk(a, b); a.add(0, 0.07); talk(a, b); b.add(0, 0.07); talk(a, b);
  a = new Match({ seat: 0, id: 'host', peer: 'guest' }); talk(a, b, 5); assert.equal(a.log.length, 2);
  b = new Match({ seat: 1, id: 'guest' }); talk(a, b, 6); assert.equal(b.log.length, 2);
});
test('a third visitor is told the room is full, and gets the seat only when it is free', () => {
  const [a, b] = pair(); talk(a, b, 0); const c = new Match({ seat: 1, id: 'third' });
  talk(a, c, 1000); assert.ok(c.full); assert.equal(a.peer, 'guest'); assert.ok(!c.linked(1000));
  talk(a, c, 30000); talk(a, c, 30001); assert.ok(!c.full); assert.equal(a.peer, 'third');
});
test('nonsense from the network changes nothing', () => {
  const [a, b] = pair(); talk(a, b); a.add(0, 0.07);
  for (const bad of [{}, { log: 'x' }, { g: 'a', log: [] }, { g: 0, log: [[9, 9], [0, 0]] }, { g: 5e9, log: [] }, { g: 0, log: [null, null] }]) a.hear({ id: 'guest', ...bad }, 1);
  assert.equal(a.g, 0); assert.equal(a.log.length, 1);
});
test('noise is counted once', () => {
  const [a, b] = pair(); talk(a, b); b.noise = 3; talk(a, b); talk(a, b); assert.equal(a.takeCheers(), 3); assert.equal(a.takeCheers(), 0);
});
