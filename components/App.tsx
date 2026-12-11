'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { allDays, roadmap, taskIndex, validateRoadmap } from '@/lib/roadmap';
import { computeSchedule, minutesDoneOn, ownedIds, slotStats, type Slot } from '@/lib/scheduler';
import { diffDays, fmt, noonIn, studyDate } from '@/lib/dates';
import { emptyState, type TaskMeta, type UserState } from '@/lib/types';
import * as store from '@/lib/store';
import LearningView from './LearningView';

const TARGET = 180;
const DEV_SIM = process.env.NEXT_PUBLIC_DEV_SIM === 'true';
type Tab = 'day' | 'upcoming' | 'overdue' | 'completed' | 'all';
const sprintOfDay = new Map(allDays.map((d) => [d.dayNo, d.sprintNo]));
const est = (id: number) => taskIndex.get(id)!.task.est;

function Dashboard() {
  const [state, setState] = useState<UserState>(emptyState(store.TZ));
  const [uid, setUid] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [skew, setSkew] = useState(0); // server time − device time (ms)
  const [sim, setSim] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('day');
  const [sprint, setSprint] = useState(1);
  const [focus, setFocus] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const [lv, setLv] = useState<number | null>(null);
  const [toast, setToast] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [syncedUid, setSyncedUid] = useState<string | null>(null); // set only after cloud data has been loaded for this user
  const [showAuth, setShowAuth] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const skewRef = useRef(0);
  const stateRef = useRef(state); stateRef.current = state;
  const check = useMemo(() => validateRoadmap(roadmap), []);
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 3500); };

  // ---- boot: local cache, then session + remote data
  useEffect(() => {
    setState(store.readCache());
    const t = setInterval(() => setNow(new Date(Date.now() + skewRef.current)), 30000);
    fetch(location.origin, { method: 'HEAD', cache: 'no-store' }).then((r) => { const d = r.headers.get('date'); if (d) { const k = new Date(d).getTime() - Date.now(); skewRef.current = k; setSkew(k); setNow(new Date(Date.now() + k)); } }).catch(() => {});
    if (!store.sb) return () => clearInterval(t);
    store.sb.auth.getSession().then(({ data }) => setUid(data.session?.user.id ?? null));
    const { data: sub } = store.sb.auth.onAuthStateChange((_e, s) => setUid(s?.user.id ?? null));
    return () => { clearInterval(t); sub.subscription.unsubscribe(); };
  }, []);
  useEffect(() => {
    setSyncedUid(null);
    if (!uid) return;
    (async () => {
      try {
        const remote = await store.loadRemote(uid);
        const local = store.readCache();
        if (!Object.keys(remote.completions).length && Object.keys(local.completions).length && confirm('Upload this device\'s local progress to your account?')) {
          await store.replaceAll(uid, local); setState(local);
        } else { setState(remote); store.writeCache(remote); }
        setSyncedUid(uid);
      } catch (e) { flash('Could not load cloud data — showing local cache. ' + (e as Error).message); }
    })();
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    const sync = async () => {
      try {
        const p = store.getPending();
        for (const id of p) await store.saveTask(uid, id, stateRef.current);
        if (p.length) { store.setPending([]); flash('Offline changes synced'); }
        else { const r = await store.loadRemote(uid); setState(r); store.writeCache(r); } // pick up edits from other devices
      } catch {}
    };
    window.addEventListener('online', sync); window.addEventListener('focus', sync);
    return () => { window.removeEventListener('online', sync); window.removeEventListener('focus', sync); };
  }, [uid]);
  const tz = state.timezone, roll = state.dayStartHour;
  const today = sim ?? studyDate(now, tz, roll);
  const sch = useMemo(() => computeSchedule(allDays, state, today), [state, today]);
  useEffect(() => { if (uid && syncedUid === uid) store.saveSchedule(uid, state, sch.projectedFinish, sch.delayDays).catch(() => {}); }, [uid, syncedUid, state.startDate, state.timezone, state.restDays.join(), state.refill, state.graceMinutes, state.dayStartHour, sch.projectedFinish, sch.delayDays]); // eslint-disable-line

  // ---- mutations (always optimistic + cached; cloud write best-effort with visible failure)
  const commit = useCallback(async (next: UserState, ids: number[] = [], ev?: 'complete' | 'undo') => {
    setState(next); store.writeCache(next);
    if (!uid) return;
    try { for (const id of ids) { await store.saveTask(uid, id, next); if (ev) await store.logEvent(uid, id, ev); } }
    catch (e) { store.setPending([...store.getPending(), ...ids]); flash('Saved on this device; will sync when back online.'); }
  }, [uid]);
  const stamp = () => (sim ? `${sim}T06:30:00Z` : new Date().toISOString()); // sim: 12:00 IST on simulated day
  const toggle = (id: number) => {
    const completions = { ...state.completions }; const was = !!completions[id];
    if (was) delete completions[id]; else completions[id] = stamp();
    commit({ ...state, completions }, [id], was ? 'undo' : 'complete');
  };
  const backdate = (id: number, d: string) => commit({ ...state, completions: { ...state.completions, [id]: noonIn(d, tz) } }, [id], 'complete');
  const setCfg = (p: Partial<UserState>) => commit({ ...state, ...p });
  const setMeta = (id: number, m: TaskMeta) => commit({ ...state, meta: { ...state.meta, [id]: m } }, [id]);
  const rebase = (d: string | null) => { commit({ ...state, startDate: d }); setFocus(null); };
  const reset = async () => {
    if (!confirm('Reset ALL progress, notes, links and start date? This cannot be undone (export a backup first).')) return;
    const next = emptyState(tz); setState(next); store.writeCache(next);
    if (uid) try { await store.replaceAll(uid, next); await store.saveSchedule(uid, next, sch.originalFinish, 0); } catch (e) { flash('Cloud reset failed: ' + (e as Error).message); }
    flash('Progress reset');
  };
  const exportJson = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([store.exportBackup(state)], { type: 'application/json' })); a.download = `dsa-backup-${today}.json`; a.click(); };
  const importJson = async (f: File) => {
    try { const next = store.parseBackup(await f.text()); if (!confirm('Replace current progress with this backup?')) return;
      setState(next); store.writeCache(next); if (uid) await store.replaceAll(uid, next); flash('Backup imported'); }
    catch (e) { flash('Import failed: ' + (e as Error).message); }
  };
  const google = async () => {
    const { error } = await store.sb!.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin } });
    if (error) flash(error.message);
  };
  const pwSignIn = async () => {
    const { error } = await store.sb!.auth.signInWithPassword({ email, password: pw });
    if (error) flash(error.message); else setShowAuth(false);
  };
  const pwSignUp = async () => {
    if (pw.length < 8) { flash('Use at least 8 characters for the password'); return; }
    const { data, error } = await store.sb!.auth.signUp({ email, password: pw, options: { emailRedirectTo: location.origin } });
    if (error) { flash(error.message); return; }
    if (data.session) setShowAuth(false); else flash('Account created — check your email to confirm it, then sign in');
  };
  const signIn = async () => {
    const { error } = await store.sb!.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin } });
    flash(error ? error.message : 'Check your email for the sign-in link'); if (!error) setShowAuth(false);
  };

  // ---- derived numbers
  const doneIds = Object.keys(state.completions).map(Number).filter((id) => taskIndex.has(id));
  const totalTasks = taskIndex.size, totalMin = [...taskIndex.values()].reduce((a, x) => a + x.task.est, 0);
  const doneMin = doneIds.reduce((a, id) => a + est(id), 0);
  const overallPct = Math.round((doneIds.length / totalTasks) * 100);
  const todayIdx = sch.slots.findIndex((s) => s.date === today);
  const curIdx = focus ?? (todayIdx >= 0 ? todayIdx : today < sch.startDate ? 0 : sch.slots.length - 1);
  const todaySlot = todayIdx >= 0 ? sch.slots[todayIdx] : null;
  const ts = todaySlot ? slotStats(todaySlot, est, state.completions) : null;
  const minToday = minutesDoneOn(today, state.completions, est, tz, roll);
  const plannedToday = todaySlot ? ts!.minutes : 0;
  const origDay = (id: number) => taskIndex.get(id)!.day;
  const statsFor = (slot: Slot) => slotStats({ ...slot, taskIds: ownedIds(sch, slot) }, est, state.completions);
  const slotStatus = (s: Slot) => {
    const owned = ownedIds(sch, s); const moved = s.taskIds.length - owned.length;
    if (s.reclaimed) return 'completed' as const;
    if (moved > 0) return 'missed' as const;
    if (owned.every((id) => state.completions[id])) return 'completed' as const;
    return s.date === today ? ('today' as const) : ('upcoming' as const);
  };
  const sprintStats = roadmap.sprints.map((sp) => { const ids = sp.days.flatMap((d) => d.tasks.map((t) => t.id)); const d = ids.filter((id) => state.completions[id]).length; return { sp, pct: Math.round((d / ids.length) * 100), min: ids.reduce((a, id) => a + est(id), 0) }; });
  const rangeOf = (n: number) => { const d = sch.slots.filter((x) => !x.reclaimed && sprintOfDay.get(x.sourceDayNo) === n).map((x) => x.date).sort(); return d.length ? `${fmt(d[0])} – ${fmt(d[d.length - 1])}` : '—'; };
  const curSprint = todaySlot ? sprintOfDay.get(todaySlot.sourceDayNo) : undefined;

  // ---- list building
  const query = q.trim().toLowerCase();
  const taskPass = (id: number, s: Slot) => {
    const done = !!state.completions[id], over = !done && (sch.baseline.get(origDay(id).dayNo) ?? origDay(id).date) < today;
    if (query && !taskIndex.get(id)!.task.title.toLowerCase().includes(query)) return false;
    if (tab === 'completed') return done;
    if (tab === 'overdue') return over;
    if (tab === 'upcoming') return !done && s.date > today;
    return true;
  };
  const shown = (tab === 'day' && !query ? [sch.slots[curIdx]].filter(Boolean) : sch.slots.filter((s) => query || sprintOfDay.get(s.sourceDayNo) === sprint))
    .map((s) => ({ s, ids: ownedIds(sch, s).filter((id) => taskPass(id, s)) }))
    .filter((g) => (tab === 'all' || tab === 'day') && !query ? true : g.ids.length > 0);

  const delayed = sch.delayDays;
  const aheadBy = Math.max(0, diffDays(sch.baselineFinish, sch.projectedFinish));
  const noProgressLate = !doneIds.length && !state.startDate && today > roadmap.start;
  const startsIn = today < sch.startDate ? diffDays(sch.startDate, today) : 0;
  const lvTask = lv ? taskIndex.get(lv) : null;

  return (
    <div className="app">
      <header className="top">
        <div className="logo">DSA <b>Schedule</b> Manager</div>
        <input className="search" placeholder="Search all topics…" aria-label="Search topics" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className={'badge ' + (uid ? 'ok' : 'warn')}>{uid ? 'Cloud synced' : store.hasBackend ? 'Local only — sign in to sync' : 'Local only (no backend configured)'}</span>
        {store.sb && !uid && <button className="btn" onClick={() => setShowAuth(true)}>Sign in</button>}
        {uid && <button className="btn" onClick={() => store.sb!.auth.signOut()}>Sign out</button>}
      </header>

      {Math.abs(skew) > 5 * 60000 && <div className="banner">Your device clock is off by about {Math.round(Math.abs(skew) / 60000)} min compared with the server. Using server time for the schedule — please fix your device clock.</div>}
      {!check.ok && <div className="banner">Roadmap validation failed: {check.errors.join('; ')}</div>}
      {DEV_SIM && (
        <div className="banner dev"><b>DEV SIMULATOR</b> — not real mode. Simulated date: <input type="date" value={sim ?? ''} onChange={(e) => { setSim(e.target.value || null); setFocus(null); }} />{' '}
          {sim ? <button className="btn" onClick={() => setSim(null)}>Back to real date</button> : <span className="meta">Using real date {today}</span>}</div>
      )}
      {noProgressLate && (
        <div className="banner"><b>Your roadmap began on {fmt(roadmap.start, { day: 'numeric', month: 'short', year: 'numeric' })}</b> and today is {fmt(today, { day: 'numeric', month: 'short', year: 'numeric' })}, so with no progress the plan is already {delayed} days behind.
          <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn p" onClick={() => rebase(today)}>Start tracking from today</button>
            <span className="meta" style={{ alignSelf: 'center' }}>Or just keep going — the schedule above is the honest one.</span></div></div>
      )}
      {state.startDate && <div className="meta" style={{ marginBottom: 8 }}>Tracking start: {fmt(state.startDate, { day: 'numeric', month: 'short', year: 'numeric' })} · <button className="btn" onClick={() => rebase(null)}>Use original start</button></div>}

      <div className="grid">
        <nav className="card side" aria-label="Sprints"><div className="sprints">
          {sprintStats.map(({ sp, pct, min }) => (
            <button key={sp.sprintNo} className={'sp ' + (sprint === sp.sprintNo ? 'on' : '')} onClick={() => { setSprint(sp.sprintNo); if (tab === 'day') setTab('all'); }}>
              <b>Sprint {sp.sprintNo}</b> {curSprint === sp.sprintNo && <span className="badge cy">now</span>}
              <br /><small className="num">{rangeOf(sp.sprintNo)} · {min}m</small>
              <div className="bar"><i style={{ width: pct + '%' }} /></div>
            </button>))}
        </div></nav>

        <main>
          <div className="tabs" role="tablist">
            {([['day', todayIdx === curIdx && focus === null ? 'Today' : 'Day view'], ['upcoming', 'Upcoming'], ['overdue', 'Overdue'], ['completed', 'Completed'], ['all', 'All tasks']] as [Tab, string][]).map(([k, l]) =>
              <button key={k} role="tab" aria-selected={tab === k} className={'tab ' + (tab === k ? 'on' : '')} onClick={() => setTab(k)}>{l}</button>)}
          </div>

          {tab === 'day' && !query && (
            <div style={{ display: 'flex', gap: 8, marginBottom: 12, alignItems: 'center' }}>
              <button className="btn" disabled={curIdx <= 0} onClick={() => setFocus(curIdx - 1)} aria-label="Previous day">‹</button>
              <button className="btn" disabled={curIdx >= sch.slots.length - 1} onClick={() => setFocus(curIdx + 1)} aria-label="Next day">›</button>
              <button className="btn" onClick={() => setFocus(null)}>Jump to today</button>
              <span className="meta">{startsIn > 0 ? `Roadmap starts in ${startsIn} day(s)` : ''}</span>
            </div>)}
          {tab !== 'day' && !query && (
            <div className="chips" aria-label="Days">{sch.slots.filter((s) => sprintOfDay.get(s.sourceDayNo) === sprint).map((s) => {
              const st = slotStatus(s); return <button key={s.index} className={'chip num ' + (s.date === today ? 'today' : st === 'completed' ? 'done' : st === 'missed' ? 'missed' : '')}
                onClick={() => { setOpen((o) => ({ ...o, [s.index]: true })); document.getElementById('slot-' + s.index)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
                D{s.sourceDayNo}{s.carry ? '↻' : ''}</button>; })}</div>)}

          {shown.length === 0 && <div className="empty">{query ? 'No topics match your search.' : 'Nothing here.'}</div>}
          {shown.map(({ s, ids }) => {
            const st = slotStatus(s), stt = statsFor(s), moved = s.taskIds.length - ownedIds(sch, s).length;
            const late = s.reclaimed ? 0 : Math.max(0, diffDays(s.date, s.baselineDate)); const isOpen = open[s.index] ?? (tab !== 'all' || s.date === today);
            const mins = ids.length ? ids.reduce((a, id) => a + est(id), 0) : stt.minutes;
            return (
              <section key={s.index} id={'slot-' + s.index} className={'card slot ' + st}>
                <button className="sh" aria-expanded={isOpen} onClick={() => setOpen((o) => ({ ...o, [s.index]: !isOpen }))}>
                  <span>{isOpen ? '▾' : '▸'}</span>
                  <div className="grow">
                    <h3>Day {s.sourceDayNo}{s.carry && ' · carried over'} <span className="meta num">· {fmt(s.date, { weekday: 'short', day: 'numeric', month: 'short' })}</span></h3>
                    <div className="meta"><span className="num">{stt.done}/{stt.total} done · {stt.doneMinutes}/{stt.minutes} min</span>
                      {!state.startDate && s.date !== s.originalDate && <span>orig {fmt(s.originalDate)}</span>}</div>
                    <div className="bar"><i style={{ width: stt.pct + '%' }} /></div>
                  </div>
                  {late > 0 && <span className="badge bad">+{late}d delayed</span>}
                  {s.reclaimed && <span className="badge ok">Done ahead · day reclaimed</span>}
                  {st === 'completed' && !s.reclaimed && <span className="badge ok">Completed</span>}
                  {st === 'today' && <span className="badge cy">Today</span>}
                  {st === 'missed' && <span className="badge bad">{moved} moved on</span>}
                </button>
                {isOpen && <>
                  {moved > 0 && <div className="row meta">{moved} unfinished task(s) moved to a later day{state.graceMinutes ? ' (small leftovers fold into the next day)' : '; later days shifted by one day'}.</div>}
                  {ids.length === 0 && moved === 0 && <div className="row meta">{tab === 'all' || tab === 'day' ? 'Empty — everything here is done.' : 'No matching tasks.'}</div>}
                  {ids.map((id) => {
                    const { task, day } = taskIndex.get(id)!; const done = !!state.completions[id]; const over = !done && (sch.baseline.get(day.dayNo) ?? day.date) < today; const m = state.meta[id] || {};
                    return (
                      <div key={id} className={'row ' + (done ? 'done ' : '') + (over ? 'overdue' : '')}>
                        <input type="checkbox" className="ck" checked={done} onChange={() => toggle(id)} aria-label={`Mark ${task.title} complete`} />
                        <button className="ttl" onClick={() => setLv(id)}>{task.title}
                          <div className="meta"><span className="badge">{task.type}</span><span className="num">{task.est} min</span><span title={`Original roadmap date: ${fmt(day.date, { day: 'numeric', month: 'short', year: 'numeric' })}`}>Day {day.dayNo} · {fmt(sch.taskDate.get(id) ?? day.date)}</span>
                            {over && <span className="badge warn">overdue</span>}{done && <span className="badge ok">done {fmt(studyDate(state.completions[id], tz, roll))}</span>}{s.ahead.includes(id) && <span className="badge cy">done ahead of plan</span>}{m.resourceUrl && <span>🔗</span>}{m.note && <span>📝</span>}</div></button>
                        <button className={'star ' + (m.starred ? 'on' : '')} aria-pressed={!!m.starred} aria-label="Toggle revision marker" onClick={() => setMeta(id, { ...m, starred: !m.starred })}>★</button>
                      </div>); })}
                </>}
              </section>); })}
        </main>

        <aside className="card right pad stack" aria-label="Progress summary">
          <div><div className="meta">Overall</div><div className="big num">{overallPct}%</div>
            <div className="bar"><i style={{ width: overallPct + '%' }} /></div>
            <div className="kv" style={{ marginTop: 6 }}><span>Tasks</span><b className="num">{doneIds.length}/{totalTasks}</b></div>
            <div className="kv"><span>Minutes</span><b className="num">{doneMin}/{totalMin}</b></div></div>
          <hr style={{ borderColor: 'var(--line)' }} />
          <div><div className="meta">Today · {fmt(today, { weekday: 'long', day: 'numeric', month: 'short' })}</div>
            <div className="kv"><span>Planned</span><b className="num">{ts ? `${ts.total} tasks · ${plannedToday} min` : '—'}</b></div>
            <div className="kv"><span>Daily completion</span><b className="num">{ts ? ts.pct + '%' : '—'}</b></div>
            <div className="kv"><span>Done today (actual)</span><b className="num">{minToday} / {TARGET} min</b></div>
            <div className="bar t"><i style={{ width: Math.min(100, (minToday / TARGET) * 100) + '%' }} /></div>
            {minToday > TARGET && <div className="meta" style={{ color: 'var(--ok)', marginTop: 4 }}>+{minToday - TARGET} min extra above the 3-hour target 🎉</div>}
            {minToday < TARGET && <div className="meta" style={{ marginTop: 4 }}>{TARGET - minToday} min to reach today's 3-hour target</div>}
          </div>
          <hr style={{ borderColor: 'var(--line)' }} />
          <div><div className="kv"><span>Original finish</span><b className="num">{fmt(sch.originalFinish, { day: 'numeric', month: 'short', year: 'numeric' })}</b></div>
            <div className="kv"><span>Projected finish</span><b className="num" style={{ color: delayed ? 'var(--bad)' : 'var(--ok)' }}>{fmt(sch.projectedFinish, { day: 'numeric', month: 'short', year: 'numeric' })}</b></div>
            {sch.baselineFinish !== sch.originalFinish && <div className="kv"><span>Baseline (your rest days)</span><b className="num">{fmt(sch.baselineFinish, { day: 'numeric', month: 'short', year: 'numeric' })}</b></div>}
            {sch.reclaimedCount > 0 && <div className="meta" style={{ color: 'var(--ok)' }}>{sch.reclaimedCount} day(s) recovered by working ahead</div>}
            <div style={{ marginTop: 8 }}>{aheadBy > 0 && delayed === 0 ? <span className="badge ok">Ahead by {aheadBy} day{aheadBy > 1 ? 's' : ''}</span> : delayed > 0 ? <span className="badge bad">Delayed by {delayed} day{delayed > 1 ? 's' : ''}</span> : <span className="badge ok">On schedule</span>}</div></div>
          <hr style={{ borderColor: 'var(--line)' }} />
          <details><summary style={{ cursor: 'pointer' }}>Schedule settings</summary>
            <div className="stack" style={{ marginTop: 10 }}>
              <div><div className="meta">Rest days (no study scheduled)</div>
                <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>{['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((l, i) => {
                  const on = state.restDays.includes(i);
                  return <button key={i} style={{ flex: 1, minWidth: 0, padding: '4px 0' }} className={'chip ' + (on ? 'today' : '')} aria-pressed={on} aria-label={['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][i]}
                    onClick={() => { const r = on ? state.restDays.filter((x) => x !== i) : [...state.restDays, i]; if (r.length < 7) setCfg({ restDays: r }); }}>{l}</button>; })}</div></div>
              <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <input type="checkbox" checked={state.refill} onChange={(e) => setCfg({ refill: e.target.checked })} style={{ marginTop: 4 }} />
                <span><b>Keep days full (refill)</b><div className="meta">If you finish part of a future day early, that day is topped up with the next tasks in order so it's a full day again. Today's list never grows. Finish dates can move earlier.</div></span></label>
              <div><label className="meta" htmlFor="gm">Small-leftover tolerance (minutes)</label>
                <input id="gm" className="f" type="number" min={0} max={120} step={5} value={state.graceMinutes} onChange={(e) => setCfg({ graceMinutes: Math.max(0, Math.min(120, +e.target.value || 0)) })} />
                <div className="meta">Leftovers up to this size fold into the next day instead of delaying the plan. 0 = strict.</div></div>
              <div><label className="meta" htmlFor="ds">Day rolls over at</label>
                <select id="ds" className="f" value={state.dayStartHour} onChange={(e) => setCfg({ dayStartHour: +e.target.value })}>
                  {[0, 1, 2, 3, 4, 5, 6].map((h) => <option key={h} value={h}>{h === 0 ? 'Midnight' : `${h}:00 AM`}</option>)}</select>
                <div className="meta">Late-night study before this hour counts for the previous day.</div></div>
            </div></details>
          <hr style={{ borderColor: 'var(--line)' }} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn" onClick={exportJson}>Export</button>
            <button className="btn" onClick={() => file.current?.click()}>Import</button>
            <button className="btn d" onClick={reset}>Reset progress</button>
            <input ref={file} type="file" accept="application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = ''; }} />
          </div>
          <div className="meta">Roadmap verified: {check.actual.sprints} sprints · {check.actual.days} days · {check.actual.tasks} tasks · {check.actual.minutes} min · {tz}</div>
        </aside>
      </div>

      {lvTask && <LearningView task={lvTask.task} dayLabel={`Day ${lvTask.day.dayNo} · ${fmt(lvTask.day.date)}`} done={!!state.completions[lv!]} doneOn={state.completions[lv!] ? studyDate(state.completions[lv!], tz, roll) : undefined} today={today} onBackdate={(d) => backdate(lv!, d)} meta={state.meta[lv!] || {}}
        onMeta={(m) => setMeta(lv!, m)} onToggle={() => toggle(lv!)} onClose={() => setLv(null)} />}
      {showAuth && (
        <div className="modal" onClick={() => setShowAuth(false)}><div className="card pad stack" style={{ width: 380 }} onClick={(e) => e.stopPropagation()}>
          <b>Sign in</b>
          <button className="btn p" onClick={google}>Continue with Google</button>
          <div className="meta" style={{ textAlign: 'center' }}>or use email</div>
          <input className="f" type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          <input className="f" type="password" autoComplete="current-password" placeholder="Password (8+ characters)" value={pw} onChange={(e) => setPw(e.target.value)} />
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn p" style={{ flex: 1 }} onClick={pwSignIn} disabled={!email || !pw}>Sign in</button>
            <button className="btn" style={{ flex: 1 }} onClick={pwSignUp} disabled={!email || !pw}>Create account</button>
          </div>
          <button className="btn" onClick={signIn} disabled={!email}>Email me a magic link instead</button></div></div>)}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

/** Render only in the browser: the page depends on the real current date, so server-rendered HTML would never match. */
export default function App() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return <div className="app"><div className="empty" style={{ marginTop: 80 }}>Loading your schedule…</div></div>;
  return <Dashboard />;
}
