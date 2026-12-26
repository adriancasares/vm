import { useEffect, useState } from "react";
import type { CliDestination } from "@models/protocol";
import { localNotebookPath, notebookItemPath, viewerPath } from "./lib/urls";
import { destinations } from "./preview/client";
import type { PageLink } from "./ViewerHeader";

type Release = Pick<CliDestination, "id" | "title" | "kind" | "version" | "items" | "icon" | "resultsOnly"> & {
  thumbnail?: string;
};

export function versioned(path: string, version?: number) {
  return version ? path + (path.includes("?") ? "&" : "?") + "version=" + version : path;
}

export function releasePages(page: Release, historical?: number): PageLink[] {
  if (!page.version) return [];
  const base = viewerPath(page);
  const notebook = {
    kind: "notebook" as const,
    name: page.kind === "notebook" ? page.title : page.resultsOnly ? "Source" : "Full Notebook",
    path: base + (page.kind === "notebook" ? "" : "?view=notebook"),
  };
  const results = (page.items ?? []).map(item => ({ ...item, path: notebookItemPath(page, item) }));
  if (page.kind !== "notebook" && !(historical && page.kind === "artifact")) {
    results.unshift({ kind: page.kind, name: page.title, path: base });
  }
  return [notebook, ...results].map(({ kind, name, path }) => ({
    kind, name, path: versioned(path, historical), id: page.id, icon: path === base ? page.icon : undefined,
    label: kind !== "notebook" ? kind
      : page.kind === "notebook" ? (page.resultsOnly ? "Notebook" : "Full Notebook") : undefined,
    source: !historical && (path === base || kind === "notebook")
      ? { id: page.id, thumbnail: page.thumbnail } : { id: versioned(path, historical) },
  }));
}

export function localPage(project: string, title: string): PageLink {
  return { kind: "notebook", id: project.slice(-12), name: title, local: true,
    path: localNotebookPath(project), label: "Edit on your computer" };
}

// Keep navigation intact while switching between the editor and its publications.
// Only the paired preview can read project bindings. A published view can expand
// the account's existing receipts using the host alone.
let recent: { key: string; pages: PageLink[] } | undefined;

export function usePublishedPages(project?: string, account?: string, paired = false, reviewing = false) {
  const key = account && project && JSON.stringify([account, project]);
  const [list, setList] = useState(() => recent);
  useEffect(() => {
    if (!key || !project || !account || reviewing) return;
    let controller: AbortController;
    const refresh = () => {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      destinations(project, account, signal, paired).then(items => {
        if (signal.aborted) return;
        // Publication timestamps change when updating. Keep the order independent
        // of both the last edit and the currently selected view.
        const priority = { notebook: 0, artifact: 1, dataset: 2 };
        const pages = items.sort((a, b) => priority[a.kind] - priority[b.kind] || a.id.localeCompare(b.id)).flatMap(item =>
          releasePages(item).map(page => ({
            ...page,
            label: page.path === item.url
              ? "Published " + item.kind + " · v" + item.version + " · " + item.visibility
              : items.length > 1 ? (page.label ?? "Notebook") + " · " + item.title : page.label,
          })));
        recent = { key, pages };
        setList(recent);
      }).catch(() => { /* A disconnected site must not block local editing. */ });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => { controller.abort(); window.removeEventListener("focus", refresh); };
  }, [key, project, account, paired, reviewing]);
  return key && list?.key === key ? list.pages : [];
}
