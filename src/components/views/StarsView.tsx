import { useMemo, useState } from "react";
import type { GhRepo, ReceivedStar, ReceivedStarsData } from "../../types/github";
import {
  countStarsByRepo,
  describeDay,
  groupStarsByPeriod,
  groupStarsByRepo,
  summarizeStars,
  type PeriodKind,
  type RepoStarGroup,
  type StarCount,
  type StarPeriod,
} from "../../utils/stars";
import { formatNumber, formatRelativeTime } from "../../utils/format";
import { Avatar } from "../common/Avatar";
import { BookIcon, ChevronIcon, StarIcon } from "../common/Icons";
import { useI18n } from "../../i18n/I18nProvider";

const FRESH_MS = 86_400_000;
const AVATAR_STACK_SIZE = 6;

interface StarsViewProps {
  data: ReceivedStarsData | null;
  error: string;
  reposByName: Map<string, GhRepo>;
  onRepoClick: (repo: GhRepo) => void;
}

interface Formatters {
  time: Intl.DateTimeFormat;
  shortDate: Intl.DateTimeFormat;
}

interface StarEventProps {
  star: ReceivedStar;
  kind: PeriodKind;
  now: number;
  formatters: Formatters;
  repo: GhRepo | undefined;
  onRepoClick: (repo: GhRepo) => void;
}

interface RepoGroupProps {
  group: RepoStarGroup;
  openLabel: string;
  kind: PeriodKind;
  now: number;
  formatters: Formatters;
  repo: GhRepo | undefined;
  onRepoClick: (repo: GhRepo) => void;
}

function formatGain({ count, capped }: StarCount): string {
  return `+${formatNumber(count)}${capped ? "+" : ""}`;
}

function isFresh(star: ReceivedStar, now: number): boolean {
  return now - Date.parse(star.starredAt) < FRESH_MS;
}

function formatWhen(star: ReceivedStar, kind: PeriodKind, formatters: Formatters): string {
  const date = new Date(star.starredAt);
  return kind === "day" ? formatters.time.format(date) : formatters.shortDate.format(date);
}

function RepoChip({ star, repo, onRepoClick }: { star: ReceivedStar; repo: GhRepo | undefined; onRepoClick: (repo: GhRepo) => void }) {
  if (repo) {
    return <button type="button" className="star-repo" onClick={() => onRepoClick(repo)}><BookIcon /><span>{star.repo}</span></button>;
  }
  return <a className="star-repo" href={star.repoUrl} target="_blank" rel="noreferrer"><BookIcon /><span>{star.repo}</span></a>;
}

function StarEvent({ star, kind, now, formatters, repo, onRepoClick }: StarEventProps) {
  const fresh = isFresh(star, now);
  return (
    <li className={`star-event${fresh ? " fresh" : ""}`}>
      <span className="star-node" aria-hidden="true"><StarIcon /></span>
      <Avatar login={star.user.login} avatarUrl={star.user.avatarUrl} size={32} className="star-avatar" />
      <div className="star-body">
        <a className="star-user" href={star.user.url} target="_blank" rel="noreferrer">{star.user.login}</a>
        <RepoChip star={star} repo={repo} onRepoClick={onRepoClick} />
      </div>
      <time className="star-when" dateTime={star.starredAt} title={new Date(star.starredAt).toLocaleString()}>
        <span>{formatWhen(star, kind, formatters)}</span>
        {fresh ? <span className="star-ago">{formatRelativeTime(star.starredAt, now)}</span> : null}
      </time>
    </li>
  );
}

