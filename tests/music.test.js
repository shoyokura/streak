import test from 'node:test';
import assert from 'node:assert/strict';
import { points, pickPoint } from '../public/assets/music.js';

const track = (count, d = 10) => ({ count, durations: Array(count).fill(d) });

test('starting points fall every 3 minutes, from each track\'s own length', () => {
  // The live 64-minute track: 386 pieces of ~10 s → 0:00, 3:00 … 63:00.
  const p = points(track(386));
  assert.equal(p.length, 22);
  assert.deepEqual(p.slice(0, 4), [0, 18, 36, 54]);
  assert.equal(p.at(-1), 378);
  // A future upload with other piece lengths still lands on 3-minute marks.
  assert.deepEqual(points(track(100, 6)), [0, 30, 60, 90]);
  // No start in the last ~30 s; a short song only starts at the beginning.
  assert.deepEqual(points(track(37)), [0, 18]);
  assert.deepEqual(points(track(10)), [0]);
  // Older manifests without durations count 10 s pieces.
  assert.deepEqual(points({ count: 40 }), [0, 18, 36]);
});

test('a pick avoids the given points while any other is left', () => {
  const man = track(386);
  const all = points(man);
  for (let i = 0; i < 200; i++) {
    const at = pickPoint(man, [18, 36]);
    assert.ok(all.includes(at) && at !== 18 && at !== 36);
  }
  assert.equal(pickPoint(track(10), [0]), 0); // nothing else to choose
});
