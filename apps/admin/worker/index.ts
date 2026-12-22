// Serves the built admin app (static assets) and forwards /api/* to the API Worker through a
// service binding, so the browser only ever talks to one origin and cookies stay first-party.
interface Env {
  API: { fetch(request: Request): Promise<Response> };
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return env.API.fetch(request);
  },
};
