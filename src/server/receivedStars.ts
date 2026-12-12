import type { ReceivedStarsData, StargazerNode } from "../types/github";
import { mergeReceivedStars, reposToExtend, type RepoStargazers } from "../utils/stars";
import { getActive as getActiveAccount } from "./accountStore";
import { AuthRequiredError, gql } from "./githubClient";
import { RECEIVED_STARS_PAGE_QUERY, RECEIVED_STARS_QUERY } from "./graphql/repositoryQueries";

export type ReceivedStarsResult =
  | ReceivedStarsData
  | { ok: false; error: string; needsAuth?: true };

interface StargazerPage {
  pageInfo: { endCursor: string | null; hasNextPage: boolean };
  edges: StargazerNode[];
}

interface ReceivedStarsResponse {
  viewer: {
    repositories: {
      pageInfo: { endCursor: string | null; hasNextPage: boolean };
      nodes: {
        nameWithOwner: string;
        url: string;
        stargazerCount: number;
        stargazers: StargazerPage;
      }[];
    };
  };
}

interface RepoFeed extends RepoStargazers {
  cursor: string | null;
}

const STARS_LIMIT = 1000;
const PAGE_SIZE = 100;
const MAX_REPO_PAGES = 10;
const MAX_EXTEND_ROUNDS = 20;
const EXTEND_CONCURRENCY = 4;
const TTL_MS = 10 * 60 * 1000;

async function fetchOwnedRepos(): Promise<{ feeds: RepoFeed[]; totalStars: number }> {
  const feeds: RepoFeed[] = [];
  let totalStars = 0;
  let cursor: string | null = null;
  for (let page = 0; page < MAX_REPO_PAGES; page += 1) {
    const data: ReceivedStarsResponse = await gql<ReceivedStarsResponse>(RECEIVED_STARS_QUERY, { cursor, stargazers: PAGE_SIZE });
    const { nodes, pageInfo } = data.viewer.repositories;
    const starred = nodes.filter((node) => node.stargazerCount > 0);
    for (const node of starred) {
      totalStars += node.stargazerCount;
      feeds.push({
        repo: node.nameWithOwner,
        repoUrl: node.url,
        edges: node.stargazers.edges,
        hasMore: node.stargazers.pageInfo.hasNextPage,
        cursor: node.stargazers.pageInfo.endCursor,
      });
    }
    if (!pageInfo.hasNextPage || starred.length < nodes.length) break;
    cursor = pageInfo.endCursor;
  }
  return { feeds, totalStars };
}

async function extendFeed(feed: RepoFeed): Promise<void> {
  const [owner, name] = feed.repo.split("/");
  const data = await gql<{ repository: { stargazers: StargazerPage } }>(RECEIVED_STARS_PAGE_QUERY, { owner, name, cursor: feed.cursor, stargazers: PAGE_SIZE });
  const page = data.repository.stargazers;
  feed.edges = [...feed.edges, ...page.edges];
  feed.hasMore = page.pageInfo.hasNextPage;
  feed.cursor = page.pageInfo.endCursor;
}

async function build(): Promise<ReceivedStarsResult> {
  const account = await getActiveAccount();
  if (!account) return { ok: false, error: "authentication required", needsAuth: true };
  if (account.providerKind !== "github") return { ok: false, error: "Received stars are only available for GitHub accounts" };
  try {
    const { feeds, totalStars } = await fetchOwnedRepos();
    for (let round = 0; round < MAX_EXTEND_ROUNDS; round += 1) {
      const pending = reposToExtend(feeds, STARS_LIMIT);
      if (!pending.length) break;
      for (let index = 0; index < pending.length; index += EXTEND_CONCURRENCY) {
        await Promise.all(pending.slice(index, index + EXTEND_CONCURRENCY).map(extendFeed));
      }
    }
    return {
      ok: true,
      stars: mergeReceivedStars(feeds, STARS_LIMIT),
      repoCount: feeds.length,
      totalStars,
      fetchedAt: new Date().toISOString(),
    };
  } catch (error) {
    if (error instanceof AuthRequiredError) return { ok: false, error: "authentication required", needsAuth: true };
    return { ok: false, error: (error as Error).message || String(error) };
  }
}

let cache: { value: ReceivedStarsResult; expiresAt: number } | null = null;
let inflight: Promise<ReceivedStarsResult> | null = null;

export function getReceivedStarsCached(forceFresh: boolean): Promise<ReceivedStarsResult> {
  if (!forceFresh && cache && cache.expiresAt > Date.now()) return Promise.resolve(cache.value);
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const value = await build();
      if (value.ok) cache = { value, expiresAt: Date.now() + TTL_MS };
      return value;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

export function invalidateReceivedStarsCache(): void {
  cache = null;
}
