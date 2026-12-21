export function guideModel(url: URL) {
  const id = url.searchParams.get("model");
  return id && /^[A-Za-z0-9_-]{1,128}$/.test(id) ? id : null;
}

export function guideMarkdown(modelId: string | null) {
  return "/docs/agents.md" + (modelId ? "?model=" + encodeURIComponent(modelId) : "");
}

/** Discovery itself never starts a session. Only POST issues credentials. */
export function editingLinks(origin: string, modelId: string) {
  const id = encodeURIComponent(modelId);
  return {
    edit: origin + "/api/v1/models/" + id + "/edit",
    markdown: origin + guideMarkdown(modelId),
    guide: origin + "/docs/agents?model=" + id,
  };
}
