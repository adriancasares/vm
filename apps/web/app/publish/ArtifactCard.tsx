import type { ArtifactMeta, StateIcon } from "@models/protocol";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { viewerPath } from "../lib/urls";
import { colors } from "./options";
import { StateAvatar } from "./StateAvatar";
import "./card.css";

interface CardProps {
  id?: string;
  title: string;
  description?: string;
  author?: string | null;
  publication?: Pick<ArtifactMeta, "visibility" | "publishedHash" | "draftHash">;
  icon?: StateIcon;
  image?: string;
  date?: number;
  star?: ReactNode;
  children?: ReactNode;
}

const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});

export function ArtifactCard({ id, title, author, publication, description, icon, image, date, star, children }: CardProps) {
  const published = publication?.publishedHash;
  // Only public releases use the lightweight viewer loader. Opening a draft can compile it.
  const publicRelease = !publication || (publication.visibility === "public" && published);
  const changed = published && publication.draftHash !== published;
  const tint = icon ? colors[icon.color as keyof typeof colors] : "#99c8aa";
  return <article className="artifact-card">
    <div className="card-image" style={{ backgroundColor: `color-mix(in srgb, ${tint} 30%, white)` }}>
      {image ? <img loading={id ? "lazy" : "eager"} src={image} alt="" width="800" height="450" />
        : icon ? <StateAvatar icon={icon} size={140} />
        : <svg width="48" height="48" viewBox="0 0 28 28" aria-hidden="true">
          <path fill="#245946" d="M1 8 9 3v17l-8 5zM19 8l8-5v17l-8 5z" />
          <path fill="#84af92" d="m10 3 8 5v17l-8-5z" />
        </svg>}
    </div>
    {publication && <span className={`publication-status ${published ? "published" : "draft"}`}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d={published ? "m2.5 8 3.5 3.5 7.5-7.5" : "M2 14l3.5-.8L14 4.7 11.3 2 2.8 10.5Z M9.5 4l2.5 2.5"} />
      </svg>
      {published ? "Published" : "Draft"}
    </span>}
    <div className="card-caption">
      <div className="card-title">
        <h2 title={title}>{id
          ? <Link to={viewerPath({ id, title })} prefetch={publicRelease ? "intent" : "none"}>{title}</Link>
          : title || "Untitled"}</h2>
        {star}
      </div>
      <p>{description}</p>
      <div className="byline">
        {icon && image && <StateAvatar icon={icon} size={22} />}
        {publication ? <>
          <span className="card-visibility">{publication.visibility}</span>
          {changed && <strong title="The published version is still live">New draft</strong>}
        </> : author && <span>{author}</span>}
        {date !== undefined && <time dateTime={new Date(date).toISOString()}>{dateFormat.format(date)}</time>}
      </div>
    </div>
    {id && publication && <button className="card-more" type="button" aria-label={`Show actions for ${title}`}
      onClick={event => event.currentTarget.focus()}>
      <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
        <circle cx="4" cy="10" r="1.6" /><circle cx="10" cy="10" r="1.6" /><circle cx="16" cy="10" r="1.6" />
      </svg>
    </button>}
    {id && publication && <div className="card-tools">{children}</div>}
  </article>;
}
