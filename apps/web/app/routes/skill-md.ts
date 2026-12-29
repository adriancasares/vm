import skill from "../../../../.agents/skills/votermodels/SKILL.md?raw";
import { markdown } from "../server/markdown";
import type { Route } from "./+types/skill-md";

export function loader({ request }: Route.LoaderArgs) {
  return markdown(request, skill, { headers: { "Cache-Control": "public, max-age=300", "X-Robots-Tag": "all" } });
}
