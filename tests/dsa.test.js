import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY, dayNum, dayStr, parseDay, weekStart, monthStart, addMonths, monthLen, istToMs, msToIst,
  pace, solveStreak, longestStreak, period, breakdown, undoLeft,
} from '../public/assets/dsacalc.js';

const d = parseDay;
const at = (iso) => Date.parse(iso); // a UTC instant

test('IST days, weeks (Mon–Sun) and months', () => {
  assert.equal(dayStr(dayNum(at('2026-12-15T18:29:59Z'))), '2026-12-15'); // 23:59:59 IST
  assert.equal(dayStr(dayNum(at('2026-12-15T18:30:00Z'))), '2026-12-16'); // midnight IST
  assert.equal(dayStr(weekStart(d('2026-12-16'))), '2026-12-14'); // a Wednesday → Monday
  assert.equal(dayStr(weekStart(d('2026-12-14'))), '2026-12-14');
  assert.equal(dayStr(weekStart(d('2026-12-20'))), '2026-12-14'); // Sunday ends the week
  assert.equal(dayStr(monthStart(d('2026-12-16'))), '2026-12-01');
  assert.equal(dayStr(addMonths(d('2026-12-16'), 1)), '2027-01-01');
  assert.equal(dayStr(addMonths(d('2026-01-31'), -1)), '2025-12-01');
  assert.equal(monthLen(d('2028-02-10')), 29);
  assert.equal(monthLen(d('2027-02-10')), 28);
});

test('deadlines are typed and shown in IST', () => {
  const ms = istToMs('2026-12-31', '23:59');
  assert.equal(new Date(ms).toISOString(), '2026-12-31T18:29:00.000Z');
  assert.deepEqual(msToIst(ms), { date: '2026-12-31', time: '23:59' });
  assert.deepEqual(msToIst(istToMs('2027-01-05', '07:30')), { date: '2027-01-05', time: '07:30' });
});

test('pace: on track, behind, idle, missed, early, late, open, done', () => {
  const now = at('2026-12-16T06:30:00Z'); // noon IST
  const base = { total: 100, solved: 40, createdAt: now - 30 * DAY, doneAt: null };
  // 60 left, 4/day over 7 days → 15 days to finish; deadline in 20 days → 5 days to spare
  let p = pace({ ...base, week: 28, deadlineAt: now + 20 * DAY }, now);
  assert.equal(p.state, 'ontrack'); assert.equal(p.left, 60); assert.equal(p.perDay, 4);
  assert.ok(Math.abs(p.margin - 5) < 1e-9); assert.equal(p.need, 3);
  // deadline in 10 days → 5 days short at this pace, needs 6/day
  p = pace({ ...base, week: 28, deadlineAt: now + 10 * DAY }, now);
  assert.equal(p.state, 'behind'); assert.ok(Math.abs(p.margin + 5) < 1e-9); assert.equal(p.need, 6);
  // nothing solved this week: no projection
  p = pace({ ...base, week: 0, deadlineAt: now + 10 * DAY }, now);
  assert.equal(p.state, 'idle'); assert.equal(p.finishAt, undefined);
  // the deadline passed with questions left
  assert.equal(pace({ ...base, week: 28, deadlineAt: now - DAY }, now).state, 'missed');
  // finished 3 days before the deadline / 2 days after it
  const fin = { ...base, solved: 100, week: 10 };
  p = pace({ ...fin, doneAt: now - 5 * DAY, deadlineAt: now - 2 * DAY }, now);
  assert.equal(p.state, 'early'); assert.ok(Math.abs(p.margin - 3) < 1e-9);
  p = pace({ ...fin, doneAt: now - DAY, deadlineAt: now - 3 * DAY }, now);
  assert.equal(p.state, 'late'); assert.ok(Math.abs(p.margin + 2) < 1e-9);
  // no deadline
  assert.equal(pace({ ...base, week: 7, deadlineAt: null }, now).state, 'open');
  assert.equal(pace({ ...fin, doneAt: now, deadlineAt: null }, now).state, 'done');
  // a sheet made 2 days ago averages over 2 days, not 7
  assert.equal(pace({ ...base, week: 10, createdAt: now - DAY, deadlineAt: null }, now).perDay, 5);
  // the last day: "need" never divides by less than one day
  p = pace({ ...base, week: 28, deadlineAt: now + DAY / 4 }, now);
  assert.equal(p.need, 60);
});

test('solving streaks', () => {
  const t = d('2026-12-16');
  const days = { '2026-12-13': 2, '2026-12-14': 1, '2026-12-15': 4 };
  assert.equal(solveStreak(days, t), 3); // today still open: counts up to yesterday
  assert.equal(solveStreak({ ...days, '2026-12-16': 1 }, t), 4);
  assert.equal(solveStreak({ '2026-12-14': 1 }, t), 0); // yesterday missed
  assert.equal(longestStreak({ '2026-11-01': 1, '2026-11-02': 3, '2026-11-03': 1, '2026-11-05': 2, '2026-12-15': 0 }), 3);
  assert.equal(longestStreak({}), 0);
});

test('week and month summaries', () => {
  const today = d('2026-12-16'); // Wednesday
  const days = { '2026-12-07': 3, '2026-12-13': 2, '2026-12-14': 5, '2026-12-16': 1, '2026-11-30': 4 };
  const w = period('week', weekStart(today), today, days);
  assert.equal(w.list.length, 7); assert.equal(w.total, 6); assert.equal(w.prev, 5);
  assert.equal(dayStr(w.best.day), '2026-12-14'); assert.equal(w.active, 2); assert.equal(w.zero, 1);
  assert.equal(w.avg, 2); assert.equal(w.list.filter((x) => x.future).length, 4); assert.ok(w.current);
  const m = period('month', monthStart(today), today, days);
  assert.equal(m.list.length, 31); assert.equal(m.total, 11); assert.equal(m.prev, 4);
  assert.equal(m.active, 4); assert.equal(m.zero, 12);
  const past = period('month', addMonths(today, -1), today, days); // November: all of it is past
  assert.equal(past.list.length, 30); assert.equal(past.total, 4); assert.equal(past.zero, 29); assert.ok(!past.current);
});

test('breakdown by difficulty, topic, sheet and minutes', () => {
  const rows = [
    ['2026-12-14', 1, 'Arrays', 'easy', 2, 20], ['2026-12-15', 1, 'DP', 'hard', 1, 45],
    ['2026-12-15', 2, 'Arrays', 'medium', 1, 0], ['2026-12-16', 2, '', '', 3, 0], ['2026-12-01', 1, 'Graphs', 'hard', 1, 30],
  ];
  const b = breakdown(rows, d('2026-12-14'), d('2026-12-20'));
  assert.equal(b.total, 7); assert.equal(b.minutes, 65);
  assert.deepEqual(b.levels, { easy: 2, medium: 1, hard: 1, '': 3 });
  assert.deepEqual(b.topics, [['Arrays', 3], ['DP', 1]]);
  assert.deepEqual(b.sheets, [[2, 4], [1, 3]]);
});

test('undo window is 2 minutes', () => {
  assert.equal(undoLeft({ at: 1000 }, 1000), 120000);
  assert.equal(undoLeft({ at: 1000 }, 1000 + 119000), 1000);
  assert.equal(undoLeft({ at: 1000 }, 1000 + 200000), 0);
});
