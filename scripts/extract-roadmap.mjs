// Normalises data/source.json -> data/roadmap.json (lossless for the fields the app uses).
import fs from 'node:fs'; import crypto from 'node:crypto';
const raw = fs.readFileSync(new URL('../data/source.json', import.meta.url));
const src = JSON.parse(raw);
const sprints = src.roadmap.map((s) => ({
  sprintNo: s.sprint_no, sprintId: s.sprint_id, start: s.planned_start_date, end: s.planned_end_date,
  days: s.days.map((d) => ({
    dayNo: d.plan_day_no, sprintDayNo: d.sprint_day_no, date: d.calendar_date, estMinutes: d.est_minutes,
    tasks: d.tasks.map((t) => ({
      id: t.task_id, title: t.content_name, type: t.type, est: t.est_minutes, revision: t.is_revision,
      slug: t.slug, subjectSlug: t.subject_slug, contentSlug: t.content_slug,
    })),
  })),
}));
const out = { sourceSha256: crypto.createHash('sha256').update(raw).digest('hex'), slug: src.slug,
  name: src.header.display_name, start: src.header.start_date, originalFinish: src.header.initial_completion_date, sprints };
fs.writeFileSync(new URL('../data/roadmap.json', import.meta.url), JSON.stringify(out));
console.log('ok', sprints.length, 'sprints');
