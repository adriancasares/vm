-- Generated from app/server/store/migrations/0005_dataset_inputs.ts by `pnpm db:generate`. Do not edit.
create table "dataset_input" ("ticket" text primary key, "owner_id" text not null, "dataset_id" text not null, "expires" bigint not null);
create index "dataset_input_expiry" on "dataset_input" ("expires");
