import { useState } from "react";
import { useSignal } from "../lib/signal";
import { dismissToast, toast } from "../lib/toast";

/** One message at the bottom, with Undo when the action can be taken back. */
export function Toaster() {
  const current = useSignal(toast);
  const [undoing, setUndoing] = useState(false);
  if (!current) return null;
  const { undo } = current;
  return (
    <div className={`toast ${current.tone}`} role="status" key={current.id}>
      <span>{current.text}</span>
      {undo && (
        <button
          type="button"
          className="toast-btn"
          disabled={undoing}
          onClick={async () => {
            setUndoing(true);
            await undo();
            setUndoing(false);
          }}
        >
          Undo
        </button>
      )}
      <button type="button" className="toast-btn" onClick={dismissToast} aria-label="Dismiss">
        ×
      </button>
    </div>
  );
}
