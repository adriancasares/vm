-- Generated from app/server/store/migrations/0012_notebooks.ts by `pnpm db:generate`. Do not edit.
create table "notebook_revision" ("id" text not null, "version" integer not null, "owner_id" text not null references "user" ("id") on delete cascade, "entry" text not null, "title" text not null, "files" text not null, "created_at" bigint not null, constraint "notebook_version" primary key ("id", "version"));
create index "notebook_owner" on "notebook_revision" ("owner_id", "id", "version");
