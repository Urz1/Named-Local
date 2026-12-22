// Minimal typing for the one thing this site reads from the Workers runtime: its bindings/secrets.
declare module "cloudflare:workers" {
  export const env: Record<string, unknown>;
}
