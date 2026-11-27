import type { AuthUser } from "../auth";
import { handle, readJson } from "../http";
import type { Services } from "../services";
import { requireUser } from "../session";
import { optionalString } from "./validate";

export interface CreatedApiKey {
  id: string;
  name: string | null;
  /** The secret (`mdl_…`). Only ever returned here, once. */
  key: string;
  createdAt: number;
}

export async function createApiKeyFor(s: Services, user: AuthUser, name?: string): Promise<CreatedApiKey> {
  const created = await s.auth.api.createApiKey({ body: { userId: user.id, name: name ?? "agent" } });
  return {
    id: created.id,
    name: created.name ?? null,
    key: created.key,
    createdAt: new Date(created.createdAt).getTime(),
  };
}

/**
 * `POST /api/v1/keys` `{ name? }` → 201 `CreatedApiKey`. Session cookie only:
 * an API key can't mint more keys.
 */
export function createApiKey(request: Request, s: Services): Promise<Response> {
  return handle(async () => {
    const { user } = await requireUser(request, s, { sessionOnly: true });
    const body = await readJson(request);
    const name = optionalString(body.name, "name", 100);
    return Response.json(await createApiKeyFor(s, user, name), { status: 201 });
  });
}
