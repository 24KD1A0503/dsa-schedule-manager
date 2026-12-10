import { addDays, diffDays, studyDate, weekday } from './dates';
import type { Day, UserState } from './types';

export type Slot = {
  index: number; date: string;
  sourceDayNo: number;     // original roadmap day this slot belongs to
  originalDate: string;    // source calendar date
  baselineDate: string;    // date this day would have with no misses (honours rest days)
  carry: boolean;          // holds unfinished tasks carried from a missed day
  reclaimed: boolean;      // fully done ahead of time and used to claw back a delayed day
  taskIds: number[];
  ahead: number[];         // tasks completed on this day that belong to later days (done ahead of plan)
  closed: boolean;         // date is before today
};
export type Schedule = {
  slots: Slot[]; startDate: string; today: string;
  originalFinish: string; baselineFinish: string; projectedFinish: string; delayDays: number;
  taskDate: Map<number, string>; baseline: Map<number, string>; reclaimedCount: number;
};
type Cfg = Pick<UserState, 'completions' | 'startDate' | 'timezone'> & Partial<Pick<UserState, 'restDays' | 'graceMinutes' | 'dayStartHour' | 'refill'>>;

/**
 * Deterministic schedule: pure function of (days, user data, today).
 *
 * 1. One slot per original roadmap day, one study day each (never merged).
 * 2. When a closed day ends with unfinished tasks, a NEW carry slot holding only those tasks is
 *    inserted on the next study day and every later slot shifts one study day forward.
 *    (Optional: leftovers ≤ graceMinutes fold into the next slot instead — off by default.)
 * 3. Early completions never pull tasks forward. If the plan is delayed, FULLY finished future days are
 *    "reclaimed" (one delayed day recovered each), so extra work buys the delay back — never beyond baseline.
 * 4. Optional `refill` mode: each study day is rebuilt from the tasks still undone at the start of that day —
 *    the head block's leftovers plus the next tasks in order, up to the head block's original minutes.
 *    Work done ahead therefore shortens the plan and keeps every day full. Today's own list never grows.
 * 5. Rest weekdays are skipped when placing slots. Days roll over at dayStartHour.
 */
