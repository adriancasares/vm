import { examples } from "../gallery/catalog";
import { markdown } from "../server/markdown";
import type { Route } from "./+types/component-gallery-md";

export function loader({ request, url }: Route.LoaderArgs) {
  const name = url.searchParams.get("component");
  if (!name) {
    const links = examples.map(item =>
      `- [${item.name}](/docs/component-gallery.md?component=${item.name}) (${item.group}) — ${item.description}`);
    return markdown(request, "# Component gallery\n\n" + links.join("\n") + "\n");
  }

  const item = examples.find(example => example.name === name);
  if (!item) return markdown(request, "Unknown component. [Browse examples](/docs/component-gallery.md)\n", { status: 404 });
  return markdown(request, [
    "# " + item.name, item.description,
    "```tsx\n" + item.source.trimEnd() + "\n```",
    "[All components](/docs/component-gallery.md)",
  ].join("\n\n") + "\n");
}
