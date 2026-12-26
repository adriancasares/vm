import captures from "virtual:preview-captures";
import { Icon } from "../notebook/Icon";
import { NotebookAvatar, notebookIcon } from "../notebook/NotebookAvatar";
import { thumbnailPath } from "../lib/urls";
import type { Item } from "../server/library";
import { ChartNoAxesCombined, Files, NotebookText, Table2 } from "lucide";
import "./preview.css";

export const types = { artifact: ChartNoAxesCombined, dataset: Table2, notebook: NotebookText, file: Files };
type PreviewItem = Pick<Item, "id" | "kind" | "icon" | "notebookId" | "thumbnail">;

/** What a release looks like. The chart or map alone, without its heading or controls. */
export interface Capture {
  image?: string;
  /** The same image at card widths, as a srcset. */
  sizes?: string;
  /** A square version without hairlines, for list rows. */
  small?: string;
  text?: string;
  table?: { columns: string[]; rows: string[][] };
}

// IDs such as 01069 are text, so one leading zero keeps its whole column on the left.
const isNumber = (value: string) => /^[-+−]?(0|[1-9][\d,]*)?(\.\d+)?%?$/.test(value);

function Rows({ table: { columns, rows } }: { table: NonNullable<Capture["table"]> }) {
  const numeric = columns.map((_, i) => rows.every(row => isNumber(row[i])) || undefined);
  return <table>
    <thead><tr>{columns.map((name, i) => <th key={i} data-number={numeric[i]}>{name}</th>)}</tr></thead>
    <tbody>{rows.map((row, i) => <tr key={i}>{row.map((value, j) =>
      <td key={j} data-number={numeric[j]}>{value}</td>)}</tr>)}</tbody>
  </table>;
}

/** The avatar shown on the item's own page. Datasets and files have none. */
function Avatar({ item, size }: { item: PreviewItem; size: number }) {
  // An owner's notebook page takes its avatar from the working copy.
  const id = item.kind === "notebook" ? item.notebookId ?? item.id : item.id;
  return <NotebookAvatar icon={item.icon ?? notebookIcon(id)} size={size} />;
}

const hasAvatar = (item: PreviewItem) => item.kind === "notebook" || item.kind === "artifact";

/** Sits beside a card's title. Shows the type instead when the avatar already fills the cover. */
export function CardIcon({ item }: { item: Item }) {
  const { image, text, table } = captures[item.id] ?? {};
  const covered = item.thumbnail || image || (item.kind === "notebook" && (text || table));
  return <span className="card-icon" aria-hidden="true">
    {hasAvatar(item) && covered ? <Avatar item={item} size={34} /> : <Icon shape={types[item.kind]} />}
  </span>;
}

/**
 * The cover for a card, or a square mark for rows and compact cards.
 * `source` borrows the preview of a release, e.g. for the notebook it came from.
 */
export function ContentPreview({ item, source = item, small = false }: { item: PreviewItem; source?: Pick<Item, "id" | "thumbnail">; small?: boolean }) {
  const { image, sizes, small: mark, text, table } = captures[source.id] ?? {};
  // An image chosen by the author always wins.
  const src = source.thumbnail ? thumbnailPath(source.id, source.thumbnail) : small ? mark ?? image : image;
  const book = item.kind === "notebook";
  // Lazy images can take their size from the layout. Older browsers use the fallback.
  const picture = src && <img className="preview-image" src={src} alt="" loading="lazy"
    {...(!small && src === image && sizes && { srcSet: sizes, sizes: `auto, ${book ? 230 : 350}px` })} />;

  if (small && picture) return <span className="preview-mark" aria-hidden="true">
    {picture}{hasAvatar(item) && <span><Avatar item={item} size={24} /></span>}
  </span>;
  if (!small && book && (picture || table || text)) return <div className="preview-sheet" aria-hidden="true">
    {text && <div className="preview-text" data-alone={!picture && !table || undefined}>{text}</div>}
    {picture || (table && <Rows table={table} />)}
  </div>;
  if (!small && picture) return picture;
  if (!small && table) return <div className="preview-rows" aria-hidden="true"><Rows table={table} /></div>;
  if (hasAvatar(item)) return <Avatar item={item} size={78} />;
  return <Icon shape={types[item.kind]} />;
}
