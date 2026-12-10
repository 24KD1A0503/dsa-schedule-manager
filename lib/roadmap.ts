import data from '@/data/roadmap.json';
import type { Roadmap } from './types';

export const EXPECTED = { sprints: 10, days: 67, tasks: 496, minutes: 11236 } as const;

export function validateRoadmap(r: Roadmap) {
  const days = r.sprints.flatMap((s) => s.days);
  const tasks = days.flatMap((d) => d.tasks);
  const actual = { sprints: r.sprints.length, days: days.length, tasks: tasks.length, minutes: tasks.reduce((a, t) => a + t.est, 0) };
  const errors: string[] = [];
  (Object.keys(EXPECTED) as (keyof typeof EXPECTED)[]).forEach((k) => { if (actual[k] !== EXPECTED[k]) errors.push(`${k}: expected ${EXPECTED[k]}, got ${actual[k]}`); });
  if (new Set(tasks.map((t) => t.id)).size !== tasks.length) errors.push('duplicate task ids');
  return { ok: errors.length === 0, errors, actual };
}

/** Deep-frozen so no progress operation can mutate the source roadmap. */
function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.values(o as object).forEach(deepFreeze); Object.freeze(o); }
  return o;
}
export const roadmap: Roadmap = deepFreeze(data as Roadmap);
export const allDays = roadmap.sprints.flatMap((s) => s.days.map((d) => ({ ...d, sprintNo: s.sprintNo })));
export const taskIndex = new Map(allDays.flatMap((d) => d.tasks.map((t) => [t.id, { task: t, day: d }] as const)));
