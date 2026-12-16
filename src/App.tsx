import { useEffect, useState } from "react";

type Me = { state: "loading" } | { state: "ready"; user: string } | { state: "error" };

export function App() {
  const [me, setMe] = useState<Me>({ state: "loading" });

  useEffect(() => {
    let live = true;
    fetch("/api/me")
      .then(async (res) => {
        // The cached shell can outlive the session; send the person to log in again.
        if (res.status === 401) return location.assign("/login");
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as { user: string };
        if (live) setMe({ state: "ready", user: body.user });
      })
      .catch(() => live && setMe({ state: "error" }));
    return () => {
      live = false;
    };
  }, []);

  return (
    <main className="page">
      <h1>jungle-butler</h1>
      {me.state === "loading" && <p className="muted">Loading</p>}
      {me.state === "error" && <p className="err">Could not reach the server. Check your connection and reload.</p>}
      {me.state === "ready" && (
        <>
          <p>
            Logged in as <strong>{me.user}</strong>
          </p>
          <form method="post" action="/logout">
            <button type="submit" className="link">
              Log out
            </button>
          </form>
        </>
      )}
    </main>
  );
}
