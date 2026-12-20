-- Generated from app/server/store/migrations/0006_artifact_stars.ts by `pnpm db:generate`. Do not edit.
create table "artifact_star" ("user_id" text not null, "artifact_id" text not null, "created_at" bigint not null, constraint "artifact_star_pk" primary key ("user_id", "artifact_id"));
create index "artifact_star_recent" on "artifact_star" ("user_id", "created_at");
