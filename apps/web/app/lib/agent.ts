/** Discovery itself never starts a session. Only POST issues credentials. */
export function editingLinks(origin: string, modelId: string) {
  const id = encodeURIComponent(modelId);
  return {
    edit: origin + "/api/v1/models/" + id + "/edit",
    guide: origin + "/docs/agents?model=" + id,
  };
}
