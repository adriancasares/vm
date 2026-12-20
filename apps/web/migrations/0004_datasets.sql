-- Generated from app/server/store/migrations/0004_datasets.ts by `pnpm db:generate`. Do not edit.
create table "dataset" ("id" text primary key, "owner_id" text not null, "name" text not null, "bytes" integer not null, "rows" integer not null, "columns" integer not null, "status" text not null, "created_at" bigint not null);
create index "dataset_owner_id" on "dataset" ("owner_id", "created_at");
create index "dataset_status" on "dataset" ("status", "created_at");
