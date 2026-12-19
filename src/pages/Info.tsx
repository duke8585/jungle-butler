import { Header } from "../components/Header";
import { Link } from "../lib/router";

export function InfoPage() {
  const mcpUrl = `${location.origin}/mcp`;
  return (
    <>
      <Header title="About jungle-butler" back="/" backLabel="Back to home" />
      <main className="page stack">
        <section className="card info-card">
          <h2>How it works</h2>
          <p>
            One shared garden journal for your household. Everyone sees and updates the same rooms, plants, care tasks, and timeline. jungle-butler tracks{" "}
            <strong>when</strong> to care; your pots and indicators decide how much.
          </p>
        </section>

        <section className="card info-card">
          <h2>Schedules &amp; winter</h2>
          <ul className="info-list">
            <li>
              <strong>Days after last done</strong> — restarts the clock whenever done or skipped (best for watering).
            </li>
            <li>
              <strong>Every N days</strong> — keeps a fixed rhythm from the start date, even if done late.
            </li>
            <li>
              <strong>Every Nth time</strong> — triggers after N completions of another task (e.g. fertilize with every 3rd watering).
            </li>
            <li>
              <strong>Winter factor</strong> — stretches day-based intervals automatically in winter. Which months count as winter and by how much is set for
              the whole household under Settings → Seasons. Fertilizing set to every Nth watering stretches with the watering.
            </li>
          </ul>
        </section>

        <section className="card info-card">
          <h2>Editing &amp; removing</h2>
          <ul className="info-list">
            <li>
              Tap <strong>Watered / Done</strong> on the home screen (with a quick <strong>Undo</strong> bar), or <strong>Later…</strong> to skip, snooze, or
              add a note with photos (from your Photo Library or camera, resized on-device and stored privately).
            </li>
            <li>
              On a plant page, tap red <strong>✕</strong> twice to remove a task or timeline entry. Removing a task keeps its past history on the timeline;
              deleting a timeline entry recalculates due dates without it.
            </li>
            <li>
              Archived plants stay under <Link href="/settings">Settings</Link> → <strong>Show archived</strong> and can be restored anytime.
            </li>
          </ul>
        </section>

        <section className="card info-card">
          <h2>Icons &amp; MCP</h2>
          <ul className="info-list">
            <li>New plants automatically get a sticker icon drawn by Workers AI; tap New icon on any plant page to redraw it.</li>
            <li>
              Connect an AI client over OAuth MCP using <code className="inline-code">{mcpUrl}</code>. Everything done over MCP is logged under the user who
              approved the connection.
            </li>
          </ul>
        </section>
      </main>
    </>
  );
}
