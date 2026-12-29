// The audit is read-only. Do not let app-server fetches contact any real provider.
// The existing packages-test-backend preload supplies the synthetic Supabase rows.
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
    throw new Error("Phase 1.3 offline audit blocked non-loopback fetch: " + url.hostname);
  }
  return realFetch(input, init);
};
