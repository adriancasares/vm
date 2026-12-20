// All requests pass through this check, including requests for known assets.
// Never let a script take control of other models on this shared origin.
export default {
  fetch(request, env) {
    if (request.headers.has("Service-Worker") || request.headers.get("Sec-Fetch-Dest") === "serviceworker") {
      return new Response("Service workers are disabled.", { status: 403 });
    }
    return env.ASSETS.fetch(request);
  },
};
