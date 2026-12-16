import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = { window: {} };
vm.runInNewContext(readFileSync(new URL('../public/assets/hicons.js', import.meta.url), 'utf8'), ctx);
const H = ctx.window.HICONS;

test('the server accepts exactly the icons the page can draw', () => {
  const src = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  const list = JSON.parse(src.match(/const HABIT_ICONS = (\[[^\]]*\])/)[1].replace(/'/g, '"'));
  assert.deepEqual([...list].sort(), [...H.list].sort());
});

test('each habit shows a line icon: chosen, made with one, or guessed', () => {
  assert.equal(H.key({ name: 'typing', icon: '💧', look: 'code' }), 'code');   // chosen in Settings
  assert.equal(H.key({ name: 'Anything', icon: 'guitar' }), 'guitar');        // made with an icon
  assert.equal(H.key({ name: 'typing', icon: '💧' }), 'keyboard');            // the name beats a loose emoji
  assert.equal(H.key({ name: 'Dsa', icon: '📖' }), 'code');
  assert.equal(H.key({ name: 'Medition', icon: '🧘' }), 'lotus');
  assert.equal(H.key({ name: 'spoke', icon: '🥗' }), 'mic');
  assert.equal(H.key({ name: 'Zzz', icon: '🛌' }), 'moon');                  // then the emoji
  assert.equal(H.key({ name: 'Zzz', icon: '🏋️' }), 'dumbbell');             // emoji with a variation mark
  assert.equal(H.key({ name: 'Xyz', icon: '✦' }), 'target');                // then a neutral mark
  for (const n of ['Repeat', 'Start', 'Using AI', 'Bread']) assert.equal(H.guess(n), '', n); // no false matches
  assert.match(H.of({ name: 'Gym', icon: '' }), /^<svg viewBox="0 0 24 24" aria-hidden="true">.+<\/svg>$/);
});
