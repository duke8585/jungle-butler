import type { ReactNode } from "react";
import { Link } from "../lib/router";

/** The top bar: the app name on home, otherwise a back link and the page title. `back` says where it goes. */
export function Header({ title, back, backLabel, action }: { title: string; back?: string; backLabel?: string; action?: ReactNode }) {
  return (
    <header className="app-header">
      {back && (
        <Link href={back} className="header-btn" aria-label={backLabel ?? "Back"}>
          ‹
        </Link>
      )}
      <h1>{title}</h1>
      {action}
    </header>
  );
}
