-- Generated from app/server/store/migrations/0008_chat_replies.ts by `pnpm db:generate`. Do not edit.
create table "chat_reply" ("artifact_id" text primary key references "artifact" ("id") on delete cascade, "owner_id" text not null, "code" text not null unique, "expires" bigint not null, "source" text);
create index "chat_reply_expiry" on "chat_reply" ("expires");
