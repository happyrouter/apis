declare module "cloudflare:test" {
  interface ProvidedEnv {
    UPSTREAM_SHARED_SECRET: string;
    HAPPYROUTER_CALLABLE_ID: string;
  }
}
