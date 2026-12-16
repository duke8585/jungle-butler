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

/** Persistent top navigation bar: logo (home), date, logged-in user + SSO, info, and settings. */
export function TopBar() {
  const home = useHome();
  const me = useResource<MeResponse>("/me").data;
  const path = usePath();
  const today = home?.today ?? browserToday();
  const whoText = me ? (me.provider ? `${me.user} · ${SSO_NAME[me.provider]}` : me.user) : null;
  return (
    <nav className="top-bar" aria-label="Main">
      <Link href="/" className="brand-link" aria-label="jungle-butler: home">
        <img src="/icon.svg" alt="" width={28} height={28} className="brand-icon" />
      </Link>
      <span className="top-date">{compactDate(today)}</span>
      <div className="top-actions">
        {whoText && (
          <Link href="/settings" className="who-pill" aria-label={`Logged in as ${whoText}. Open settings`}>
            {whoText}
          </Link>
        )}
        <Link
          href="/info"
          className={`top-icon${path === "/info" ? " current" : ""}`}
          aria-label="Info and help"
          aria-current={path === "/info" ? "page" : undefined}
        >
          ⓘ
        </Link>
        <Link
          href="/settings"
          className={`top-icon${path === "/settings" ? " current" : ""}`}
          aria-label="Settings: rooms, plants, themes, log out"
          aria-current={path === "/settings" ? "page" : undefined}
        >
          ⚙
        </Link>
      </div>
    </nav>
  );
}
