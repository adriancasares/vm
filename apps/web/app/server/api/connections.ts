import { createHash } from "node:crypto";
import { mcpEndpoint } from "../../lib/agent";
import { bearerToken } from "../auth";
import { unauthorized } from "../http";
import { requireUser } from "../session";
import type { Services } from "../services";
import { newId } from "../store/id";
import { toMs } from "../store/schema";
import { accountAccess, requireGrant, type VerifiedGrant } from "./keys";
import { predefined, registeredClients } from "./mcp-clients";

const accessPrefix = "mdl_agent_mcp_";
const connectionSeconds = 90 * 86400;
const accessSeconds = 3600;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export type McpGrant = VerifiedGrant | {
  scope: "account"; ownerId: string; notebooks: boolean; parent: VerifiedGrant["parent"];
};

// The family secret is only present in refresh tokens. Both halves are random.
// Rotation replaces both bearer credentials without changing the session parent.
function credentials(family = newId(48)) {
  const access_token = accessPrefix + newId(48);
  const refresh_token = "mdl_refresh_" + family + "." + newId(48);
  return {
    family: digest(family),
    values: {
      access_digest: digest(access_token), refresh_digest: digest(refresh_token),
      access_expires: Date.now() + accessSeconds * 1000,
    },
    response: { access_token, refresh_token, token_type: "Bearer", expires_in: accessSeconds, scope: "model" },
  };
}

export async function connectAccount(s: Services, ownerId: string, client: string, name: string, resource: string, notebooks = false) {
  // This non-exported key anchors revocation and edit sessions. Its permissions
  // cannot pass the single-model key verifier or authenticate to the host.
  const parent = await s.auth.api.createApiKey({ body: {
    userId: ownerId, name, prefix: "mdl_agent_parent_", expiresIn: connectionSeconds,
    permissions: { account: notebooks ? ["models", "notebooks"] : ["models"] },
  } });
  const pair = credentials();
  await s.db.insertInto("mcp_connection").values({
    parent_key: parent.id, owner_id: ownerId, client, resource, family: pair.family,
    ...pair.values, expires: parent.expiresAt!.getTime(),
  }).execute();
  return pair.response;
}

// For clients that can't use OAuth, such as an app on this computer talking to
// localhost. There is no refresh token, so the access token lasts as long as its parent.
export async function issueAccountToken(s: Services, ownerId: string, name: string) {
  const resource = mcpEndpoint(new URL(s.env.BETTER_AUTH_URL).origin);
  const { access_token } = await connectAccount(s, ownerId, "token", name, resource, true);
  const row = await s.db.updateTable("mcp_connection").set(eb => ({ access_expires: eb.ref("expires").$castTo<number>() }))
    .where("access_digest", "=", digest(access_token)).returning(["parent_key", "expires"]).executeTakeFirstOrThrow();
  return { id: row.parent_key, name, scope: "workspace" as const, key: access_token, expiresAt: toMs(row.expires) };
}

// Only report account authorizations. A short-lived access token can be
// refreshed, and a manually named model key says nothing about its client.
export async function connectedProviders(request: Request, s: Services) {
  const { user } = await requireUser(request, s, { sessionOnly: true });
  const rows = await s.db.selectFrom("mcp_connection").select("client").distinct()
    .where("owner_id", "=", user.id)
    .where("resource", "=", mcpEndpoint(new URL(s.env.BETTER_AUTH_URL).origin))
    .where("expires", ">", Date.now()).execute();
  const ids = new Set(rows.map(row => row.client));
  const names = [...registeredClients, predefined].filter(client => ids.has(client.id)).map(client => client.name);
  return [...new Set(names)];
}

export async function refreshAccount(s: Services, token: string, client: string, resource: string) {
  const family = /^mdl_refresh_([a-zA-Z0-9]{48})\.[a-zA-Z0-9]{48}$/.exec(token)?.[1];
  if (!family) return null;
  const pair = credentials(family);
  const now = Date.now();
  const row = await s.db.updateTable("mcp_connection").set(pair.values)
    .where("family", "=", pair.family).where("refresh_digest", "=", digest(token))
    .where("client", "=", client).where("resource", "=", resource).where("expires", ">", now)
    .returning("expires").executeTakeFirst();
  if (!row) {
    // A stale token with the same secret family indicates reuse. Fail closed.
    await s.db.deleteFrom("mcp_connection").where("family", "=", pair.family)
      .where("client", "=", client).where("resource", "=", resource).execute();
    return null;
  }
  return { ...pair.response, expires_in: Math.min(accessSeconds, Math.ceil((toMs(row.expires) - now) / 1000)) };
}

export async function requireMcpGrant(request: Request, s: Services): Promise<McpGrant> {
  const token = bearerToken(request.headers);
  if (!token?.startsWith(accessPrefix)) return requireGrant(request, s, true);
  const resource = mcpEndpoint(new URL(s.env.BETTER_AUTH_URL).origin);
  if (new URL(request.url).origin !== new URL(resource).origin) throw unauthorized();
  const now = Date.now();
  const row = await s.db.selectFrom("mcp_connection").innerJoin("apikey", "apikey.id", "mcp_connection.parent_key")
    .select(["owner_id", "parent_key", "expires", "apikey.permissions"])
    .where("resource", "=", resource).where("access_digest", "=", digest(token))
    .where("access_expires", ">", now).where("expires", ">", now).executeTakeFirst();
  if (!row) throw unauthorized("Invalid or expired MCP connection.");
  const access = accountAccess(JSON.parse(row.permissions ?? "null"));
  if (!access) throw unauthorized("Invalid or expired MCP connection.");
  return { scope: "account", ownerId: row.owner_id, ...access, parent: { id: row.parent_key, expiresAt: toMs(row.expires) } };
}
