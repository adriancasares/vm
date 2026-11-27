-- Generated from app/server/store/migrations/0001_artifacts.ts by `pnpm db:generate`. Do not edit.
create table "artifact" ("id" text not null primary key, "owner_id" text not null, "title" text not null, "visibility" text not null, "runtime" text not null, "entry" text not null, "draft_hash" text, "published_hash" text, "forked_from" text, "created_at" bigint not null, "updated_at" bigint not null);
create index "artifact_owner_updated_idx" on "artifact" ("owner_id", "updated_at");
create table "revision" ("artifact_id" text not null, "hash" text not null, "author_id" text not null, "message" text, "created_at" bigint not null, "files" text not null, constraint "revision_pk" primary key ("artifact_id", "hash"));
create table "revision_file" ("artifact_id" text not null, "hash" text not null, "path" text not null, "source" text not null, constraint "revision_file_pk" primary key ("artifact_id", "hash", "path"));