function RepoGroup({ group, openLabel, kind, now, formatters, repo, onRepoClick }: RepoGroupProps) {
  const latest = group.stars[0];
  const fresh = isFresh(latest, now);
  const hidden = group.stars.length - AVATAR_STACK_SIZE;
  return (
    <li className={`star-event star-group${fresh ? " fresh" : ""}`}>
      <details>
        <summary>
          <span className="star-node" aria-hidden="true"><StarIcon /></span>
          <span className="star-group-icon" aria-hidden="true"><BookIcon /></span>
          <span className="star-body">
            <span className="star-group-title">
              <ChevronIcon />
              <span className="star-group-repo">{group.repo}</span>
              <span className="star-group-count">+{formatNumber(group.stars.length)}</span>
            </span>
            <span className="star-stack" aria-hidden="true">
              {group.stars.slice(0, AVATAR_STACK_SIZE).map((star) => (
                <Avatar key={`${star.user.login}-${star.starredAt}`} login={star.user.login} avatarUrl={star.user.avatarUrl} size={22} />
              ))}
              {hidden > 0 ? <span className="star-stack-more">+{formatNumber(hidden)}</span> : null}
            </span>
          </span>
          <time className="star-when" dateTime={latest.starredAt} title={new Date(latest.starredAt).toLocaleString()}>
            <span>{formatWhen(latest, kind, formatters)}</span>
            {fresh ? <span className="star-ago">{formatRelativeTime(latest.starredAt, now)}</span> : null}
          </time>
        </summary>
        <div className="star-group-body">
          {repo ? <button type="button" className="star-group-open" onClick={() => onRepoClick(repo)}>{openLabel}</button> : null}
          <ul className="star-group-list">
            {group.stars.map((star) => (
              <li key={`${star.user.login}-${star.starredAt}`}>
                <Avatar login={star.user.login} avatarUrl={star.user.avatarUrl} size={22} />
                <a className="star-user" href={star.user.url} target="_blank" rel="noreferrer">{star.user.login}</a>
                <time dateTime={star.starredAt} title={new Date(star.starredAt).toLocaleString()}>{formatWhen(star, kind, formatters)}</time>
              </li>
            ))}
          </ul>
        </div>
      </details>
    </li>
  );
}

