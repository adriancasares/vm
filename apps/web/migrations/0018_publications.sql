-- Generated from app/server/store/migrations/0018_publications.ts by `pnpm db:generate`. Do not edit.
create table "publication" ("id" text not null primary key, "owner_id" text not null, "notebook_id" text not null, "kind" text not null, "uid" text, "output" text, "title" text not null, "description" text not null, "visibility" text not null, "sharing" text not null, "version" integer not null, "updated_at" bigint not null);
create index "publication_source" on "publication" ("owner_id", "notebook_id");
create index "publication_catalog" on "publication" ("kind", "visibility", "updated_at");
create table "publication_release" ("publication_id" text not null references "publication" ("id") on delete cascade, "version" integer not null, "revision" text not null, "snapshot" text not null, "created_at" bigint not null, constraint "release_version" primary key ("publication_id", "version"));
create table "frozen_input" ("id" text not null primary key, "owner_id" text not null, "object_key" text not null);
