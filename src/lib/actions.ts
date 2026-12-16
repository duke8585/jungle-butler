import type { EventCreate } from "../../shared/api";
import type { CareEvent, EventId, TaskId } from "../../shared/model";
import { api, errorText } from "./api";
import { refreshAll } from "./resource";
import { signal, useSignal } from "./signal";
import { dismissToast, showToast } from "./toast";

/** Tasks whose event is in flight: their rows leave the agenda at the tap instead of after the round trip. */
const inFlight = signal<ReadonlySet<TaskId>>(new Set());
export const useInFlight = (): ReadonlySet<TaskId> => useSignal(inFlight);

const setInFlight = (id: TaskId, on: boolean): void => {
  const next = new Set(inFlight.get());
  if (on) next.add(id);
  else next.delete(id);
  inFlight.set(next);
};

async function undo(id: EventId): Promise<void> {
  try {
    await api(`/events/${encodeURIComponent(id)}`, { method: "DELETE" });
    dismissToast();
    await refreshAll();
  } catch (e) {
    showToast(errorText(e), { tone: "error" });
  }
}

/** Record an event, then offer to take it back for a few seconds. `text` names what happened, e.g. "Basil: water done". */
export async function logEvent(input: EventCreate, text: string): Promise<boolean> {
  const hide = input.kind !== "note" ? input.taskId : undefined;
  if (hide) setInFlight(hide, true);
  try {
    const { event } = await api<{ event: CareEvent }>("/events", { json: input });
    showToast(text, { undo: () => undo(event.id) });
    await refreshAll();
    return true;
  } catch (e) {
    showToast(errorText(e), { tone: "error" });
    return false;
  } finally {
    if (hide) setInFlight(hide, false);
  }
}
