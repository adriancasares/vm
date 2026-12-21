-- Generated from app/server/store/migrations/0010_edit_sessions.ts by `pnpm db:generate`. Do not edit.
create table "edit_session" ("id" text not null primary key, "digest" text not null unique, "parent_key" text references "apikey" ("id") on delete cascade, "artifact_id" text not null, "base_hash" text, "fork_hash" text, "remaining" integer not null, "expires" bigint not null);
create index "edit_expiry" on "edit_session" ("expires");
create index "edit_parent" on "edit_session" ("parent_key");
create table "edit_revision" ("session_id" text not null references "edit_session" ("id") on delete cascade, "hash" text not null, "source" text not null, "created_at" bigint not null, constraint "edit_revision_pk" primary key ("session_id", "hash"));
create table "edit_budget" ("bucket" text not null primary key, "uses" integer not null, "expires" bigint not null);
