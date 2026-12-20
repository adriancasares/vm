import { timingSafeEqual } from "node:crypto";
import { badRequest, forbidden, handle, methodNotAllowed, notFound } from "../http";
import type { ServiceEnv, Services } from "../services";
import { requireUser } from "../session";
import { authorizationCodes } from "../store/codes";
import { newId } from "../store/id";
import { grantFor, issueKey, lifetime } from "./keys";

// One pre-registered confidential client. No request-selected redirects, dynamic
// registration or outbound metadata fetches. Only the MCP endpoint accepts its tokens.
const client = "models-chatgpt";
const callback = "https://chatgpt.com/connector_platform_oauth_redirect";
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

export function oauthConfig(env: ServiceEnv) {
  const issuer = new URL(env.BETTER_AUTH_URL).origin;
  if (!issuer.startsWith("https://") || !/^[a-f0-9]{64}$/.test(env.CHATGPT_CLIENT_SECRET ?? "")) return null;
  return { issuer, resource: issuer + "/mcp", metadata: issuer + "/.well-known/oauth-protected-resource/mcp" };
}

export function discovery(env: ServiceEnv, server: boolean) {
  const config = oauthConfig(env);
  if (!config) return new Response(null, { status: 404 });
  const { issuer, resource } = config;
  return Response.json(server ? {
    issuer, authorization_endpoint: issuer + "/oauth/authorize", token_endpoint: issuer + "/oauth/token",
    response_types_supported: ["code"], grant_types_supported: ["authorization_code"],
    token_endpoint_auth_methods_supported: ["client_secret_post", "client_secret_basic"],
    code_challenge_methods_supported: ["S256"], authorization_response_iss_parameter_supported: true,
    scopes_supported: ["model"],
  } : {
    resource, authorization_servers: [issuer], bearer_methods_supported: ["header"], scopes_supported: ["model"],
  });
}

async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function duplicates(params: URLSearchParams) {
  const keys = [...params.keys()];
  return new Set(keys).size !== keys.length;
}

export function authorization(request: Request, env: ServiceEnv) {
  const config = oauthConfig(env);
  if (!config) throw notFound();
  const url = new URL(request.url);
  const q = url.searchParams;
  const challenge = q.get("code_challenge");
  const state = q.get("state");
  if (url.origin !== config.issuer || duplicates(q) || q.get("client_id") !== client ||
      q.get("response_type") !== "code" || q.get("redirect_uri") !== callback ||
      q.get("resource") !== config.resource || (q.has("scope") && q.get("scope") !== "model") ||
      q.get("code_challenge_method") !== "S256" || !challenge || !/^[A-Za-z0-9_-]{43}$/.test(challenge) ||
      !state || state.length > 2048) throw badRequest("Invalid ChatGPT connection request.");
  return { ...config, challenge, state };
}

export function consent(request: Request, s: Services) {
  return handle(async () => {
    const { issuer, challenge, state, resource } = authorization(request, s.env);
    if (request.method !== "POST") return methodNotAllowed("POST");
    if (request.headers.get("origin") !== issuer) throw forbidden("Invalid consent origin.");
    const { user } = await requireUser(request, s, { sessionOnly: true });
    const form = await request.formData();
    if (form.get("account") !== user.id) throw forbidden("Account changed. Reconnect from ChatGPT.");
    const target = new URL(callback);
    target.searchParams.set("iss", issuer);
    target.searchParams.set("state", state);
    if (form.get("decision") === "allow") {
      const grant = await grantFor(s, user.id, { scope: form.get("scope"), artifactId: form.get("artifactId") ?? undefined });
      const code = newId(48);
      await authorizationCodes(s.db).issue({
        digest: await digest(code), challenge, resource, expires: Date.now() + 120_000,
        owner_id: grant.ownerId, scope: grant.scope, artifact_id: grant.artifactId,
      });
      target.searchParams.set("code", code);
    } else {
      target.searchParams.set("error", "access_denied");
    }
    return new Response(null, { status: 303, headers: { ...headers, Location: target.href } });
  });
}

function checkClient(request: Request, body: URLSearchParams, expected: string) {
  let secret = body.get("client_secret");
  let id = body.get("client_id");
  const auth = request.headers.get("authorization");
  if (auth !== null) {
    if (body.has("client_secret") || !/^Basic /i.test(auth)) return false;
    let decoded: string;
    try { decoded = atob(auth.slice(6)); } catch { return false; }
    const index = decoded.indexOf(":");
    if (index < 1 || (id !== null && id !== decoded.slice(0, index))) return false;
    id = decoded.slice(0, index);
    secret = decoded.slice(index + 1);
  }
  const encode = (s: string) => new TextEncoder().encode(s);
  return id === client && secret && /^[a-f0-9]{64}$/.test(secret) && timingSafeEqual(encode(secret), encode(expected));
}

export async function exchange(request: Request, s: Services) {
  const config = oauthConfig(s.env);
  if (!config || new URL(request.url).origin !== config.issuer) return new Response(null, { status: 404 });
  if (request.method !== "POST") return methodNotAllowed("POST");
  const error = (name: string) => Response.json({ error: name }, { status: 400, headers });
  if (request.headers.get("content-type")?.split(";")[0] !== "application/x-www-form-urlencoded") return error("invalid_request");
  const body = new URLSearchParams(await request.text());
  if (duplicates(body)) return error("invalid_request");
  if (!checkClient(request, body, s.env.CHATGPT_CLIENT_SECRET!)) return error("invalid_client");
  if (body.get("grant_type") !== "authorization_code") return error("unsupported_grant_type");
  const verifier = body.get("code_verifier");
  const code = body.get("code");
  if (!code || !/^[A-Za-z0-9]{48}$/.test(code) || !verifier || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) ||
      body.get("redirect_uri") !== callback || body.get("resource") !== config.resource) return error("invalid_grant");
  const grant = await authorizationCodes(s.db).consume(await digest(code), await digest(verifier), config.resource);
  if (!grant) return error("invalid_grant");
  const token = await issueKey(s, {
    ownerId: grant.owner_id, artifactId: grant.artifact_id, scope: grant.scope,
  }, "ChatGPT", true);
  return Response.json({ access_token: token.key, token_type: "Bearer", expires_in: lifetime, scope: "model" }, { headers });
}
