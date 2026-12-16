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

/** Full-width translucent top bar matching worg and fridge-door: brand (home), date, info, settings gear, user + log out. */
export function TopBar() {
  const home = useHome();
  const me = useResource<MeResponse>("/me").data;
  const path = usePath();
  const today = home?.today ?? browserToday();
  const loginTitle = me ? (me.provider ? `Logged in as ${me.user} via ${SSO_NAME[me.provider]}` : `Logged in as ${me.user}`) : undefined;
  return (
    <header className="top-bar">
      <Link href="/" className="brand" aria-label="jungle-butler: home">
        jungle-butler
      </Link>
      <span className="top-date">{compactDate(today)}</span>
      <Link
        href="/info"
        className={`top-icon help-icon${path === "/info" ? " current" : ""}`}
        aria-label="Info and help"
        title="About jungle-butler"
        aria-current={path === "/info" ? "page" : undefined}
      >
        ?
      </Link>
      <Link
        href="/settings"
        className={`top-icon${path === "/settings" ? " current" : ""}`}
        aria-label="Settings: rooms, plants, themes"
        title="Settings"
        aria-current={path === "/settings" ? "page" : undefined}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="3.2" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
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
    </header>
  );
}