export function computeSchedule(days: Day[], s: Cfg, today: string): Schedule {
  const tz = s.timezone, roll = s.dayStartHour ?? 0, grace = s.graceMinutes ?? 0;
  const rest = (s.restDays ?? []).length >= 7 ? [] : s.restDays ?? [];
  const isRest = (d: string) => rest.includes(weekday(d));
  const firstStudy = (d: string) => { while (isRest(d)) d = addDays(d, 1); return d; };
  const nextStudy = (d: string) => firstStudy(addDays(d, 1));

  const startDate = s.startDate ?? days[0].date;
  const doneOn = new Map<number, string>();
  for (const [id, iso] of Object.entries(s.completions)) doneOn.set(+id, studyDate(iso, tz, roll));
  const mins = new Map(days.flatMap((d) => d.tasks.map((t) => [t.id, t.est] as const)));

  const baseline = new Map<number, string>(); let bd = firstStudy(startDate);
  days.forEach((d, i) => { if (i) bd = nextStudy(bd); baseline.set(d.dayNo, bd); });
  const baselineFinish = bd;

  if (s.refill) {
    const order = days.flatMap((d) => d.tasks.map((t) => ({ id: t.id, est: t.est, d })));
    const cap = new Map(days.map((d) => [d, d.tasks.reduce((a, t) => a + t.est, 0)] as const));
    const res: Slot[] = [], assumed = new Set<number>(), placed = new Set<number>();
    let cur = firstStudy(startDate), lastHead = -1;
    for (let guard = 0; guard < 3000; guard++) {
      const future = cur > today;
      const pending = order.filter((o) => { const c = doneOn.get(o.id); return !(c && c < cur) && !(future && assumed.has(o.id)); });
      if (!pending.length) break;
      const head = pending[0].d, limit = cap.get(head)!;
      const pack: number[] = []; let sum = 0;
      for (const o of pending) { if (o.d === head || sum + o.est <= limit) { pack.push(o.id); sum += o.est; } else break; }
      res.push({ index: res.length, date: cur, sourceDayNo: head.dayNo, originalDate: head.date, baselineDate: baseline.get(head.dayNo)!, carry: head.dayNo === lastHead,
        reclaimed: false, taskIds: pack, ahead: [], closed: cur < today });
      lastHead = head.dayNo; pack.forEach((id) => placed.add(id));
      if (cur >= today) pack.forEach((id) => assumed.add(id)); // today and future packs are assumed done so later days only see what remains
      cur = nextStudy(cur);
    }
    if (!res.length) res.push({ index: 0, date: firstStudy(startDate), sourceDayNo: days[0].dayNo, originalDate: days[0].date, baselineDate: baseline.get(days[0].dayNo)!, carry: false, reclaimed: false, taskIds: [], ahead: [], closed: firstStudy(startDate) < today });
    for (const [id, c] of doneOn) if (mins.has(id) && !placed.has(id)) (res.find((x) => x.date === c) ?? [...res].reverse().find((x) => x.date <= c) ?? res[0]).ahead.push(id);
    const td = new Map<number, string>();
    res.forEach((x) => { x.taskIds.forEach((id) => td.set(id, x.date)); x.ahead.forEach((id) => td.set(id, x.date)); });
    const done = days.every((d) => d.tasks.every((t) => doneOn.has(t.id)));
    const fin = done ? [...doneOn.values()].sort().pop()! : res[res.length - 1].date;
    return { slots: res, startDate, today, originalFinish: days[days.length - 1].date, baselineFinish, projectedFinish: fin,
      delayDays: Math.max(0, diffDays(fin, baselineFinish)), taskDate: td, baseline, reclaimedCount: 0 };
  }

  type Raw = { sourceDayNo: number; originalDate: string; carry: boolean; taskIds: number[] };
  const slots: Raw[] = days.map((d) => ({ sourceDayNo: d.dayNo, originalDate: d.date, carry: false, taskIds: d.tasks.map((t) => t.id) }));
  let date = firstStudy(startDate);
  for (let i = 0; i < slots.length && date < today; i++, date = nextStudy(date)) {
    const left = slots[i].taskIds.filter((id) => { const c = doneOn.get(id); return !c || c > date; });
    if (!left.length) continue;
    const leftMin = left.reduce((a, id) => a + (mins.get(id) ?? 0), 0);
    if (grace > 0 && leftMin <= grace && slots[i + 1]) slots[i + 1] = { ...slots[i + 1], taskIds: [...left, ...slots[i + 1].taskIds] };
    else slots.splice(i + 1, 0, { ...slots[i], carry: true, taskIds: left });
  }

  // pre-reclaim dates, then reclaim fully-done future slots to recover delay
  const pre: string[] = []; let pd = firstStudy(startDate);
  slots.forEach((_, i) => { if (i) pd = nextStudy(pd); pre.push(pd); });
  const extra = slots.length - days.length;
  const reclaimed = new Set<number>();
  slots.forEach((sl, i) => { if (reclaimed.size < extra && pre[i] > today && sl.taskIds.length && sl.taskIds.every((id) => doneOn.has(id))) reclaimed.add(i); });

  let cur = firstStudy(startDate);
  const out: Slot[] = slots.map((sl, i) => {
    const slot: Slot = { ...sl, index: i, date: cur, baselineDate: baseline.get(sl.sourceDayNo)!, reclaimed: reclaimed.has(i), ahead: [], closed: cur < today };
    if (!slot.reclaimed) cur = nextStudy(cur);
    return slot;
  });
  const taskDate = new Map<number, string>();
  out.forEach((sl) => sl.taskIds.forEach((id) => taskDate.set(id, sl.date)));

  const live = out.filter((x) => !x.reclaimed);
  const allDone = days.every((d) => d.tasks.every((t) => doneOn.has(t.id)));
  const projectedFinish = allDone ? [...doneOn.values()].sort().pop()! : live[live.length - 1].date;
  return { slots: out, startDate, today, originalFinish: days[days.length - 1].date, baselineFinish, projectedFinish,
    delayDays: Math.max(0, diffDays(projectedFinish, baselineFinish)), taskDate, baseline, reclaimedCount: reclaimed.size };
}

export type SlotStats = { total: number; done: number; minutes: number; doneMinutes: number; pct: number };
export function slotStats(slot: Pick<Slot, 'taskIds'>, est: (id: number) => number, completions: Record<number, string>): SlotStats {
  const done = slot.taskIds.filter((id) => completions[id]);
  const minutes = slot.taskIds.reduce((a, id) => a + est(id), 0);
  const doneMinutes = done.reduce((a, id) => a + est(id), 0);
  return { total: slot.taskIds.length, done: done.length, minutes, doneMinutes, pct: slot.taskIds.length ? Math.round((done.length / slot.taskIds.length) * 100) : 100 };
}
/** Minutes credited to a study day = tasks whose completion timestamp falls on that day. */
export function minutesDoneOn(date: string, completions: Record<number, string>, est: (id: number) => number, tz: string, rolloverHour = 0) {
  return Object.entries(completions).reduce((a, [id, iso]) => (studyDate(iso, tz, rolloverHour) === date ? a + est(+id) : a), 0);
}
/** Tasks that still live in this slot (not carried to a later slot). */
export const ownedIds = (s: Schedule, slot: Slot) => [...slot.taskIds, ...slot.ahead].filter((id) => s.taskDate.get(id) === slot.date);
