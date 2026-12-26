import { afterSignIn } from "../../lib/urls";
import { localId } from "../../lib/local-user";
import { devSignIn as signInDevUser, isDevSignInEnabled } from "../auth";
import { badRequest, errorResponse, handle, readJson } from "../http";
import type { Services } from "../services";
import { checkCsrf } from "../session";

const isFormPost = (request: Request) => {
  const type = request.headers.get("content-type") ?? "";
  return type.startsWith("application/x-www-form-urlencoded") || type.startsWith("multipart/form-data");
};

/**
 * `POST /api/dev/sign-in`: signs in (creating on first use) a named
 * local account. Empty legacy requests still select "dev". 404 unless dev sign-in is enabled (localhost baseURL, no Google).
 * Form posts get a 303 to `/`; anything else gets Better Auth's JSON. Both
 * carry its `Set-Cookie` headers.
 */
export function devSignIn(request: Request, s: Services): Promise<Response> {
  return handle(async () => {
    if (!isDevSignInEnabled(s.env)) return errorResponse(404, "not_found", "Not found");
    checkCsrf(request, s.env);
    const form = isFormPost(request) ? await request.formData() : null;
    const input = form ? form.get("userId") ?? "dev" : (await readJson(request)).userId;
    const id = localId(input === undefined ? "dev" : input);
    if (!id) throw badRequest("Use 1–32 letters, numbers, underscores or hyphens.", "invalid_user_id");
    const res = await signInDevUser(s.env, s.auth, id);
    if (!res.ok || !form) return res;
    const headers = new Headers({ location: afterSignIn(form.get("review"), form.get("preview"), form.get("viewer")) });
    for (const cookie of res.headers.getSetCookie()) headers.append("set-cookie", cookie);
    return new Response(null, { status: 303, headers });
  });
}
