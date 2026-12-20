-- Generated from app/server/store/migrations/0007_agent_codes.ts by `pnpm db:generate`. Do not edit.
create table "agent_code" ("digest" text primary key, "challenge" text not null, "resource" text not null, "owner_id" text not null references "user" ("id") on delete cascade, "artifact_id" text not null, "scope" text not null, "expires" bigint not null);
create index "agent_code_expiry" on "agent_code" ("expires");
