import { z } from "zod";
import { bearerToken } from "../auth";
import { badRequest, handle, notFound, readJson, unauthorized } from "../http";
import type { Services } from "../services";
import { requireUser } from "../session";
import type { ModelScope } from "../store/schema";
import { newId } from "../store/id";
import { issueAccountToken } from "./connections";

const scope = z.enum(["read", "edit", "create"]);
const accountPermissions = z.strictObject({
  account: z.union([z.tuple([z.literal("models")]), z.tuple([z.literal("models"), z.literal("notebooks")])]),
});
/** Undefined unless these are an account connection's permissions. */
export function accountAccess(permissions: unknown) {
  const parsed = accountPermissions.safeParse(permissions);
  return parsed.success ? { notebooks: parsed.data.account.length === 2 } : undefined;
}
const permissions = z.object({ model: z.tuple([scope, z.string().min(1)]) }).strict();
const options = z.strictObject({
  scope,
  artifactId: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(32).default("Agent"),
});
const workspaceOptions = z.strictObject({ scope: z.literal("workspace"), name: options.shape.name });
export type Grant = { ownerId: string; scope: ModelScope; artifactId: string };
export const lifetime = 7 * 86400;

export async function grantFor(s: Services, ownerId: string, body: unknown) {
  const input = options.safeParse(body);
  if (!input.success) throw badRequest("Choose read, edit or create and a name of up to 32 characters.");
  const { scope, name, artifactId } = input.data;
  if (scope === "create") {
    if (artifactId) throw badRequest("Creation cannot target an existing model.");
    return { ownerId, scope, name, artifactId: newId() };
  }
  if (!artifactId) throw badRequest("Select a model.");
  if ((await s.store.getArtifact(artifactId))?.ownerId !== ownerId) throw notFound("Model unavailable");
  return { ownerId, scope, artifactId, name };
}

export async function issueKey(s: Services, grant: Grant, name: string, mcpOnly = false) {
  const { ownerId, scope, artifactId } = grant;
  const created = await s.auth.api.createApiKey({ body: {
    userId: ownerId, name, prefix: mcpOnly ? "mdl_agent_oauth_" : "mdl_agent_", expiresIn: lifetime,
    permissions: { model: [scope, artifactId] },
  } });
  return {
    id: created.id, name, scope, artifactId, key: created.key,
    createdAt: created.createdAt.getTime(), expiresAt: created.expiresAt!.getTime(),
  };
}

export type VerifiedGrant = Grant & { parent: { id: string; expiresAt: number } };

export async function requireGrant(request: Request, s: Services, mcp = false): Promise<VerifiedGrant> {
  const key = bearerToken(request.headers);
  if (!key?.startsWith("mdl_agent_")) throw unauthorized("Provide a model token.");
  if (!mcp && key.startsWith("mdl_agent_oauth_")) throw unauthorized("This token is for MCP only.");
  const result = await s.auth.api.verifyApiKey({ body: { key } }).catch(() => null);
  const parsed = permissions.safeParse(result?.key?.permissions);
  if (!result?.valid || !result.key || !parsed.success) throw unauthorized("Invalid or expired model token.");
  const [scope, artifactId] = parsed.data.model;
  return { ownerId: result.key.referenceId, scope, artifactId,
    parent: { id: result.key.id, expiresAt: result.key.expiresAt?.getTime() ?? Infinity } };
}

export async function listKeys(request: Request, s: Services) {
  await requireUser(request, s, { sessionOnly: true });
  const { apiKeys } = await s.auth.api.listApiKeys({ headers: request.headers });
  return apiKeys.map(key => {
    const grant = permissions.safeParse(key.permissions);
    const account = accountAccess(key.permissions);
    const [scope, artifactId] = grant.success ? grant.data.model
      : account ? ["account", null] as const : ["legacy", null] as const;
    return { id: key.id, name: key.name, scope, artifactId, notebooks: !!account?.notebooks, expiresAt: key.expiresAt?.getTime() };
  });
}

export function createApiKey(request: Request, s: Services): Promise<Response> {
  return handle(async () => {
    const { user } = await requireUser(request, s, { sessionOnly: true });
    const body = await readJson(request);
    if (body.scope === "workspace") {
      const input = workspaceOptions.safeParse(body);
      if (!input.success) throw badRequest("Choose a name of up to 32 characters.");
      return Response.json(await issueAccountToken(s, user.id, input.data.name), {
        status: 201, headers: { "Cache-Control": "private, no-store" },
      });
    }
    const grant = await grantFor(s, user.id, body);
    return Response.json(await issueKey(s, grant, grant.name), {
      status: 201, headers: { "Cache-Control": "private, no-store" },
    });
  });
}

export function revokeKey(request: Request, s: Services) {
  return handle(async () => {
    await requireUser(request, s, { sessionOnly: true });
    const { id } = await readJson(request);
    if (typeof id !== "string" || !id) throw badRequest("Provide the token ID.");
    const result = await s.auth.api.deleteApiKey({ headers: request.headers, body: { keyId: id }, asResponse: true });
    if (!result.ok) throw notFound("Token unavailable");
    return new Response(null, { status: 204 });
  });
}
