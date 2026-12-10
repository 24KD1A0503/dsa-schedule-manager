import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { emptyState, type TaskMeta, type UserState } from './types';
import { roadmap } from './roadmap';

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL, KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
export const TZ = process.env.NEXT_PUBLIC_TZ || 'Asia/Kolkata';
export const hasBackend = !!(URL && KEY);
export const sb: SupabaseClient | null = hasBackend ? createClient(URL!, KEY!) : null;
const CACHE = 'dsa-sm:cache:v1';

/** Offline cache only — the database is the source of truth when signed in. */
export const readCache = (): UserState => {
  try { const s = JSON.parse(localStorage.getItem(CACHE) || 'null'); if (s?.completions) return { ...emptyState(TZ), ...s }; } catch {}
  return emptyState(TZ);
};
export const writeCache = (s: UserState) => { try { localStorage.setItem(CACHE, JSON.stringify(s)); } catch {} };

export async function loadRemote(uid: string, client: SupabaseClient = sb!): Promise<UserState> {
  const [p, st] = await Promise.all([
    client.from('task_progress').select('task_id,completed_at,starred,note,resource_url').eq('user_id', uid),
    client.from('schedule_state').select('start_date,timezone,rest_days,grace_minutes,day_start_hour,refill').eq('user_id', uid).maybeSingle(),
  ]);
  if (p.error) throw p.error;
  const s = emptyState(st.data?.timezone || TZ); s.startDate = st.data?.start_date ?? null; s.restDays = st.data?.rest_days ?? []; s.graceMinutes = st.data?.grace_minutes ?? 0; s.dayStartHour = st.data?.day_start_hour ?? 0; s.refill = st.data?.refill ?? false;
  for (const r of p.data!) {
    if (r.completed_at) s.completions[r.task_id] = r.completed_at;
    s.meta[r.task_id] = { starred: r.starred, note: r.note, resourceUrl: r.resource_url ?? undefined };
  }
  return s;
}
export async function saveTask(uid: string, id: number, s: UserState) {
  const m: TaskMeta = s.meta[id] || {}, at = s.completions[id] ?? null;
  const { error } = await sb!.from('task_progress').upsert({ user_id: uid, task_id: id, completed_at: at, starred: !!m.starred, note: m.note ?? '', resource_url: m.resourceUrl ?? null, updated_at: new Date().toISOString() });
  if (error) throw error;
}
export async function logEvent(uid: string, id: number, action: 'complete' | 'undo') {
  await sb!.from('completion_events').insert({ user_id: uid, task_id: id, action });
}
export async function saveSchedule(uid: string, s: UserState, projectedFinish: string, delayDays: number) {
  const { error } = await sb!.from('schedule_state').upsert({ user_id: uid, start_date: s.startDate, timezone: s.timezone, rest_days: s.restDays, grace_minutes: s.graceMinutes, day_start_hour: s.dayStartHour, refill: s.refill, projected_finish: projectedFinish, delay_days: delayDays, updated_at: new Date().toISOString() });
  if (error) throw error;
}
export async function replaceAll(uid: string, s: UserState) {
  await sb!.from('task_progress').delete().eq('user_id', uid);
  const ids = new Set([...Object.keys(s.completions), ...Object.keys(s.meta)].map(Number));
  const rows = [...ids].map((id) => ({ user_id: uid, task_id: id, completed_at: s.completions[id] ?? null, starred: !!s.meta[id]?.starred, note: s.meta[id]?.note ?? '', resource_url: s.meta[id]?.resourceUrl ?? null }));
  if (rows.length) { const { error } = await sb!.from('task_progress').insert(rows); if (error) throw error; }
}

/** JSON backup: progress only, plus the roadmap fingerprint so mismatches can be detected. */
export const exportBackup = (s: UserState) => JSON.stringify({ app: 'dsa-schedule-manager', version: 1, roadmapSha256: roadmap.sourceSha256, exportedAt: new Date().toISOString(), state: s }, null, 2);
export function parseBackup(text: string): UserState {
  const j = JSON.parse(text);
  if (j.app !== 'dsa-schedule-manager' || !j.state?.completions) throw new Error('Not a DSA Schedule Manager backup');
  if (j.roadmapSha256 !== roadmap.sourceSha256) throw new Error('Backup was made for a different roadmap');
  return { ...emptyState(TZ), ...j.state };
}

/** Offline retry queue: task ids whose cloud write failed. Flushed on reconnect / tab focus. */
const PEND = 'dsa-sm:pending:v1';
export const getPending = (): number[] => { try { return JSON.parse(localStorage.getItem(PEND) || '[]'); } catch { return []; } };
export const setPending = (ids: number[]) => { try { localStorage.setItem(PEND, JSON.stringify([...new Set(ids)])); } catch {} };
