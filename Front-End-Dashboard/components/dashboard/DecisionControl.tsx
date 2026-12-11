"use client";

/* The operator's decision on a prescriptive output (panel revision Z4, Dec 2026): Accept, Modify or Reject, with a
 * note (required to modify or reject). One control, mounted at the foot of every prescriptive card and of the
 * Sandbox's Recommendations card, so the decision step of the loop happens on the screen that made the
 * recommendation.
 *
 * What is recorded is what the card showed at that moment (`recommendation`, `values`, `context`), with the
 * verified user and role, in the audit log (lib/decisions.ts). A decision is remembered for this tab until the
 * recommendation's wording changes (a new forecast run, another filter), when the control asks again; "Change"
 * records a newer decision, which replaces the earlier one in the K12 count without erasing it from the log.
 */

import { useEffect, useId, useRef, useState } from "react";
import { Check, ClipboardCheck, PencilLine, X } from "lucide-react";
import InfoTooltip from "./InfoTooltip";
import { useServerRole } from "../../lib/use-server-role";
import {
  DECISION_NOTE_MAX, recommendationKey, recordDecision,
  type DecisionCardId, type DecisionChoice, type DecisionContext, type DecisionValues,
} from "../../lib/decisions";
import styles from "./DecisionControl.module.css";

const CHOICES: { value: DecisionChoice; label: string; verb: string; Icon: typeof Check }[] = [
  { value: "accepted", label: "Accept", verb: "Accepted", Icon: Check },
  { value: "modified", label: "Modify", verb: "Modified", Icon: PencilLine },
  { value: "rejected", label: "Reject", verb: "Rejected", Icon: X },
];

const ROLE_LABEL: Record<string, string> = {
  "data-analyst": "Data analyst",
  "tcc-operator": "TCC operator",
  "incident-operator": "Incident operator",
};

type Recorded = { choice: DecisionChoice; at: string; role: string | null; note: string };
/** What the card showed when the operator opened the form: what gets recorded, even if the card refreshes meanwhile. */
type Snapshot = { key: string; recommendation: string; values?: DecisionValues; context?: DecisionContext };

const STORE = "smartflow:decision:";
function readStored(key: string): Recorded | null {
  try {
    const raw = sessionStorage.getItem(STORE + key);
    return raw ? (JSON.parse(raw) as Recorded) : null;
  } catch {
    return null;
  }
}
function writeStored(key: string, r: Recorded): void {
  try {
    sessionStorage.setItem(STORE + key, JSON.stringify(r));
  } catch {
    // No sessionStorage: the decision is still recorded; the card simply asks again after a reload.
  }
}

const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" });

