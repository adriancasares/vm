import type { StateIcon } from "@models/protocol";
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
  status?: ReactNode;
  icon?: StateIcon;
  image?: string;
  date?: number;
  children?: ReactNode;
}

const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});

export function ArtifactCard({ id, title, author, status, description, icon, image, date, children }: CardProps) {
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
    <div className="card-caption">
      <h2 title={title}>{id ? <Link to={viewerPath(id)}>{title}</Link> : title || "Untitled"}</h2>
      <p>{description}</p>
      <div className="byline">
        {icon && image && <StateAvatar icon={icon} size={22} />}
        {status ?? (author && <span>{author}</span>)}
        {date !== undefined && <time dateTime={new Date(date).toISOString()}>{dateFormat.format(date)}</time>}
      </div>
    </div>
    {id && status && <button className="card-more" type="button" aria-label={`Show actions for ${title}`}
      onClick={event => event.currentTarget.focus()}>
      <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
        <circle cx="4" cy="10" r="1.6" /><circle cx="10" cy="10" r="1.6" /><circle cx="16" cy="10" r="1.6" />
      </svg>
    </button>}
    {id && <div className="card-tools">
      {/* The title link covers the card, including this cue. */}
      <span aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
        View
      </span>
      {children}
    </div>}
  </article>;
}
