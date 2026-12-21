// Online compatibility check for the pinned public clients. Run on Node 22.18+.
import assert from "node:assert/strict";
import { registeredClients } from "../app/server/api/mcp-clients.ts";

for (const { name, id, callback } of registeredClients) {
  const response = await fetch(id, { redirect: "error", signal: AbortSignal.timeout(10000) });
  assert(response.ok, name + " metadata returned HTTP " + response.status);
  const doc = await response.json();
  assert.equal(doc.client_id, id);
  assert(doc.redirect_uris.includes(callback), name + " callback changed");
  assert(doc.grant_types.includes("authorization_code") && doc.response_types.includes("code"));
  assert(doc.grant_types.includes("refresh_token"));
  const methods = doc.token_endpoint_auth_methods_supported ?? [doc.token_endpoint_auth_method];
  assert(methods.includes("none"), name + " requires another client authentication method");
  console.log(name + " OAuth client metadata matches.");
}
