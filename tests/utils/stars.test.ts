import { describe, expect, it } from "vitest";
import type { ReceivedStar } from "../../src/types/github";
import {
  countStarsByRepo,
  dayKey,
  describeDay,
  groupStarsByPeriod,
  groupStarsByRepo,
  mergeReceivedStars,
  periodOf,
  reposToExtend,
  summarizeStars,
  type RepoStargazers,
} from "../../src/utils/stars";

function edge(login: string, starredAt: string) {
  return { starredAt, node: { login, avatarUrl: `https://avatars/${login}`, url: `https://github.com/${login}` } };
}

function star(repo: string, login: string, starredAt: string): ReceivedStar {
  return { starredAt, repo, repoUrl: `https://github.com/${repo}`, user: { login, avatarUrl: `https://avatars/${login}`, url: `https://github.com/${login}` } };
}

describe("mergeReceivedStars", () => {
  it("merges stargazers of every repository, newest first", () => {
    // Given
    const repos: RepoStargazers[] = [
      { repo: "me/a", repoUrl: "https://github.com/me/a", edges: [edge("ann", "2026-12-10T10:00:00Z"), edge("bob", "2026-12-01T10:00:00Z")] },
      { repo: "me/b", repoUrl: "https://github.com/me/b", edges: [edge("cat", "2026-12-11T09:00:00Z")] },
    ];

    // When
    const merged = mergeReceivedStars(repos, 10);

    // Then
    expect(merged.map((entry) => [entry.repo, entry.user.login])).toEqual([["me/b", "cat"], ["me/a", "ann"], ["me/a", "bob"]]);
    expect(merged[0]).toEqual(star("me/b", "cat", "2026-12-11T09:00:00Z"));
  });

  it("keeps only the most recent stars up to the limit", () => {
    // Given
    const repos: RepoStargazers[] = [
      { repo: "me/a", repoUrl: "https://github.com/me/a", edges: [edge("ann", "2026-12-03T00:00:00Z"), edge("bob", "2026-12-01T00:00:00Z")] },
      { repo: "me/b", repoUrl: "https://github.com/me/b", edges: [edge("cat", "2026-12-02T00:00:00Z")] },
    ];

    // When
    const merged = mergeReceivedStars(repos, 2);

    // Then
    expect(merged.map((entry) => entry.user.login)).toEqual(["ann", "cat"]);
  });

  it("orders simultaneous stars by repository then login", () => {
    // Given
    const at = "2026-12-05T12:00:00Z";
    const repos: RepoStargazers[] = [
      { repo: "me/b", repoUrl: "", edges: [edge("zed", at)] },
      { repo: "me/a", repoUrl: "", edges: [edge("yan", at), edge("abe", at)] },
    ];

    // When
    const merged = mergeReceivedStars(repos, 10);

    // Then
    expect(merged.map((entry) => `${entry.repo}:${entry.user.login}`)).toEqual(["me/a:abe", "me/a:yan", "me/b:zed"]);
  });
});

describe("dayKey", () => {
  it("formats the calendar day in the given time zone", () => {
    // Given
    const iso = "2026-12-11T23:30:00Z";

    // When
    const utc = dayKey(iso, "UTC");
    const zurich = dayKey(iso, "Europe/Zurich");

    // Then
    expect(utc).toBe("2026-12-11");
    expect(zurich).toBe("2026-12-12");
  });
});

describe("describeDay", () => {
  const now = Date.parse("2026-12-12T08:00:00Z");

  it("recognises today and yesterday", () => {
    // Given
    const today = "2026-12-12";
    const yesterday = "2026-12-11";

    // When
    const kinds = [describeDay(today, now, "UTC"), describeDay(yesterday, now, "UTC")];

    // Then
    expect(kinds).toEqual(["today", "yesterday"]);
  });

  it("treats older days as earlier", () => {
    // Given
    const older = "2026-12-10";

    // When
    const kind = describeDay(older, now, "UTC");

    // Then
    expect(kind).toBe("earlier");
  });

  it("finds yesterday across a month boundary", () => {
    // Given
    const firstOfMonth = Date.parse("2026-12-01T10:00:00Z");

    // When
    const kind = describeDay("2026-11-30", firstOfMonth, "UTC");

    // Then
    expect(kind).toBe("yesterday");
  });
});

