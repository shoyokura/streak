import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dayNum, dayStr, parseDay, nextResetMs, weekdayIdx, isRequired,
  computeStreak, history, newlyReached,
} from '../src/streak.js';

const ALL = 0b1111111;
const D = (s) => parseDay(s);
const set = (...xs) => new Set(xs.map(D));

test('IST day boundaries', () => {
  // 18:29:59 UTC = 23:59:59 IST, 18:30 UTC = next day 00:00 IST
  assert.equal(dayStr(dayNum(Date.parse('2026-12-14T18:29:59Z'))), '2026-12-14');
  assert.equal(dayStr(dayNum(Date.parse('2026-12-14T18:30:00Z'))), '2026-12-15');
  assert.equal(new Date(nextResetMs(Date.parse('2026-12-14T10:00:00Z'))).toISOString(), '2026-12-14T18:30:00.000Z');
  assert.ok(Number.isNaN(parseDay('2026-13-99')));
  assert.ok(Number.isNaN(parseDay('yesterday')));
});

test('weekday index: Monday = 0', () => {
  assert.equal(weekdayIdx(D('2026-12-14')), 0); // Monday
  assert.equal(weekdayIdx(D('2026-12-20')), 6); // Sunday
  assert.ok(isRequired(0b0000001, D('2026-12-14')));
  assert.ok(!isRequired(0b0000001, D('2026-12-15')));
});

test('current streak counts consecutive days, today pending does not break', () => {
  const h = { startDay: D('2026-12-01'), mask: ALL, today: D('2026-12-14'),
    days: set('2026-12-11', '2026-12-12', '2026-12-13') };
  let r = computeStreak(h);
  assert.equal(r.current, 3); assert.equal(r.doneToday, false); assert.equal(r.atRisk, true);
  h.days.add(D('2026-12-14'));
  r = computeStreak(h);
  assert.equal(r.current, 4); assert.equal(r.doneToday, true); assert.equal(r.atRisk, false);
});

test('a missed required day resets the streak to zero', () => {
  const r = computeStreak({ startDay: D('2026-12-01'), mask: ALL, today: D('2026-12-14'),
    days: set('2026-12-10', '2026-12-11', '2026-12-12') }); // 13th missed
  assert.equal(r.current, 0);
  assert.equal(r.longest, 3);
});

test('rest days neither add to nor break a streak', () => {
  const MWF = 0b0010101; // Mon, Wed, Fri
  const r = computeStreak({ startDay: D('2026-12-01'), mask: MWF, today: D('2026-12-14'),
    days: set('2026-12-07', '2026-12-09', '2026-12-11', '2026-12-14') });
  assert.equal(r.current, 4);
  const rest = computeStreak({ startDay: D('2026-12-01'), mask: MWF, today: D('2026-12-15'),
    days: set('2026-12-11', '2026-12-14') });
  assert.equal(rest.current, 2); assert.equal(rest.requiredToday, false); assert.equal(rest.atRisk, false);
});

test('longest streak survives resets', () => {
  const r = computeStreak({ startDay: D('2026-11-01'), mask: ALL, today: D('2026-12-14'),
    days: set('2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-12-13', '2026-12-14') });
  assert.equal(r.current, 2); assert.equal(r.longest, 5);
});

test('habit that has not started', () => {
  const r = computeStreak({ startDay: D('2026-12-20'), mask: ALL, today: D('2026-12-14'), days: new Set() });
  assert.equal(r.started, false); assert.equal(r.current, 0); assert.equal(r.atRisk, false);
});

test('each habit is independent', () => {
  const today = D('2026-12-14');
  const a = computeStreak({ startDay: D('2026-12-01'), mask: ALL, today, days: set('2026-12-12', '2026-12-13') });
  const b = computeStreak({ startDay: D('2026-12-01'), mask: ALL, today, days: set('2026-12-11', '2026-12-13') });
  assert.equal(a.current, 2); assert.equal(b.current, 1);
});

test('history string', () => {
  const s = history({ startDay: D('2026-12-10'), mask: 0b0011111, today: D('2026-12-14'),
    days: set('2026-12-10', '2026-12-11') }, 7);
  // 8 9 | 10 11 12(Sat) 13(Sun) 14
  assert.equal(s, 'ffkkrrp');
});

test('milestones unlock once, when reached', () => {
  const ms = [{ id: 1, days: 7 }, { id: 2, days: 15 }, { id: 3, days: 30 }];
  assert.deepEqual(newlyReached(ms, new Set(), 15).map((m) => m.id), [1, 2]);
  assert.deepEqual(newlyReached(ms, new Set([1]), 15).map((m) => m.id), [2]);
  assert.deepEqual(newlyReached(ms, new Set([1, 2]), 16).map((m) => m.id), []);
});
