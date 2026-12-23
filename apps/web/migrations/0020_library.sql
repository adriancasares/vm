-- Generated from app/server/store/migrations/0020_library.ts by `pnpm db:generate`. Do not edit.
create table "library_activity" ("user_id" text not null references "user" ("id") on delete cascade, "content_id" text not null, "starred" bigint default 0 not null, "viewed" bigint default 0 not null, constraint "library_key" primary key ("user_id", "content_id"));
insert into library_activity (user_id, content_id, starred)
      select user_id, artifact_id, created_at from artifact_star
      where user_id in (select id from "user");