describe("periodOf", () => {
  const today = "2026-12-12";

  it("keeps the last seven days as single days", () => {
    // Given
    const keys = ["2026-12-12", "2026-12-06"];

    // When
    const periods = keys.map((key) => periodOf(key, today));

    // Then
    expect(periods).toEqual([{ kind: "day", key: "2026-12-12" }, { kind: "day", key: "2026-12-06" }]);
  });

  it("groups the following weeks by their Monday", () => {
    // Given
    const keys = ["2026-12-05", "2026-11-09"];

    // When
    const periods = keys.map((key) => periodOf(key, today));

    // Then
    expect(periods).toEqual([{ kind: "week", key: "2026-11-30" }, { kind: "week", key: "2026-11-09" }]);
  });

  it("groups older days of the last twelve months by month", () => {
    // Given
    const keys = ["2026-11-08", "2026-01-15"];

    // When
    const periods = keys.map((key) => periodOf(key, today));

    // Then
    expect(periods).toEqual([{ kind: "month", key: "2026-11" }, { kind: "month", key: "2026-01" }]);
  });

  it("groups anything older by year", () => {
    // Given
    const key = "2025-12-31";

    // When
    const period = periodOf(key, today);

    // Then
    expect(period).toEqual({ kind: "year", key: "2025" });
  });

  it("keeps a week that spans the new year", () => {
    // Given
    const key = "2026-12-30";

    // When
    const period = periodOf(key, "2027-01-10");

    // Then
    expect(period).toEqual({ kind: "week", key: "2026-12-28" });
  });
});

describe("groupStarsByPeriod", () => {
  it("buckets stars from days to weeks, months and years", () => {
    // Given
    const now = Date.parse("2026-12-12T12:00:00Z");
    const stars = [
      star("me/a", "ann", "2026-12-12T09:00:00Z"),
      star("me/b", "bob", "2026-12-11T09:00:00Z"),
      star("me/a", "cat", "2026-12-04T09:00:00Z"),
      star("me/c", "dan", "2026-12-02T09:00:00Z"),
      star("me/a", "eve", "2026-11-01T09:00:00Z"),
      star("me/b", "fay", "2025-06-01T09:00:00Z"),
    ];

    // When
    const periods = groupStarsByPeriod(stars, now, "UTC");

    // Then
    expect(periods.map((period) => [period.kind, period.key, period.stars.map((entry) => entry.user.login)])).toEqual([
      ["day", "2026-12-12", ["ann"]],
      ["day", "2026-12-11", ["bob"]],
      ["week", "2026-11-30", ["cat", "dan"]],
      ["month", "2026-11", ["eve"]],
      ["year", "2025", ["fay"]],
    ]);
  });

  it("returns no periods without stars", () => {
    // Given
    const now = Date.parse("2026-12-12T12:00:00Z");

    // When
    const periods = groupStarsByPeriod([], now, "UTC");

    // Then
    expect(periods).toEqual([]);
  });
});

describe("groupStarsByRepo", () => {
  it("ranks repositories by stars received, then by latest star", () => {
    // Given
    const stars = [
      star("me/a", "ann", "2026-12-12T09:00:00Z"),
      star("me/b", "bob", "2026-12-11T09:00:00Z"),
      star("me/a", "cat", "2026-12-10T09:00:00Z"),
      star("me/c", "dan", "2026-12-09T09:00:00Z"),
      star("me/c", "eve", "2026-12-08T09:00:00Z"),
    ];

    // When
    const groups = groupStarsByRepo(stars);

    // Then
    expect(groups.map((group) => [group.repo, group.stars.map((entry) => entry.user.login)])).toEqual([
      ["me/a", ["ann", "cat"]],
      ["me/c", ["dan", "eve"]],
      ["me/b", ["bob"]],
    ]);
  });
});

