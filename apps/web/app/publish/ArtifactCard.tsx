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
  icon?: StateIcon;
  image?: string;
  date?: number;
  children?: ReactNode;
}

const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});

export function ArtifactCard({ id, title, author, description, icon, image, date, children }: CardProps) {
  const tint = icon ? colors[icon.color as keyof typeof colors] : "#99c8aa";
  return <article className="artifact-card">
    <div className="card-image" style={{ backgroundColor: `color-mix(in srgb, ${tint} 30%, white)` }}>
      {image ? <img loading={id ? "lazy" : "eager"} src={image} alt="" width="800" height="450" />
        : icon ? <StateAvatar icon={icon} size={140} />
        : <svg width="68" height="68" viewBox="0 0 28 28" aria-hidden="true">
          <path fill="#245946" d="M1 8 9 3v17l-8 5zM19 8l8-5v17l-8 5z" />
          <path fill="#84af92" d="m10 3 8 5v17l-8-5z" />
        </svg>}
    </div>
    <div className="card-caption">
      {icon && image && <StateAvatar icon={icon} size={52} />}
      <div>
        <h2>{id ? <Link to={viewerPath(id)}>{title}</Link> : title || "Untitled"}</h2>
        <div className="byline">
          {author && <span>{author}</span>}
          {date !== undefined && <time dateTime={new Date(date).toISOString()}>{dateFormat.format(date)}</time>}
        </div>
      </div>
    </div>
    {description && <p>{description}</p>}
    {children}
  </article>;
}
