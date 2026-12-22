# TeamFlow progress checklist

Resume work from here across sessions. MVP scope agreed: 2–3 hours, core daily loop only.

## MVP (done)

- [x] Next.js 16 + Supabase project, local stack via Supabase CLI
- [x] Schema, RLS, write-only-through-RPC rules, server-side timestamps
- [x] Roles: admin, senior manager (team-scoped), supervisor (own data only)
- [x] Recurring engine: daily, working days, weekly (selected days), monthly (incl. 29–31), start/end dates
- [x] Idempotent + concurrency-safe generation, look-back recovery, pg_cron every 15 min, manual Sync
- [x] Pause / resume / archive templates without touching history or backfilling
- [x] Supervisor board: 4 columns, drag-and-drop, one-click complete, mobile status select, keyboard DnD,
      optimistic updates with rollback, blocker reason prompt, reopen reason, undo, drawer with comments
      and history, collapsible columns, filters, sort, search, list view, quick add per column
- [x] Team Board: swimlanes, consolidated Kanban, management table; live via Supabase Realtime
- [x] Bulk assignment (one independent task per supervisor)
- [x] Management dashboard: KPI cards, Needs Attention, live activity, supervisor table with vs-previous,
      2 charts, period + required-only filters
- [x] Personal dashboard (also viewable by management per supervisor), Start my day
- [x] Excuse task (leave / cancellation) excluded from KPIs
- [x] Seed: 6 users, 11 recurring deliverables each, ~60 days of history
- [x] Username logins; admin User Management (create, reset password, role, deactivate); change own password
- [x] Team time zone + working days (Settings), per-person local time display, DST-safe
- [x] Edit recurring deliverables (today+future / future only), reschedule a single task
- [x] Larger Quick Add / task dialogs
- [x] 39 DB tests, lint, typecheck, production build, browser smoke test

## Next (deferred from full spec)

- [ ] Teams management screen
- [ ] Holidays and leave calendars, shift schedules
- [ ] Reports + CSV/Excel/PDF export, end-of-day snapshots, as-of reporting
- [ ] Notifications and reminders
- [ ] Calendar view
- [ ] Attachments (Supabase Storage + RLS), checklists
- [ ] Remaining charts, audit log UI, dark mode
- [ ] Full Playwright suite in CI
