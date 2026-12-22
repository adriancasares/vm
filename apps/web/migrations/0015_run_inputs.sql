-- Generated from app/server/store/migrations/0015_run_inputs.ts by `pnpm db:generate`. Do not edit.
alter table "notebook_run" add column "input_versions" text;
