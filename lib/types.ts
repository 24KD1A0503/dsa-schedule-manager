export type Task = { id: number; title: string; type: string; est: number; revision: boolean; slug: string; subjectSlug: string; contentSlug: string };
export type Day = { dayNo: number; sprintDayNo: number; date: string; estMinutes: number; tasks: Task[] };
export type Sprint = { sprintNo: number; sprintId: number; start: string; end: string; days: Day[] };
export type Roadmap = { sourceSha256: string; slug: string; name: string; start: string; originalFinish: string; sprints: Sprint[] };

/** User data — stored separately from the roadmap. */
export type TaskMeta = { starred?: boolean; note?: string; resourceUrl?: string };
export type UserState = {
  completions: Record<number, string>; // taskId -> ISO timestamp (real completion time; may be back-dated by the user)
  meta: Record<number, TaskMeta>;
  startDate: string | null;  // YYYY-MM-DD, null = roadmap's original start
  timezone: string;
  restDays: number[];        // weekdays (0=Sun..6=Sat) with no study scheduled; default none
  graceMinutes: number;      // leftover ≤ this many minutes is folded into the next day instead of shifting the plan; default 0 (off)
  dayStartHour: number;      // hour the study day rolls over (0 = midnight, 4 = 4 AM)
  refill: boolean;           // keep days full: top up each day from the next tasks when earlier work was done ahead (default off)
};
export const emptyState = (tz = 'Asia/Kolkata'): UserState => ({ completions: {}, meta: {}, startDate: null, timezone: tz, restDays: [], graceMinutes: 0, dayStartHour: 0, refill: false });
