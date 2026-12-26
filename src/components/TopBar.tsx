import type { MeResponse } from "../../shared/api";
import type { LocalDate } from "../../shared/model";
import { compactDate } from "../lib/format";
import { useHome } from "../lib/home";
import { useResource } from "../lib/resource";
import { Link, usePath } from "../lib/router";

const SSO_NAME: Record<NonNullable<MeResponse["provider"]>, string> = {
  google: "Google",
  github: "GitHub",
  dev: "Dev",
};

const browserToday = (): LocalDate => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` as LocalDate;
};

/** Full-width translucent top bar: brand (home), date, and info on the left; user + log out, GitHub, and settings gear on the right. */
export function TopBar() {
  const home = useHome();
  const me = useResource<MeResponse>("/me").data;
  const path = usePath();
  const today = home?.today ?? browserToday();
  const loginTitle = me ? (me.provider ? `Logged in as ${me.user} via ${SSO_NAME[me.provider]}` : `Logged in as ${me.user}`) : undefined;
  return (
    <header className="top-bar">
      <Link href="/" className="brand" aria-label="jungle-butler: home">
        <span className="brand-name">jungle-butler</span>
      </Link>
      <span className="top-date">{compactDate(today)}</span>
      <Link
        href="/info"
        className={`top-icon help-icon${path === "/info" ? " current" : ""}`}
        aria-label="Info and help"
        title="About jungle-butler"
        aria-current={path === "/info" ? "page" : undefined}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9.25" />
          <path d="M9.6 9.5a2.5 2.5 0 0 1 4.7.8c0 1.6-2.3 2.1-2.3 3.4" />
          <circle cx="12" cy="17.2" r="0.7" fill="currentColor" stroke="none" />
        </svg>
      </Link>
      <form method="post" action="/logout" className="who small">
        {me && (
          <span className="who-name" title={loginTitle}>
            {me.user}
          </span>
        )}
        <button type="submit" className="link" title={loginTitle}>
          log out
        </button>
      </form>
      {me?.repoUrl && (
        <a href={me.repoUrl} className="top-icon" target="_blank" rel="noreferrer" title="jungle-butler on GitHub">
          <span className="sr-only">jungle-butler on GitHub</span>
          <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
          </svg>
        </a>
      )}
      <Link
        href="/settings"
        className={`top-icon${path === "/settings" ? " current" : ""}`}
        aria-label="Settings: rooms, plants, themes"
        title="Settings"
        aria-current={path === "/settings" ? "page" : undefined}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="3.2" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l-.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
        </svg>
      </Link>
    </header>
  );
}
