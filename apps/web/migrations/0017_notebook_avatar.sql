-- Generated from app/server/store/migrations/0017_notebook_avatar.ts by `pnpm db:generate`. Do not edit.
create table "notebook_avatar" ("owner_id" text not null references "user" ("id") on delete cascade, "notebook_id" text not null, "icon" text not null, constraint "notebook_avatar_key" primary key ("owner_id", "notebook_id"));
