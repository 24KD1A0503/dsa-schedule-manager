import { describe, it, expect } from 'vitest';
import { roadmap, allDays, validateRoadmap, EXPECTED } from '@/lib/roadmap';
import { computeSchedule, ownedIds, minutesDoneOn } from '@/lib/scheduler';
import { addDays } from '@/lib/dates';
import { emptyState } from '@/lib/types';

const TZ = 'Asia/Kolkata';
const START = allDays[0].date; // 2026-10-13
const at = (date: string, hhmm = '10:00') => new Date(`${date}T${hhmm}:00+05:30`).toISOString();
const ids = (n: number) => allDays[n].tasks.map((t) => t.id);
const est = (id: number) => allDays.flatMap((d) => d.tasks).find((t) => t.id === id)!.est;
const sched = (completions: Record<number, string>, today: string) => computeSchedule(allDays, { completions, startDate: null, timezone: TZ }, today);
const doneAll = (n: number, date: string) => Object.fromEntries(ids(n).map((id) => [id, at(date)]));

describe('source roadmap', () => {
  it('validates counts on import', () => {
    expect(validateRoadmap(roadmap)).toMatchObject({ ok: true, actual: EXPECTED });
  });
});

describe('scheduling', () => {
  it('1. completing all tasks on a day does not pull future days into today', () => {
    const s = sched(doneAll(0, START), START);
    const today = s.slots.find((x) => x.date === START)!;
    expect(today.taskIds).toEqual(ids(0));
    expect(s.slots[1].taskIds).toEqual(ids(1));
    expect(s.delayDays).toBe(0);
    expect(s.projectedFinish).toBe(roadmap.originalFinish);
  });

  it('2. missing a day shifts every later unfinished block by one day', () => {
    const s = sched({}, addDays(START, 1)); // day 1 started, day 0 untouched
    expect(s.slots[1]).toMatchObject({ carry: true, taskIds: ids(0), date: addDays(START, 1) });
    expect(s.slots[2]).toMatchObject({ carry: false, taskIds: ids(1), date: addDays(START, 2) });
    expect(s.slots[1].taskIds.length).toBe(ids(0).length); // never merged into one 360-min day
    expect(s.projectedFinish).toBe(addDays(roadmap.originalFinish, 1));
    expect(s.delayDays).toBe(1);
  });

  it('3. partial completion: only unfinished tasks carry forward, later blocks shift', () => {
    const [a, b, ...rest] = ids(0);
    const s = sched({ [a]: at(START), [b]: at(START) }, addDays(START, 1));
    expect(s.slots[1]).toMatchObject({ carry: true, taskIds: rest });
    expect(s.slots[2].taskIds).toEqual(ids(1));
    expect(ownedIds(s, s.slots[0])).toEqual([a, b]);
    expect(s.delayDays).toBe(1);
  });

  it('4. completing a future task early counts today and pulls nothing forward', () => {
    const future = ids(5)[0];
    const s = sched({ [future]: at(START) }, START);
    expect(minutesDoneOn(START, { [future]: at(START) }, est, TZ)).toBe(est(future));
    expect(s.slots[0].taskIds).toEqual(ids(0));
    expect(s.slots[5].taskIds).toEqual(ids(5)); // stays in its own slot
    expect(s.delayDays).toBe(0);
  });

  it('5. source roadmap is unchanged by any progress operation', () => {
    const before = JSON.stringify(roadmap);
    sched({ ...doneAll(0, START), [ids(7)[0]]: at(START) }, addDays(START, 20));
    expect(JSON.stringify(roadmap)).toBe(before);
    expect(Object.isFrozen(roadmap)).toBe(true);
    expect(() => { (roadmap.sprints as any).push(1); }).toThrow();
  });

  it('timezone: 23:30 IST and 00:30 IST land on different days', () => {
    const c = { [ids(0)[0]]: new Date('2026-10-13T18:00:00Z').toISOString() }; // 23:30 IST on 13th
    const d = { [ids(0)[0]]: new Date('2026-10-13T19:00:00Z').toISOString() }; // 00:30 IST on 14th
    expect(minutesDoneOn('2026-10-13', c, est, TZ)).toBeGreaterThan(0);
    expect(minutesDoneOn('2026-10-14', d, est, TZ)).toBeGreaterThan(0);
  });
});

