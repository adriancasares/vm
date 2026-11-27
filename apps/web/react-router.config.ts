import type { Config } from "@react-router/dev/config";

// RR8: middleware, the Vite Environment API and split route modules are always
// on, so no `future` flags are needed.
export default {
  ssr: true,
} satisfies Config;
