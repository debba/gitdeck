import { useI18n } from "../i18n/I18nProvider";

export function ProjectLinks() {
  const { t } = useI18n();
  return (
    <>
      <a className="app-footer-link" href="https://apps.apple.com/app/gitdeck/id6823301187" target="_blank" rel="noreferrer">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="6" y="2" width="12" height="20" rx="3" />
          <path d="M10 18h4" strokeLinecap="round" />
        </svg>
        {t("project.downloadIos")}
      </a>
      <a className="app-footer-link" href="https://github.com/sponsors/debba" target="_blank" rel="noreferrer">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
          <path d="M20.8 4.7a5.5 5.5 0 0 0-7.8 0L12 5.8l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.5a5.5 5.5 0 0 0 0-7.8Z" />
        </svg>
        {t("project.donate")}
      </a>
    </>
  );
}
