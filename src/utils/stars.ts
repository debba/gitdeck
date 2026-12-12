import type { ReceivedStar, StargazerNode } from "../types/github";

const DAY_MS = 86_400_000;
const DAY_PERIOD_DAYS = 7;
const WEEK_PERIOD_DAYS = 35;
const MONTH_PERIOD_MONTHS = 12;

export interface RepoStargazers {
  repo: string;
  repoUrl: string;
  edges: StargazerNode[];
  hasMore?: boolean;
}

export type PeriodKind = "day" | "week" | "month" | "year";

export interface StarPeriod {
  kind: PeriodKind;
  key: string;
  stars: ReceivedStar[];
}

export interface RepoStarGroup {
  repo: string;
  repoUrl: string;
  stars: ReceivedStar[];
}

export interface RepoStarCount {
  repo: string;
  count: number;
}

export interface StarCount {
  count: number;
  capped: boolean;
}

export interface StarsSummary {
  last7Days: StarCount;
  last30Days: StarCount;
  topRepo: RepoStarCount | null;
}

export type DayKind = "today" | "yesterday" | "earlier";

export function mergeReceivedStars(repos: RepoStargazers[], limit: number): ReceivedStar[] {
  return repos
    .flatMap((repo) => repo.edges.map((edge) => ({
      starredAt: edge.starredAt,
      repo: repo.repo,
      repoUrl: repo.repoUrl,
      user: edge.node,
    })))
    .sort((a, b) => Date.parse(b.starredAt) - Date.parse(a.starredAt)
      || a.repo.localeCompare(b.repo)
      || a.user.login.localeCompare(b.user.login))
    .slice(0, limit);
}

export function reposToExtend<T extends RepoStargazers>(repos: T[], limit: number): T[] {
  const candidates = repos.filter((repo) => repo.hasMore && repo.edges.length);
  if (!candidates.length) return [];
  const times = repos.flatMap((repo) => repo.edges.map((edge) => Date.parse(edge.starredAt))).sort((a, b) => b - a);
  if (times.length < limit) return candidates;
  const threshold = times[limit - 1];
  return candidates.filter((repo) => Date.parse(repo.edges[repo.edges.length - 1].starredAt) > threshold);
}

export function dayKey(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

function shiftDayKey(key: string, days: number): string {
  const date = new Date(`${key}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function daysBetween(fromKey: string, toKey: string): number {
  return Math.round((Date.parse(`${toKey}T12:00:00Z`) - Date.parse(`${fromKey}T12:00:00Z`)) / DAY_MS);
}

function monthsBetween(fromMonth: string, toMonth: string): number {
  const [fromYear, fromIndex] = fromMonth.split("-").map(Number);
  const [toYear, toIndex] = toMonth.split("-").map(Number);
  return (toYear - fromYear) * 12 + (toIndex - fromIndex);
}

function weekStart(key: string): string {
  const date = new Date(`${key}T12:00:00Z`);
  return shiftDayKey(key, -((date.getUTCDay() + 6) % 7));
}

export function periodOf(key: string, todayKey: string): { kind: PeriodKind; key: string } {
  if (daysBetween(key, todayKey) < DAY_PERIOD_DAYS) return { kind: "day", key };
  const monday = weekStart(key);
  if (daysBetween(monday, todayKey) < WEEK_PERIOD_DAYS) return { kind: "week", key: monday };
  const month = key.slice(0, 7);
  if (monthsBetween(month, todayKey.slice(0, 7)) < MONTH_PERIOD_MONTHS) return { kind: "month", key: month };
  return { kind: "year", key: key.slice(0, 4) };
}

export function describeDay(key: string, now: number, timeZone?: string): DayKind {
  const today = dayKey(new Date(now).toISOString(), timeZone);
  if (key === today) return "today";
  if (key === shiftDayKey(today, -1)) return "yesterday";
  return "earlier";
}

export function groupStarsByPeriod(stars: ReceivedStar[], now: number, timeZone?: string): StarPeriod[] {
  const todayKey = dayKey(new Date(now).toISOString(), timeZone);
  const periods: StarPeriod[] = [];
  for (const star of stars) {
    const period = periodOf(dayKey(star.starredAt, timeZone), todayKey);
    const current = periods[periods.length - 1];
    if (current?.kind === period.kind && current.key === period.key) current.stars.push(star);
    else periods.push({ ...period, stars: [star] });
  }
  return periods;
}

export function groupStarsByRepo(stars: ReceivedStar[]): RepoStarGroup[] {
  const groups = new Map<string, RepoStarGroup>();
  for (const star of stars) {
    const group = groups.get(star.repo);
    if (group) group.stars.push(star);
    else groups.set(star.repo, { repo: star.repo, repoUrl: star.repoUrl, stars: [star] });
  }
  return [...groups.values()].sort((a, b) => b.stars.length - a.stars.length
    || Date.parse(b.stars[0].starredAt) - Date.parse(a.stars[0].starredAt));
}

export function countStarsByRepo(stars: ReceivedStar[]): RepoStarCount[] {
  const counts = new Map<string, number>();
  for (const star of stars) counts.set(star.repo, (counts.get(star.repo) ?? 0) + 1);
  return [...counts.entries()]
    .map(([repo, count]) => ({ repo, count }))
    .sort((a, b) => b.count - a.count || a.repo.localeCompare(b.repo));
}

export function summarizeStars(stars: ReceivedStar[], now: number, totalStars: number): StarsSummary {
  const truncated = stars.length < totalStars;
  const since = (days: number): StarCount => {
    const count = stars.filter((star) => now - Date.parse(star.starredAt) < days * DAY_MS).length;
    return { count, capped: truncated && count === stars.length };
  };
  return {
    last7Days: since(7),
    last30Days: since(30),
    topRepo: countStarsByRepo(stars)[0] ?? null,
  };
}
