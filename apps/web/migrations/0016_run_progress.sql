-- Generated from app/server/store/migrations/0016_run_progress.ts by `pnpm db:generate`. Do not edit.
alter table "notebook_run" add column "started_at" bigint;
alter table "notebook_run" add column "finished_at" bigint;
alter table "notebook_run" add column "progress" text;
