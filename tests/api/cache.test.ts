import { beforeEach, describe, expect, it } from "vitest";
import { invalidate, swr } from "../../src/api/cache";

function abortableFetcher(value: string) {
  let calls = 0;
  const fetcher = (signal?: AbortSignal) => {
    calls += 1;
    return new Promise<string>((resolve, reject) => {
      const onAbort = () => reject(new DOMException("The operation was aborted", "AbortError"));
      if (signal?.aborted) return onAbort();
      signal?.addEventListener("abort", onAbort);
      setTimeout(() => resolve(value), 5);
    });
  };
  return { fetcher, calls: () => calls };
}

describe("swr in-flight sharing", () => {
  beforeEach(() => invalidate());

  it("lets a later caller finish when the first caller aborts its own signal", async () => {
    const { fetcher, calls } = abortableFetcher("fresh");
    const first = new AbortController();
    const firstResult = swr("k", fetcher, { signal: first.signal });
    firstResult.promise.catch(() => {});

    const second = new AbortController();
    const secondResult = swr("k", fetcher, { signal: second.signal });
    first.abort();

    await expect(secondResult.promise).resolves.toBe("fresh");
    expect(calls()).toBe(2);
  });

  it("still rejects a caller whose own signal was aborted", async () => {
    const { fetcher } = abortableFetcher("x");
    const first = new AbortController();
    const firstResult = swr("k", fetcher, { signal: first.signal });
    const second = new AbortController();
    const secondResult = swr("k", fetcher, { signal: second.signal });
    first.abort();
    second.abort();
    await expect(secondResult.promise).rejects.toThrow();
    await firstResult.promise.catch(() => {});
  });

  it("shares one request between callers that do not abort", async () => {
    const { fetcher, calls } = abortableFetcher("v");
    const a = swr("k", fetcher);
    const b = swr("k", fetcher);
    await expect(Promise.all([a.promise, b.promise])).resolves.toEqual(["v", "v"]);
    expect(calls()).toBe(1);
  });
});
