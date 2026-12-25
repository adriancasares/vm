import { AccountControls, LibraryHeader } from "../LibraryHeader";
import { redirect } from "react-router";
import { localNotebookPath } from "../lib/urls";
import { getServices } from "../server/context";
import { sandboxFrameUrl } from "../server/sandbox";
import { getCaller, libraryAccount } from "../server/session";
import { LocalReader } from "../preview/LocalReader";
import type { Route } from "./+types/preview";
import "./datasets.css";
import "./publication.css";
import "../preview/preview.css";

export const headers = () => ({
  "Cache-Control": "private, no-store",
  "Content-Security-Policy": "frame-ancestors 'none'",
  "Referrer-Policy": "same-origin",
});

export async function loader({ request, context, params, url }: Route.LoaderArgs) {
  if (!/^[a-z0-9-]+-[a-f0-9]{12}$/.test(params.project) ||
      params.block && !/^[\w-]+(?:\.[\w-]+)?$/.test(params.block)) throw new Response(null, { status: 404 });
  if (url.pathname.startsWith("/preview/")) throw redirect(localNotebookPath(url.pathname) + url.search);
  const s = getServices(context);
  const caller = await getCaller(request, s);
  return {
    account: libraryAccount(s.env, caller), accountId: caller?.user.id,
    frame: sandboxFrameUrl(s), project: "/preview/" + params.project, block: params.block,
  };
}

export default function PreviewPage({ loaderData }: Route.ComponentProps) {
  const { account, ...props } = loaderData;
  return <main className="nb nb-editor local-reader">
    <meta name="robots" content="noindex" />
    <LocalReader libraryHeader={<LibraryHeader {...account} />} account={<AccountControls {...account} />} accountName={account.user?.name} key={props.project + "/" + props.block} {...props} />
  </main>;
}
