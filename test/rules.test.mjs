// node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { outcome } from '../shot.js';
import { makeThrow, shotOf, winnerOf, scoreOf, spotOf, turnOf, readLog, packLog } from '../rules.js';

const hit = { made: true }, miss = { made: false };

test('a perfect throw drops clean from both spots', () => {
  for (const n of [0, 8]) assert.deepEqual({ ...outcome(shotOf(n, { side: 0, long: 0 })), at: 0 }, { made: true, clean: true, at: 0 });
});

test('small mistakes still go in, big ones never do', () => {
  for (const n of [0, 8]) {
    for (const [s, l] of [[0.04, 0], [-0.04, 0], [0, 0.05], [0, -0.04]]) assert.ok(makeThrow(n, s, l).made, `${n} ${s} ${l}`);
    for (const [s, l] of [[0.6, 0], [-0.6, 0], [0, -0.7], [0.5, 0.9]]) assert.ok(!makeThrow(n, s, l).made, `${n} ${s} ${l}`);
  }
});

test('left and right mistakes are mirror images', () => {
  for (let s = 0.05; s < 0.6; s += 0.05) assert.equal(makeThrow(0, s, 0.02).made, makeThrow(0, -s, 0.02).made, `side ${s}`);
});

test('turns, spots and points', () => {
  assert.deepEqual([0, 1, 2, 3].map(turnOf), [0, 1, 0, 1]);
  assert.equal(spotOf(7).worth, 1);
  assert.equal(spotOf(8).worth, 3);
  assert.equal(spotOf(9).worth, 3);
  assert.equal(spotOf(10).worth, 1);
  assert.deepEqual(scoreOf([hit, miss, hit, hit, hit, hit, hit, hit, miss, hit]), [4, 6]);
});

test('the winner is known as soon as nobody can catch up', () => {
  const eight = [hit, miss, hit, miss, hit, miss, hit, miss]; // 4 : 0, three points each to play for
  assert.equal(winnerOf(eight), 0);
  const close = [hit, miss, hit, miss, hit, miss, hit, hit]; // 4 : 1
  assert.equal(winnerOf(close), null);
  assert.equal(winnerOf([...close, miss]), null);
  assert.equal(winnerOf([...close, miss, miss]), 0);
  assert.equal(winnerOf([...close, miss, hit]), null); // 4 : 4
  assert.equal(winnerOf([...close, miss, hit, hit]), null); // the second player still answers
  assert.equal(winnerOf([...close, miss, hit, hit, miss]), 0);
  assert.equal(winnerOf([...close, miss, hit, hit, hit]), null);
});

test('a list survives the trip to the other phone', () => {
  const log = [makeThrow(0, 0.02, 0.01), makeThrow(1, 0.3, -0.2), { late: true, made: false }];
  assert.deepEqual(readLog(JSON.parse(JSON.stringify(packLog(log)))), log);
});

test('nonsense from the other side is refused', () => {
  for (const bad of [null, 'x', {}, [[1]], [[0, 'a']], [[99, 0]], [null], Array(300).fill(0)]) assert.equal(readLog(bad), null);
  const over = Array(8).fill(0).map((_, i) => (i % 2 ? 0 : [0, 0]));
  assert.equal(readLog([...over, 0]), null); // nobody throws after the end
});