describe('improvements', () => {
  const minTask = ids(0).map((id) => ({ id, e: est(id) })).sort((a, b) => a.e - b.e)[0];
  it('6. extra work claws back delay: finishing a future day early reclaims a delayed day', () => {
    const t = addDays(START, 1);
    const s = computeSchedule(allDays, { completions: doneAll(5, t), startDate: null, timezone: TZ }, t);
    expect(s.reclaimedCount).toBe(1);
    expect(s.slots.find((x) => x.sourceDayNo === allDays[5].dayNo)!.reclaimed).toBe(true);
    expect(s.projectedFinish).toBe(roadmap.originalFinish);
    expect(s.delayDays).toBe(0);
  });
  it('6b. reclaim never goes earlier than baseline when there is no delay', () => {
    const s = sched(doneAll(5, START), START);
    expect(s.reclaimedCount).toBe(0);
    expect(s.projectedFinish).toBe(roadmap.originalFinish);
  });
  it('7. grace minutes: a small leftover folds into tomorrow instead of shifting the plan', () => {
    const c = Object.fromEntries(ids(0).filter((id) => id !== minTask.id).map((id) => [id, at(START)]));
    const s = computeSchedule(allDays, { completions: c, startDate: null, timezone: TZ, graceMinutes: minTask.e }, addDays(START, 1));
    expect(s.slots[1].taskIds).toEqual([minTask.id, ...ids(1)]);
    expect(s.delayDays).toBe(0);
    const strict = computeSchedule(allDays, { completions: c, startDate: null, timezone: TZ }, addDays(START, 1));
    expect(strict.delayDays).toBe(1);
  });
  it('8. rest days: no slot lands on a rest weekday and rest days are not counted as delay', () => {
    const s = computeSchedule(allDays, { completions: {}, startDate: null, timezone: TZ, restDays: [0] }, START);
    expect(s.slots.every((x) => new Date(x.date + 'T00:00:00Z').getUTCDay() !== 0)).toBe(true);
    expect(s.delayDays).toBe(0);
    expect(s.baselineFinish > roadmap.originalFinish).toBe(true);
  });
  it('9. day rollover hour: 01:00 IST belongs to the previous study day when rollover is 4 AM', () => {
    const c = { [ids(0)[0]]: new Date('2026-10-13T19:30:00Z').toISOString() }; // 01:00 IST on the 14th
    expect(minutesDoneOn('2026-10-14', c, est, TZ, 0)).toBeGreaterThan(0);
    expect(minutesDoneOn('2026-10-13', c, est, TZ, 4)).toBeGreaterThan(0);
  });
});

describe('refill mode (keep days full)', () => {
  const cfg = (completions: Record<number, string>) => ({ completions, startDate: null, timezone: TZ, refill: true });
  const blockMin = (n: number) => allDays[n].tasks.reduce((a, t) => a + t.est, 0);
  it('10. finishing part of tomorrow today refills tomorrow to a full day; today is unchanged', () => {
    const early = ids(1).slice(0, 3); // first 3 tasks of tomorrow's block, done today
    const s = computeSchedule(allDays, cfg(Object.fromEntries(early.map((id) => [id, at(START)]))), START);
    expect(s.slots[0].taskIds).toEqual(ids(0));                       // nothing pulled into today
    expect(s.slots[0].ahead).toEqual(early);                          // counted today, shown as done ahead
    const t = s.slots[1], rest = ids(1).slice(3);
    expect(t.taskIds.slice(0, rest.length)).toEqual(rest);            // own leftovers first
    const sum = t.taskIds.reduce((a, id) => a + est(id), 0);
    expect(sum).toBeLessThanOrEqual(blockMin(1));
    const nextId = allDays.flatMap((d) => d.tasks).map((x) => x.id).filter((id) => !early.includes(id) && !ids(0).includes(id) && !t.taskIds.includes(id))[0];
    expect(sum + est(nextId)).toBeGreaterThan(blockMin(1));           // packed as full as order allows
    expect(t.taskIds.length).toBeGreaterThan(rest.length);            // topped up from later tasks
    expect(s.delayDays).toBe(0);
  });
  it('11. with no early work, refill mode gives exactly the normal schedule (incl. missed days)', () => {
    for (const today of [START, addDays(START, 3)]) {
      const a = computeSchedule(allDays, { completions: {}, startDate: null, timezone: TZ }, today);
      const b = computeSchedule(allDays, cfg({}), today);
      expect(b.slots.map((x) => [x.date, x.taskIds])).toEqual(a.slots.map((x) => [x.date, x.taskIds]));
      expect(b.projectedFinish).toBe(a.projectedFinish);
    }
  });
  it('12. working ahead moves the finish earlier; tasks still all appear exactly once', () => {
    const c = Object.fromEntries([...ids(1), ...ids(2), ...ids(3)].map((id) => [id, at(START)]));
    const s = computeSchedule(allDays, cfg(c), START);
    expect(s.projectedFinish < roadmap.originalFinish).toBe(true);
    const seen = [...s.slots.flatMap((x) => x.taskIds), ...s.slots.flatMap((x) => x.ahead)];
    expect(seen.length).toBe(496); expect(new Set(seen).size).toBe(496);
  });
});
