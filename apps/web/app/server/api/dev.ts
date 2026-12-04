import { devSignIn as signInDevUser, isDevSignInEnabled } from "../auth";
import { errorResponse, handle } from "../http";
import type { Services } from "../services";
import { checkCsrf } from "../session";

const isFormPost = (request: Request) => {
  const type = request.headers.get("content-type") ?? "";
  return type.startsWith("application/x-www-form-urlencoded") || type.startsWith("multipart/form-data");
};

/**
 * `POST /api/dev/sign-in`: signs in (creating on first use) the local dev
 * user. 404 unless dev sign-in is enabled (localhost baseURL, no Google).
 * Form posts get a 303 to `/`; anything else gets Better Auth's JSON. Both
 * carry its `Set-Cookie` headers.
 */
export function devSignIn(request: Request, s: Services): Promise<Response> {
  return handle(async () => {
    if (!isDevSignInEnabled(s.env)) return errorResponse(404, "not_found", "Not found");
    checkCsrf(request, s.env);
    const res = await signInDevUser(s.env, s.auth);
    if (!res.ok || !isFormPost(request)) return res;
    const headers = new Headers({ location: "/" });
    for (const cookie of res.headers.getSetCookie()) headers.append("set-cookie", cookie);
    return new Response(null, { status: 303, headers });
  });
}
