import type { AnchorHTMLAttributes, MouseEvent } from "react";
import { signal, useSignal } from "./signal";

const path = signal(location.pathname + location.search);
window.addEventListener("popstate", () => path.set(location.pathname + location.search));

export function navigate(to: string, opts: { replace?: boolean } = {}): void {
  if (opts.replace) history.replaceState(null, "", to);
  else history.pushState(null, "", to);
  path.set(to);
  window.scrollTo(0, 0);
}

export const usePath = (): string => useSignal(path);

export type Route =
  | { name: "home" }
  | { name: "settings" }
  | { name: "info" }
  | { name: "plantNew"; roomId: string | null }
  | { name: "plant"; id: string; openPhoto: boolean }
  | { name: "plantEdit"; id: string }
  | { name: "taskNew"; plantId: string }
  | { name: "taskEdit"; plantId: string; taskId: string }
  | { name: "notFound" };

export function matchRoute(full: string): Route {
  const [pathPart = "", query = ""] = full.split("?");
  const p = pathPart.replace(/\/+$/, "") || "/";
  if (p === "/") return { name: "home" };
  if (p === "/settings") return { name: "settings" };
  if (p === "/info") return { name: "info" };
  if (p === "/plants/new") return { name: "plantNew", roomId: new URLSearchParams(query).get("room") };
  const seg = p.split("/").map(decodeURIComponent);
  if (seg[1] !== "plants" || !seg[2]) return { name: "notFound" };
  const id = seg[2];
  if (seg.length === 3) return { name: "plant", id, openPhoto: new URLSearchParams(query).get("photo") === "1" };
  if (seg.length === 4 && seg[3] === "edit") return { name: "plantEdit", id };
  if (seg.length === 5 && seg[3] === "tasks" && seg[4] === "new") return { name: "taskNew", plantId: id };
  if (seg.length === 5 && seg[3] === "tasks") return { name: "taskEdit", plantId: id, taskId: seg[4] ?? "" };
  return { name: "notFound" };
}

export const plantHref = (id: string): string => `/plants/${encodeURIComponent(id)}`;

export function Link({ href, onClick: extra, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>): void => {
    extra?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || rest.target) return;
    e.preventDefault();
    navigate(href);
  };
  return <a {...rest} href={href} onClick={onClick} />;
}
