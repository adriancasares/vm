-- Generated from app/server/store/migrations/0009_chat_exchange.ts by `pnpm db:generate`. Do not edit.
alter table "chat_reply" add column "snapshot" text;
alter table "chat_reply" add column "digest" text;
create unique index "chat_reply_digest" on "chat_reply" ("digest");
