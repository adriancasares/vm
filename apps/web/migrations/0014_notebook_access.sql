-- Generated from app/server/store/migrations/0014_notebook_access.ts by `pnpm db:generate`. Do not edit.
create table "notebook_access" ("digest" text not null primary key, "owner_id" text not null references "user" ("id") on delete cascade, "notebook_id" text not null, "worker_id" text, "scopes" text not null, "expires" bigint not null);
create index "notebook_expiry" on "notebook_access" ("expires");
create index "notebook_grants" on "notebook_access" ("owner_id", "notebook_id");
