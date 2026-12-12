import { afterEach, expect, it, vi } from "vitest";
import { getReceivedStarsCached, invalidateReceivedStarsCache } from "../../src/server/receivedStars";

const { getActive, gql } = vi.hoisted(() => ({ getActive: vi.fn(), gql: vi.fn() }));
vi.mock("../../src/server/accountStore", () => ({ getActive }));
vi.mock("../../src/server/githubClient", () => ({ gqlWithToken: gql, AuthRequiredError: class extends Error {} }));

function page(repo: string, hasNextPage = false) {
  return { viewer: { repositories: {
    pageInfo: { hasNextPage, endCursor: "next" },
    nodes: [{
      nameWithOwner: repo, url: "https://github.com/" + repo, stargazerCount: 1,
      stargazers: {
        pageInfo: { hasNextPage: false, endCursor: null },
        edges: [{ starredAt: "2026-01-01T00:00:00Z", node: { login: "sam" } }],
      },
    }],
  } } };
}

afterEach(() => {
  invalidateReceivedStarsCache();
  vi.resetAllMocks();
});

it("keeps a late response from joining or overwriting another account's request", async () => {
  getActive.mockResolvedValue({ id: "a", providerKind: "github", accessToken: "first" });
  let finish!: (result: ReturnType<typeof page>) => void;
  gql.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
    .mockResolvedValueOnce(page("b/project"))
    .mockResolvedValueOnce(page("a/other"));
  const first = getReceivedStarsCached(false);
  await vi.waitFor(() => expect(gql).toHaveBeenCalledTimes(1));
  invalidateReceivedStarsCache();
  getActive.mockResolvedValue({ id: "b", providerKind: "github", accessToken: "second" });
  const second = getReceivedStarsCached(false);
  await vi.waitFor(() => expect(gql).toHaveBeenCalledTimes(2));
  expect(await second).toMatchObject({ stars: [{ repo: "b/project" }] });
  finish(page("a/project", true));
  expect(await first).toMatchObject({ repoCount: 2 });
  expect(gql.mock.calls[2][0]).toBe("first");
  expect(await getReceivedStarsCached(false)).toMatchObject({ stars: [{ repo: "b/project" }] });
  expect(gql).toHaveBeenCalledTimes(3);
});

it("checks credentials before serving cached stars even if the account ID is reused", async () => {
  getActive.mockResolvedValueOnce({ id: "external", providerKind: "github", accessToken: "first" })
    .mockResolvedValueOnce({ id: "external", providerKind: "github", accessToken: "second" })
    .mockResolvedValueOnce(null);
  gql.mockResolvedValueOnce(page("a/project")).mockResolvedValueOnce(page("b/project"));
  await getReceivedStarsCached(false);
  expect(await getReceivedStarsCached(false)).toMatchObject({ stars: [{ repo: "b/project" }] });
  expect(await getReceivedStarsCached(false)).toMatchObject({ ok: false, needsAuth: true });
});
