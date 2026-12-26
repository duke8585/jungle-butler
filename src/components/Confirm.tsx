import { useId, useState } from "react";
import { useArmed } from "../lib/armed";

/** Two-tap destructive action: stays in place with reserved width, arms for 5 s with a consequence note, commits on deliberate second tap. */
export function Confirm({
  label,
  prompt,
  confirmLabel,
  onConfirm,
}: {
  label: string;
  prompt: string;
  confirmLabel: string;
  onConfirm: () => Promise<void> | void;
}) {
  const { armed, tap, armedProps } = useArmed<"confirm">();
  const [busy, setBusy] = useState(false);
  const noteId = useId();
  const isArmed = armed === "confirm";
  const busyLabel = `${confirmLabel.replace(/\?$/, "")}…`;

  const onClick = async () => {
    if (busy || !tap("confirm")) return;
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className={isArmed ? "confirm-btn danger armed" : "confirm-btn ghost danger"}
        aria-disabled={busy || undefined}
        aria-describedby={isArmed ? noteId : undefined}
        onClick={() => void onClick()}
        {...armedProps("confirm")}
      >
        <span className="confirm-sizer" aria-hidden="true">
          {label}
        </span>
        <span className="confirm-sizer" aria-hidden="true">
          {confirmLabel}
        </span>
        <span className="confirm-sizer" aria-hidden="true">
          {busyLabel}
        </span>
        <span className="confirm-label">{busy ? busyLabel : isArmed ? confirmLabel : label}</span>
      </button>
      <div className="confirm-note-wrap">
        <span className="confirm-note-sizer" aria-hidden="true">
          {prompt}
        </span>
        <p id={noteId} className="confirm-note" role="status">
          {isArmed ? prompt : ""}
        </p>
      </div>
    </>
  );
}
