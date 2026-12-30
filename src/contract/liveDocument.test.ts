import { describe, expect, it, vi } from "vitest";
import { readLiveDocument } from "./liveDocument";

const doc = { paths: { "/v1/divisions": {} } };
const read = (fetchImpl: typeof fetch) =>
  readLiveDocument("https://api.test/", { attempts: 3, waitMs: 0, fetchImpl });

describe("readLiveDocument", () => {
  it("reads /openapi.json and names itself", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json(doc));
    expect(await read(fetchImpl)).toEqual(doc);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://api.test/openapi.json");
    expect(new Headers(init?.headers).get("User-Agent")).toBe("deejaytools-com-release-check");
  });

  it("tries again after a failure", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(new Response("", { status: 502 }))
      .mockResolvedValueOnce(Response.json(doc));
    expect(await read(fetchImpl)).toEqual(doc);
  });

  it("gives up with the address and the last failure", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response("", { status: 503 }));
    await expect(read(fetchImpl)).rejects.toThrow("https://api.test/openapi.json could not be read (HTTP 503)");
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("refuses JSON that is not an OpenAPI document", async () => {
    await expect(read(async () => Response.json({ error: "no" }))).rejects.toThrow("not an OpenAPI document");
  });
});
