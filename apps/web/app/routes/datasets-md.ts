import { viewerPath } from "../lib/urls";
import { catalog } from "../server/api/publications";
import { listingPath, paging } from "../lib/paging";
import { getServices } from "../server/context";
import { markdown, plain } from "../server/markdown";
import type { Route } from "./+types/datasets-md";

export async function loader({ request, context, url }: Route.LoaderArgs) {
  const { page, size, options } = paging(url.searchParams.get("page"), 20);
  const services = getServices(context);
  const datasets = await catalog(services, undefined, "", false, options.offset);
  const links = datasets.slice(0, size).map(item =>
    `- [${plain(item.title)}](${viewerPath(item)}) · \`datasets/${item.id}@${item.version}\` · [Arrow](/api/v1/publications/${item.id}/download?version=${item.version})`);
  return markdown(request, [
    "# Public datasets",
    "Use a dataset link in a notebook input block to pin the published version.",
    links.join("\n") || "No public datasets on this page.",
    ...(datasets.length > size ? [`[Next page](${listingPath("/datasets", page + 1)})`] : []),
  ].join("\n\n") + "\n");
}
