import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { allDays } from '@/lib/roadmap';
import { computeSchedule, minutesDoneOn } from '@/lib/scheduler';
import { studyDate } from '@/lib/dates';
import { loadRemote } from '@/lib/store';

export const dynamic = 'force-dynamic';
/** GET /api/schedule  (Authorization: Bearer <supabase access token>) — server-authoritative schedule using the SAME engine and the SERVER clock. */
export async function GET(req: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const token = req.headers.get('authorization')?.replace(/^Bearer /i, '');
  if (!url || !key) return NextResponse.json({ error: 'backend not configured' }, { status: 503 });
  if (!token) return NextResponse.json({ error: 'missing bearer token' }, { status: 401 });
  const client = createClient(url, key, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) return NextResponse.json({ error: 'invalid token' }, { status: 401 });
  const st = await loadRemote(data.user.id, client);
  const today = studyDate(new Date(), st.timezone, st.dayStartHour);
  const sch = computeSchedule(allDays, st, today);
  const est = new Map(allDays.flatMap((d) => d.tasks.map((t) => [t.id, t.est] as const)));
  const slot = sch.slots.find((s) => s.date === today && !s.reclaimed);
  return NextResponse.json({ serverToday: today, originalFinish: sch.originalFinish, baselineFinish: sch.baselineFinish,
    projectedFinish: sch.projectedFinish, delayDays: sch.delayDays, todayTaskIds: slot?.taskIds ?? [],
    minutesDoneToday: minutesDoneOn(today, st.completions, (id) => est.get(id) ?? 0, st.timezone, st.dayStartHour) });
}
