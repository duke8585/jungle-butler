import { useState } from "react";

/** A destructive action that asks once, in place, before it runs. `compact` shows a red "✕" (named by `label` for screen readers) instead of a labelled button. */
export function Confirm({
  label,
  prompt,
  confirmLabel,
  onConfirm,
  compact,
}: {
  label: string;
  prompt: string;
  confirmLabel: string;
  onConfirm: () => Promise<void> | void;
  compact?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!asking)
    return compact ? (
      <button type="button" className="remove-x" aria-label={label} onClick={() => setAsking(true)}>
        ✕
      </button>
    ) : (
      <button type="button" className="ghost danger" onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  return (
    <div className="confirm" role="alert">
      <span>{prompt}</span>
      <button
        type="button"
        className="danger"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await onConfirm();
          } finally {
            setBusy(false);
            setAsking(false);
          }
        }}
      >
        {confirmLabel}
      </button>
      <button type="button" className="ghost" onClick={() => setAsking(false)}>
        Cancel
      </button>
    </div>
  );
}
