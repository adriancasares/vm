export function guideModel(url: URL) {
  const id = url.searchParams.get("model");
  return id && /^[A-Za-z0-9_-]{1,128}$/.test(id) ? id : null;
}

export function guidePath(modelId: string | null, format: "html" | "markdown" = "html") {
  return "/docs/agents" + (format === "markdown" ? ".md" : "") + (modelId ? "?model=" + encodeURIComponent(modelId) : "");
}

export const mcpEndpoint = (origin: string) => origin + "/mcp";

/** Discovery itself never starts a session. Only POST issues credentials. */
export function editingLinks(origin: string, modelId: string) {
  const id = encodeURIComponent(modelId);
  return {
    mcp: mcpEndpoint(origin),
    edit: origin + "/api/v1/models/" + id + "/edit",
    markdown: origin + guidePath(modelId, "markdown"),
    guide: origin + guidePath(modelId),
  };
}
