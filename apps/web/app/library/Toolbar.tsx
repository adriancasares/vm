import { Link, useLocation } from "react-router";
import { ChartNoAxesCombined, Files, LayoutGrid, NotebookText, Star, Table2 } from "lucide";
import { Icon } from "../notebook/Icon";
import "./library.css";

export function Toolbar({ personal }: { personal: boolean }) {
  const { pathname, search } = useLocation();
  const params = new URLSearchParams(search);
  const selected = personal ? pathname.endsWith("/files") ? "files" : params.get("tab") ?? "published"
    : params.get("type") ?? "all";
  const links = personal ? [
    ["published", "Published", "/library", LayoutGrid],
    ["starred", "Starred", "/library?tab=starred", Star],
    ["files", "Files", "/library/files", Files],
  ] as const : [
    ["all", "All", "/", LayoutGrid], ["artifact", "Artifacts", "/?type=artifact", ChartNoAxesCombined],
    ["dataset", "Datasets", "/?type=dataset", Table2], ["notebook", "Notebooks", "/?type=notebook", NotebookText],
  ] as const;
  return <div className="browse-bar">
    <nav aria-label={personal ? "Library sections" : "Content type"}>
      {links.map(([value, label, to, shape]) =>
        <Link key={value} to={to} aria-current={selected === value ? "page" : undefined} preventScrollReset>
          <Icon shape={shape} />{label}
        </Link>)}
    </nav>
  </div>;
}
