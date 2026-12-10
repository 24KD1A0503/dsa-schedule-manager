# DSA Schedule Manager

Independent study tracker for the "Crack DSA" roadmap (10 sprints · 67 days · 496 tasks · 11,236 min).
Next.js 14 + TypeScript, Supabase (Postgres + Auth + RLS) for progress. Not affiliated with Planly; no Planly assets or invented URLs.

## Architecture
- `data/source.json` – the original export (never edited). `scripts/extract-roadmap.mjs` → `data/roadmap.json` (normalised, SHA-256 recorded). The loaded roadmap is deep-frozen and validated on startup (counts + unique IDs).
- **User data is separate**: `completions {taskId → real ISO timestamp}`, notes, links, stars, start date, timezone.
- `lib/scheduler.ts` – one pure, deterministic engine shared by every device (and by tests). Same inputs ⇒ same schedule everywhere. The DB stores a cached `projected_finish`/`delay_days` for reference.
- Persistence: Supabase when configured; localStorage is only an offline cache. Without env vars the app runs in clearly-labelled local-only mode.

## Scheduling algorithm
Slots = original roadmap days, one calendar day each, starting at the start date (original `2026-10-13`, or a rebased date). For each *closed* day (date < today in `Asia/Kolkata`), in order:
1. `left` = tasks in that slot not completed on or before that day.
2. If `left` is non-empty, insert a **new carry slot** on the next day containing only `left`; every later slot shifts +1 day. Days are never merged (no 360-min days).
3. Early completions only stamp the task with its real time; minutes count on the day actually done. Nothing is pulled into today, and completed days stay visible as completed/empty.
4. Projected finish = date of the last slot (or the final completion date once all tasks are done). Delay = projected − original finish.

A task is *overdue* if its source day is before today and it is not done; *delayed* if its scheduled date is later than its source date.

> Note: with no progress, today's real date (Dec 2026) is ~57 days after the roadmap start, so the honest schedule shows a large delay. A banner offers **Start tracking from today** (sets `startDate`; original dates remain visible).

## Local setup
```bash
npm install
cp .env.example .env.local     # fill Supabase values, or leave blank for local-only mode
npm run dev                    # http://localhost:3000
npm test                       # 15 tests: counts, the 5 required scenarios, timezone, catch-up, grace, rest days, rollover, refill
npm run typecheck && npm run build
```
Env vars: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_TZ` (default `Asia/Kolkata`), `NEXT_PUBLIC_DEV_SIM` (`true` shows the dev-only date simulator; never in production).

## Database (Supabase – simplest option)
1. Create a project at supabase.com.
2. SQL Editor → run `0001_init.sql`, `0002_settings.sql`, then `0003_refill.sql` (tables `schedule_state`, `task_progress`, `completion_events`, with row-level security so users only see their own rows).
3. Authentication → Providers: enable Email (magic link). URL Configuration: add your local and Vercel URLs as Site URL / redirect URLs.
4. Copy Project URL and anon key from Settings → API into `.env.local`.

## Deploy to Vercel
1. Push to GitHub, "Add New Project" in Vercel, import the repo (framework: Next.js auto-detected).
2. Add the env vars above (without `NEXT_PUBLIC_DEV_SIM`).
3. Deploy, then add the production URL to Supabase redirect URLs.

## Schedule settings (Settings panel)
- **Catch-up credit (always on):** when delayed, a *fully finished* future day is reclaimed, freeing one delayed day (never earlier than baseline). Partly done future days don't count.
- **Keep days full (refill, off by default):** each day is rebuilt from the tasks still undone at the start of that day: the leftovers of its own block, then the next tasks in order, up to that block's original minutes. Finish part of tomorrow early and tomorrow becomes a full day again after rollover; finishing work ahead pulls the finish date earlier ("Ahead by N days"). Today's list never grows, and with no early work it produces exactly the normal schedule. Early-done tasks are shown on the day you did them as "done ahead of plan".
- **Rest days:** weekdays with no study; slots skip them and they don't count as delay.
- **Small-leftover tolerance:** leftovers ≤ N min fold into the next day instead of shifting the plan. Default 0 = strict.
- **Day rollover hour:** e.g. 4 AM, so late-night study counts for the previous day.
- **Back-dating:** open a completed topic and change its completion date.
- **Clock check:** device clock is compared with the server's; server time is used if they differ by >5 min.
- **Offline:** failed cloud writes are queued and retried on reconnect/focus; app refreshes from the cloud on tab focus.
- **Server view:** `GET /api/schedule` (Bearer access token) returns the schedule computed server-side with the same engine.

## Features
Sprint/day navigation · Today / Upcoming / Overdue / Completed / All filters · search · collapsible days · 180-min target with extra-minutes display · original vs projected finish · export/import JSON backup (checks roadmap hash) · reset with confirmation · Learning View (own links only; iframe with "Open resource" fallback) · global error boundary with clear-cache recovery.
