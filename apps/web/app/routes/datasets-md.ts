import { listingPath, paging } from "../lib/paging";
import { getServices } from "../server/context";
import { markdown, plain } from "../server/markdown";
import type { Route } from "./+types/datasets-md";

export async function loader({ request, context, url }: Route.LoaderArgs) {
  const { page, size, options } = paging(url.searchParams.get("page"), 20);
  const datasets = await getServices(context).store.datasets.list(null, options.offset, options.limit);
  const links = datasets.slice(0, size).map(file =>
    `- [${plain(file.name)}](/api/v1/datasets/${file.id}) — ${file.rows} rows, ${file.columns} columns, \`${file.id}\``);
  return markdown(request, [
    "# Public datasets",
    'Use `await publicTable("<id>")` from `@models/data` in a model. Sign in to upload datasets.',
    links.join("\n") || "No public datasets on this page.",
    ...(datasets.length > size ? [`[Next page](${listingPath("/datasets", page + 1)})`] : []),
  ].join("\n\n") + "\n");
}
