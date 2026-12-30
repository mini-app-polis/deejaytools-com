/**
 * The OpenAPI document a running API serves at `/openapi.json`, for
 * `scripts/check-production-api.mjs`, which checks the endpoint catalog
 * against it with `checkCatalog()`. The document is public: no sign-in.
 */
import type { OpenApiDocument } from "./openapiCheck";

/** Cloudflare refuses a client that does not name itself. */
const USER_AGENT = "deejaytools-com-release-check";
const TIMEOUT_MS = 30_000;

export interface ReadOptions {
  attempts?: number;
  /** Between two attempts. */
  waitMs?: number;
  fetchImpl?: typeof fetch;
}

/** Read the document, trying again on any failure. Throws the last failure. */
export async function readLiveDocument(
  apiUrl: string,
  { attempts = 5, waitMs = 10_000, fetchImpl = fetch }: ReadOptions = {}
): Promise<OpenApiDocument> {
  const url = `${apiUrl.replace(/\/+$/, "")}/openapi.json`;
  let failure = "";
  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (attempt > 1) await new Promise((done) => setTimeout(done, waitMs));
    try {
      const res = await fetchImpl(url, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const doc = (await res.json()) as OpenApiDocument | null;
      if (typeof doc?.paths !== "object") throw new Error("not an OpenAPI document");
      return doc;
    } catch (err) {
      failure = err instanceof Error ? err.message : String(err);
    }
  }
  throw new Error(`${url} could not be read (${failure})`);
}