describe("reposToExtend", () => {
  function feed(repo: string, days: number[], hasMore: boolean): RepoStargazers {
    return { repo, repoUrl: "", hasMore, edges: days.map((day, index) => edge(`${repo}-${index}`, `2026-12-${String(day).padStart(2, "0")}T00:00:00Z`)) };
  }

  it("extends every repository with more stars while below the limit", () => {
    // Given
    const repos = [feed("a", [10, 9], true), feed("b", [8], false), feed("c", [7], true)];

    // When
    const pending = reposToExtend(repos, 10);

    // Then
    expect(pending.map((repo) => repo.repo)).toEqual(["a", "c"]);
  });

  it("extends only repositories whose next stars could still be among the newest", () => {
    // Given
    const repos = [feed("a", [10, 9], true), feed("b", [8, 1], true)];

    // When
    const pending = reposToExtend(repos, 3);

    // Then
    expect(pending.map((repo) => repo.repo)).toEqual(["a"]);
  });

  it("stops once no repository can change the newest stars", () => {
    // Given
    const repos = [feed("a", [10, 9, 8], true), feed("b", [7, 6], true), feed("c", [5], false)];

    // When
    const pending = reposToExtend(repos, 3);

    // Then
    expect(pending).toEqual([]);
  });
});

describe("countStarsByRepo", () => {
  it("ranks repositories by star count, then by name", () => {
    // Given
    const stars = [
      star("me/b", "ann", "2026-12-12T09:00:00Z"),
      star("me/a", "bob", "2026-12-11T09:00:00Z"),
      star("me/c", "cat", "2026-12-10T09:00:00Z"),
      star("me/c", "dan", "2026-12-09T09:00:00Z"),
    ];

    // When
    const counts = countStarsByRepo(stars);

    // Then
    expect(counts).toEqual([{ repo: "me/c", count: 2 }, { repo: "me/a", count: 1 }, { repo: "me/b", count: 1 }]);
  });
});

describe("summarizeStars", () => {
  it("counts recent stars and finds the top repository", () => {
    // Given
    const now = Date.parse("2026-12-12T12:00:00Z");
    const stars = [
      star("me/a", "ann", "2026-12-12T11:00:00Z"),
      star("me/a", "bob", "2026-12-06T13:00:00Z"),
      star("me/b", "cat", "2026-12-01T12:00:00Z"),
      star("me/b", "dan", "2026-11-01T12:00:00Z"),
      star("me/a", "eve", "2026-10-01T12:00:00Z"),
    ];

    // When
    const summary = summarizeStars(stars, now, 5);

    // Then
    expect(summary).toEqual({
      last7Days: { count: 2, capped: false },
      last30Days: { count: 3, capped: false },
      topRepo: { repo: "me/a", count: 3 },
    });
  });

  it("flags counts that may exceed the fetched stars", () => {
    // Given
    const now = Date.parse("2026-12-12T12:00:00Z");
    const stars = [
      star("me/a", "ann", "2026-12-12T11:00:00Z"),
      star("me/a", "bob", "2026-12-10T11:00:00Z"),
    ];

    // When
    const summary = summarizeStars(stars, now, 250);

    // Then
    expect(summary.last7Days).toEqual({ count: 2, capped: true });
    expect(summary.last30Days).toEqual({ count: 2, capped: true });
  });

  it("does not flag counts when every star was fetched", () => {
    // Given
    const now = Date.parse("2026-12-12T12:00:00Z");
    const stars = [star("me/a", "ann", "2026-12-12T11:00:00Z")];

    // When
    const summary = summarizeStars(stars, now, 1);

    // Then
    expect(summary.last7Days).toEqual({ count: 1, capped: false });
  });

  it("has no top repository without stars", () => {
    // Given
    const now = Date.parse("2026-12-12T12:00:00Z");

    // When
    const summary = summarizeStars([], now, 0);

    // Then
    expect(summary).toEqual({ last7Days: { count: 0, capped: false }, last30Days: { count: 0, capped: false }, topRepo: null });
  });
});
