// All requests pass through this check, including requests for known assets.
// Never let a script take control of other models on this shared origin.
export default {
  async fetch(request, env) {
    if (request.headers.has("Service-Worker") || request.headers.get("Sec-Fetch-Dest") === "serviceworker") {
      return new Response("Service workers are disabled.", { status: 403 });
    }
    const asset = await env.ASSETS.fetch(request);
    const policy = asset.headers.get("Content-Security-Policy");
    if (!policy) return asset;
    // WebKit never matches connect-src 'self' in a sandboxed document, which
    // has an opaque origin. Name this origin so Safari can load the map data.
    const response = new Response(asset.body, asset);
    response.headers.set("Content-Security-Policy",
      policy.replace("connect-src 'self'", "connect-src 'self' " + new URL(request.url).origin));
    return response;
  },
};
