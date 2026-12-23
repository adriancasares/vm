import { catalog } from "../server/api/publications";
import { listingPath, paging } from "../lib/paging";
import { getServices } from "../server/context";
import { sandboxFrameUrl } from "../server/sandbox";
import { markdown, plain } from "../server/markdown";
import type { Route } from "./+types/datasets-md";

export async function loader({ request, context, url }: Route.LoaderArgs) {
  const { page, size, options } = paging(url.searchParams.get("page"), 20);
  const services = getServices(context);
  const frame = sandboxFrameUrl(services);
  const datasets = await catalog(services, undefined, "", false, options.offset);
  const links = datasets.slice(0, size).map(item =>
    `- [${plain(item.title)}](/p/${item.id}) · \`datasets/${item.id}@${item.version}\``);
  return markdown(request, [
    "# Public datasets",
    ...(page === 1 ? [
      "## US presidential results by county",
      "[MIT Election Lab V20](https://doi.org/10.7910/DVN/VOQCHQ) · CC0. " +
        "3,104 reporting units are comparable across all three elections. " +
        "[Coverage is partial](/docs/data-availability.md). Do not derive national totals.",
      [2016, 2020, 2024].map(year => `- \`models/president-${year}-county@medsl-v20\``).join("\n"),
      "Columns are id (string), dem, rep, other, total and margin ((dem − rep) / total).",
      ...(frame ? [`[Arrow release manifest](${new URL("/data/manifest.json", frame)})`] : []),
      '```ts\nimport { Dataset, httpSource } from "@models/data";\nconst ds = await Dataset.open(httpSource("/data/"));\n' +
        'const table = await ds.table("president-2024-county");\n```',
    ] : []),
    "## Community datasets",
    "Use a dataset link in a notebook input block to pin the published version.",
    links.join("\n") || "No public datasets on this page.",
    ...(datasets.length > size ? [`[Next page](${listingPath("/datasets", page + 1)})`] : []),
  ].join("\n\n") + "\n");
}