export function StarsView({ data, error, reposByName, onRepoClick }: StarsViewProps) {
  const { language, t } = useI18n();
  const [repoFilter, setRepoFilter] = useState("");
  const now = Date.now();
  const stars = useMemo(() => data?.stars ?? [], [data]);
  const summary = useMemo(() => summarizeStars(stars, Date.now(), data?.totalStars ?? 0), [stars, data]);
  const repoCounts = useMemo(() => countStarsByRepo(stars), [stars]);
  const activeFilter = repoCounts.some((entry) => entry.repo === repoFilter) ? repoFilter : "";
  const visible = useMemo(() => (activeFilter ? stars.filter((star) => star.repo === activeFilter) : stars), [stars, activeFilter]);
  const periods = useMemo(() => groupStarsByPeriod(visible, Date.now()), [visible]);
  const formatters = useMemo<Formatters>(() => ({
    time: new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit" }),
    shortDate: new Intl.DateTimeFormat(language, { day: "numeric", month: "short" }),
  }), [language]);
  const labelFormats = useMemo(() => ({
    day: new Intl.DateTimeFormat(language, { weekday: "long", day: "numeric", month: "long" }),
    dayWithYear: new Intl.DateTimeFormat(language, { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
    weekStart: new Intl.DateTimeFormat(language, { day: "numeric", month: "long" }),
    weekStartWithYear: new Intl.DateTimeFormat(language, { day: "numeric", month: "long", year: "numeric" }),
    month: new Intl.DateTimeFormat(language, { month: "long", year: "numeric" }),
  }), [language]);
  const loading = t("common.loading");
  const truncated = data ? stars.length < data.totalStars : false;

  function periodLabel(period: StarPeriod): string {
    const thisYear = new Date(now).getFullYear();
    if (period.kind === "year") return period.key;
    if (period.kind === "month") return labelFormats.month.format(new Date(`${period.key}-15T12:00:00`));
    const date = new Date(`${period.key}T12:00:00`);
    const sameYear = date.getFullYear() === thisYear;
    if (period.kind === "week") return t("stars.weekOf", { date: (sameYear ? labelFormats.weekStart : labelFormats.weekStartWithYear).format(date) });
    const kind = describeDay(period.key, now);
    if (kind === "today") return t("stars.today");
    if (kind === "yesterday") return t("stars.yesterday");
    return (sameYear ? labelFormats.day : labelFormats.dayWithYear).format(date);
  }

  function renderEntries(period: StarPeriod) {
    if (activeFilter) {
      return period.stars.map((star) => (
        <StarEvent key={`${star.user.login}-${star.starredAt}`} star={star} kind={period.kind} now={now} formatters={formatters} repo={reposByName.get(star.repo)} onRepoClick={onRepoClick} />
      ));
    }
    return groupStarsByRepo(period.stars).map((group) => (group.stars.length > 1 ? (
      <RepoGroup key={group.repo} group={group} openLabel={t("stars.openRepository")} kind={period.kind} now={now} formatters={formatters} repo={reposByName.get(group.repo)} onRepoClick={onRepoClick} />
    ) : (
      <StarEvent key={group.repo} star={group.stars[0]} kind={period.kind} now={now} formatters={formatters} repo={reposByName.get(group.repo)} onRepoClick={onRepoClick} />
    )));
  }

  if (error) {
    return (
      <div className="empty">
        <div className="big">{t("stars.unavailable")}</div>
        <div>{error}</div>
      </div>
    );
  }

  return (
    <div className="view-stars">
      <section className="stats">
        <div className="stat"><div className="k">{t("stars.last7Days")}</div><div className="v">{data ? formatGain(summary.last7Days) : loading}</div><div className="sub">{t("stars.newStars")}</div></div>
        <div className="stat"><div className="k">{t("stars.last30Days")}</div><div className="v">{data ? formatGain(summary.last30Days) : loading}</div><div className="sub">{t("stars.newStars")}</div></div>
        <div className="stat"><div className="k">{t("stats.totalStars")}</div><div className="v">{data ? formatNumber(data.totalStars) : loading}</div><div className="sub">{data ? t("stars.acrossRepos", { count: formatNumber(data.repoCount) }) : loading}</div></div>
        <div className="stat">
          <div className="k">{t("stars.topRepo")}</div>
          <div className="v stars-top-repo" title={summary.topRepo?.repo}>{data ? summary.topRepo?.repo.split("/")[1] ?? "—" : loading}</div>
          <div className="sub">{summary.topRepo ? t("stars.topRepoSub", { count: formatNumber(summary.topRepo.count), total: formatNumber(stars.length) }) : data ? t("stars.empty") : loading}</div>
        </div>
      </section>

      {!data ? (
        <div className="empty">{t("common.loadingEllipsis")}</div>
      ) : !stars.length ? (
        <div className="empty">
          <div className="big">{t("stars.empty")}</div>
          <div>{t("stars.emptyText")}</div>
        </div>
      ) : (
        <>
          <div className="toolbar">
            <span className="count-chip"><strong>{formatNumber(visible.length)}</strong> {t("common.of")} <span>{formatNumber(stars.length)}</span> {t("common.shown")}</span>
            <div className="spacer" />
            <label htmlFor="stars-repo">{t("stars.repository")}</label>
            <select id="stars-repo" className="sort" value={activeFilter} onChange={(event) => setRepoFilter(event.target.value)}>
              <option value="">{t("stars.allRepositories")}</option>
              {repoCounts.map((entry) => <option key={entry.repo} value={entry.repo}>{entry.repo} ({formatNumber(entry.count)})</option>)}
            </select>
          </div>
          <div className="stars-timeline">
            {periods.map((period) => {
              const label = periodLabel(period);
              return (
                <section className={`stars-day stars-period-${period.kind}`} key={`${period.kind}-${period.key}`} aria-label={label}>
                  <header className="stars-day-head">
                    <h3>{label}</h3>
                    <span className="stars-day-count"><StarIcon /> {formatNumber(period.stars.length)}</span>
                  </header>
                  <ol className="stars-day-list">{renderEntries(period)}</ol>
                </section>
              );
            })}
          </div>
          {truncated ? <p className="stars-footnote">{t("stars.truncated", { shown: formatNumber(stars.length), total: formatNumber(data.totalStars) })}</p> : null}
        </>
      )}
    </div>
  );
}
