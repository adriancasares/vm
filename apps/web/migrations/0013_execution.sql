-- Generated from app/server/store/migrations/0013_execution.ts by `pnpm db:generate`. Do not edit.
create table "personal_worker" ("id" text not null primary key, "owner_id" text not null, "name" text not null, "digest" text not null unique, "last_seen" bigint);
create index "worker_owner" on "personal_worker" ("owner_id");
create table "notebook_run" ("id" text not null primary key, "owner_id" text not null, "worker_id" text not null, "notebook_id" text not null, "revision" text not null, "created_at" bigint not null, "status" text not null, "plan" text, "lease" text, "expires" bigint, "error" text, "outputs" text, "output_prefix" text);
create index "worker_queue" on "notebook_run" ("owner_id", "worker_id", "status", "created_at");
create index "run_history" on "notebook_run" ("owner_id", "notebook_id", "created_at");
