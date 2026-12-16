import { useState } from "react";
import { addDays } from "../../shared/date";
import type { LocalDate, PlantId, TaskId } from "../../shared/model";
import { logEvent } from "../lib/actions";
import { kindIcon } from "../lib/kinds";
import { Link } from "../lib/router";
import { Sheet } from "./Sheet";

export type TaskTarget = { plantId: PlantId; taskId: TaskId; plantName: string; kind: string };

const SNOOZES = [1, 2, 7];

/** What can happen to one task besides "done": skip it, push it back, or leave a note about it. */
export function TaskSheet({ target, today, onClose, editHref }: { target: TaskTarget; today: LocalDate; onClose: () => void; editHref?: string }) {
  const { plantId, taskId, plantName, kind } = target;
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState("");
  const label = `${plantName}: ${kind}`;
  const act = (input: Parameters<typeof logEvent>[0], text: string) => {
    onClose();
    void logEvent(input, text);
  };

  return (
    <Sheet title={`${kindIcon(kind)} ${plantName}`} onClose={onClose}>
      {writing ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (note.trim()) act({ kind: "note", plantId, taskId, note }, `${label}: note added`);
          }}
        >
          <label>
            Note about this {kind} task
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              maxLength={2000}
              ref={(el) => el?.focus()}
              placeholder="Sprayed both sides of the leaves"
            />
          </label>
          <div className="row-actions">
            <button type="submit" className="primary" disabled={!note.trim()}>
              Save note
            </button>
            <button type="button" className="ghost" onClick={() => setWriting(false)}>
              Back
            </button>
          </div>
        </form>
      ) : (
        <div className="menu">
          <button type="button" onClick={() => act({ kind: "skip", plantId, taskId }, `${label} skipped`)}>
            Skip this time
            <small>Not needed now. The schedule restarts from today.</small>
          </button>
          {SNOOZES.map((days) => (
            <button
              type="button"
              key={days}
              onClick={() =>
                act({ kind: "snooze", plantId, taskId, snoozeUntil: addDays(today, days) }, `${label} snoozed ${days === 1 ? "1 day" : `${days} days`}`)
              }
            >
              Snooze {days} {days === 1 ? "day" : "days"}
            </button>
          ))}
          <button type="button" onClick={() => setWriting(true)}>
            Add note
          </button>
          {editHref && (
            <Link href={editHref} onClick={onClose}>
              Edit task
            </Link>
          )}
        </div>
      )}
    </Sheet>
  );
}
