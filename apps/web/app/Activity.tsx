import { useEffect } from "react";
import { useFetcher, useLocation } from "react-router";
import { Star } from "lucide";
import { Icon } from "./notebook/Icon";

// Only a mounted viewer counts. Hover prefetches never write history.
export function useRecordView(id?: string) {
  useEffect(() => {
    if (id) void fetch("/api/v1/library", {
      method: "POST", body: new URLSearchParams({ intent: "view", id }), keepalive: true,
    }).catch(() => {});
  }, [id]);
}

export function StarButton({ id, title, saved }: { id: string; title: string; saved: boolean }) {
  const location = useLocation();
  const star = useFetcher<{ ok?: boolean }>({ key: "star-" + location.key + id });
  const selected = star.formData ? star.formData.get("intent") === "star" : saved;
  return <star.Form method="post" action="/api/v1/library" preventScrollReset className="save-item">
    <input type="hidden" name="id" value={id} />
    <button name="intent" value={selected ? "unstar" : "star"} aria-label={"Star " + title}
      aria-pressed={selected} title={selected ? "Remove star" : "Star"} disabled={star.state !== "idle"}>
      <Icon shape={Star} />
    </button>
    {star.data && !star.data.ok && <small role="alert">Couldn’t save star</small>}
  </star.Form>;
}
