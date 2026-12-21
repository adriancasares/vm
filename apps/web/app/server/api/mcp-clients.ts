// Pre-register the published metadata IDs and exact callbacks. Only these
// identities are supported. Verify both with scripts/check-mcp-clients.mjs.
const chatgpt = {
  name: "ChatGPT", id: "https://chatgpt.com/oauth/client.json",
  callback: "https://chatgpt.com/connector_platform_oauth_redirect",
};
const claude = {
  name: "Claude", id: "https://claude.ai/oauth/mcp-oauth-client-metadata",
  callback: "https://claude.ai/api/mcp/auth_callback",
};
export const registeredClients = [chatgpt, claude];
export const predefined = { ...chatgpt, id: "models-chatgpt" };

export function publicClient(id: string | null) {
  return registeredClients.find(client => client.id === id);
}
