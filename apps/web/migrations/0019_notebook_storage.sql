-- Generated from app/server/store/migrations/0019_notebook_storage.ts by `pnpm db:generate`. Do not edit.
alter table "notebook_run" add column "storage_version" integer;
alter table "notebook_run" add column "retained" text;
alter table "notebook_run" add column "pending_delete" text;
create unique index "notebook_storage_version" on "notebook_run" ("owner_id", "notebook_id", "storage_version");