export default function DecisionControl({
  card,
  recommendation,
  values,
  context,
  subject,
  className,
}: {
  card: DecisionCardId;
  /** The recommendation as the card words it now, in one line: the snapshot the decision is about. */
  recommendation: string;
  /** The figures behind it at this moment (forecast, chance, exits, minutes...). */
  values?: DecisionValues;
  /** Where and when it applies: exit or segment, time window, model or run time. */
  context?: DecisionContext;
  /** What makes two moments "the same recommendation" for remembering the decision; defaults to the wording. The
   *  Sandbox passes its wording with the live figures masked, so a speed that moves every second does not ask again. */
  subject?: string;
  className?: string;
}) {
  const role = useServerRole();
  const key = recommendationKey(card, subject ?? recommendation);
  const [recorded, setRecorded] = useState<Recorded | null>(null);
  const [choosing, setChoosing] = useState<DecisionChoice | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const noteId = useId();
  const snap = useRef<Snapshot | null>(null);

  // A new recommendation: show what was decided on it, if anything. An open form is left alone (it records the
  // snapshot taken when it was opened), so a card that refreshes never throws away a note being typed.
  useEffect(() => {
    if (snap.current) return;
    setRecorded(readStored(key));
    setError(null);
  }, [key]);

  // An account still waiting for a role can record nothing; the API would refuse it.
  if (role === "pending" || !recommendation.trim()) return null;

  const needsNote = choosing === "modified" || choosing === "rejected";
  const canSubmit = !!choosing && !busy && (!needsNote || note.trim().length > 0);

  const open = (c: DecisionChoice | null) => {
    // The first click takes the snapshot; switching between Accept, Modify and Reject keeps it.
    if (c && !snap.current) snap.current = { key, recommendation, values, context };
    if (!c) {
      // Closing without recording: show the decision on what the card says now (it may have refreshed meanwhile).
      snap.current = null;
      setRecorded(readStored(key));
    }
    setError(null);
    setChoosing(c);
  };

  const submit = async () => {
    const shot = snap.current;
    if (!choosing || !canSubmit || !shot) return;
    setBusy(true);
    setError(null);
    const r = await recordDecision({ card, decision: choosing, note, recommendation: shot.recommendation, values: shot.values, context: shot.context });
    setBusy(false);
    if (!r.ok) {
      setError(r.message);
      return;
    }
    const rec: Recorded = { choice: choosing, at: r.at, role: r.role, note: note.trim() };
    writeStored(shot.key, rec);
    snap.current = null;
    setRecorded(rec);
    setChoosing(null);
    setNote("");
  };

  const pick = (c: DecisionChoice) => open(choosing === c ? null : c);

  const done = recorded && !choosing;
  const doneChoice = done ? CHOICES.find((c) => c.value === recorded.choice)! : null;

  return (
    <footer className={`${styles.dc}${className ? ` ${className}` : ""}`} data-decision-card={card}>
      <div className={styles.row}>
        <span className={styles.label}>
          <ClipboardCheck size={15} strokeWidth={2.2} aria-hidden="true" />
          Your decision
          <InfoTooltip text="Accept, Modify or Reject this recommendation. It is recorded in the Audit Log (Decisions) under your name and role, with what this card shows right now, and counts toward K12, the acceptance rate = accepted ÷ (accepted + modified + rejected). A note is required to modify or reject." />
        </span>

        {done && doneChoice ? (
          <span className={`${styles.done} ${styles[recorded.choice]}`} role="status">
            <doneChoice.Icon size={14} strokeWidth={2.4} aria-hidden="true" />
            <b>{doneChoice.verb}</b>
            <span className={styles.meta}>
              {timeOf(recorded.at)}
              {recorded.role ? ` · as ${ROLE_LABEL[recorded.role] ?? recorded.role}` : ""}
            </span>
            {recorded.note && <span className={styles.doneNote} title={recorded.note}>“{recorded.note}”</span>}
            <button type="button" className={styles.link} onClick={() => open(recorded.choice)}>
              Change
            </button>
          </span>
        ) : (
          <div className={styles.btns} role="group" aria-label="Decision on this recommendation">
            {CHOICES.map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                className={`${styles.btn} ${styles[value]}${choosing === value ? ` ${styles.on}` : ""}`}
                aria-pressed={choosing === value}
                aria-expanded={choosing === value}
                aria-controls={choosing === value ? noteId : undefined}
                onClick={() => pick(value)}
                disabled={busy}
              >
                <Icon size={14} strokeWidth={2.4} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {choosing && (
        <div className={styles.form} id={noteId}>
          <label className={styles.noteLabel} htmlFor={`${noteId}-note`}>
            {choosing === "accepted" ? "Note (optional)" : choosing === "modified" ? "What will you change? (required)" : "Why not? (required)"}
          </label>
          <textarea
            id={`${noteId}-note`}
            className={styles.note}
            rows={2}
            maxLength={DECISION_NOTE_MAX}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              choosing === "accepted"
                ? "Anything worth keeping with the record"
                : choosing === "modified"
                  ? "e.g. staff one hour earlier; only two units available"
                  : "e.g. no crew on shift; conditions already cleared"
            }
            aria-required={needsNote}
            autoFocus
          />
          <div className={styles.formFoot}>
            <span className={styles.count} aria-live="polite">
              {note.length}/{DECISION_NOTE_MAX}
            </span>
            {error && (
              <span className={styles.error} role="alert">
                {error}
              </span>
            )}
            <span className={styles.gap} />
            <button type="button" className={styles.cancel} onClick={() => { open(null); setNote(""); }} disabled={busy}>
              Cancel
            </button>
            <button type="button" className={styles.submit} onClick={submit} disabled={!canSubmit} aria-disabled={!canSubmit}>
              {busy ? "Recording…" : `Record ${CHOICES.find((c) => c.value === choosing)!.verb.toLowerCase()}`}
            </button>
          </div>
        </div>
      )}
    </footer>
  );
}
