import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = { window: {} };
vm.runInNewContext(readFileSync(new URL('../public/assets/events.js', import.meta.url), 'utf8'), ctx);
const E = ctx.window.SHOYO_EV;
const ist = (s) => Date.parse(s + '+05:30');

test('an IST date (and optional time) becomes the right moment', () => {
  assert.equal(E.at('2027-03-15'), ist('2027-03-15T00:00:00'));
  assert.equal(E.at('2027-03-15', '09:30'), ist('2027-03-15T09:30:00'));
  assert.equal(E.at('2027-03-15', 'bad'), ist('2027-03-15T00:00:00'));
});

test('days are counted by India calendar days, then a live clock in the last 24 hours', () => {
  const e = { at: ist('2027-03-15T00:00:00'), created: ist('2027-01-01T12:00:00') };
  assert.deepEqual(pick(E.status(e, ist('2027-01-31T23:59:00'))), { kind: 'days', text: '43 days' });
  assert.deepEqual(pick(E.status(e, ist('2027-03-13T08:00:00'))), { kind: 'days', text: '2 days' });
  assert.deepEqual(pick(E.status(e, ist('2027-03-13T23:59:59'))), { kind: 'days', text: '2 days' });
  assert.deepEqual(pick(E.status(e, ist('2027-03-14T00:00:00'))), { kind: 'days', text: 'Tomorrow' }); // exactly 24 h
  assert.deepEqual(pick(E.status(e, ist('2027-03-14T00:00:01'))), { kind: 'clock', text: '23:59:59' });
  assert.deepEqual(pick(E.status(e, ist('2027-03-14T18:47:30'))), { kind: 'clock', text: '05:12:30' });
  // The day itself, from the moment until midnight, then past.
  assert.deepEqual(pick(E.status(e, ist('2027-03-15T00:00:00'))), { kind: 'today', text: 'Today' });
  assert.deepEqual(pick(E.status(e, ist('2027-03-15T23:59:59'))), { kind: 'today', text: 'Today' });
  assert.equal(E.status(e, ist('2027-03-16T00:00:00')).kind, 'past');
  // An evening event the next calendar day: under 24 h away is a clock, not "Tomorrow".
  const ev = { at: ist('2027-03-15T21:00:00'), created: ist('2027-03-01T00:00:00') };
  assert.deepEqual(pick(E.status(ev, ist('2027-03-14T22:00:00'))), { kind: 'clock', text: '23:00:00' });
  assert.deepEqual(pick(E.status(ev, ist('2027-03-14T20:00:00'))), { kind: 'days', text: 'Tomorrow' });
});

test('time passed since the event was added, for the progress bar', () => {
  const e = { at: ist('2027-03-11T00:00:00'), created: ist('2027-03-01T00:00:00') };
  assert.equal(E.status(e, ist('2027-03-06T00:00:00')).done, 0.5);
  assert.equal(E.status(e, ist('2027-02-01T00:00:00')).done, 0);
});

test('nearest first, today before tomorrow; past ones apart, latest first', () => {
  const now = ist('2027-03-15T12:00:00');
  const ev = [
    { id: 1, at: ist('2027-04-01T00:00:00'), created: 0 },
    { id: 2, at: ist('2027-03-15T09:00:00'), created: 0 },   // today, earlier
    { id: 3, at: ist('2027-02-01T00:00:00'), created: 0 },
    { id: 4, at: ist('2027-03-10T00:00:00'), created: 0 },
  ];
  const { ahead, past } = E.split(ev, now);
  assert.deepEqual(ahead.map((e) => e.id), [2, 1]);
  assert.deepEqual(past.map((e) => e.id), [4, 3]);
  assert.equal(ahead[0].st.kind, 'today');
});

function pick(s) { return { kind: s.kind, text: s.text }; }
