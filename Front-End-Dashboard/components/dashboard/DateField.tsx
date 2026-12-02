"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import styles from "./DateField.module.css";

/**
 * A date field with the dashboard's own calendar, in place of <input type="date">,
 * whose popup the browser draws and no stylesheet can reach (30 Nov 2026).
 *
 * Same contract as the native input: value and min/max are YYYY-MM-DD strings,
 * "" means empty, and onChange receives YYYY-MM-DD or "" (Clear).
 *
 * The popover is portalled to <body>, position: fixed and placed from the trigger's
 * rectangle, so a modal (whose entry animation transforms it) or a card with
 * overflow hidden cannot clip or offset it. It keeps the page's theme because the
 * theme lives on <html>.
 */

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const POPOVER_W = 296;
const POPOVER_H = 372;

const pad = (n: number) => String(n).padStart(2, "0");
const toIso = (dt: Date) => `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
// Parsed by hand: new Date("YYYY-MM-DD") is read as UTC and can land a day early.
const fromIso = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const isIso = (v: string | undefined | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
const addDays = (iso: string, n: number) => {
  const dt = fromIso(iso);
  dt.setDate(dt.getDate() + n);
  return toIso(dt);
};
const label = (iso: string) =>
  fromIso(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export default function DateField({
  value,
  onChange,
  min,
  max,
  id,
  ariaLabel,
  placeholder = "Pick a date",
  className = "",
  clearable = true,
}: {
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
  id?: string;
  ariaLabel?: string;
  placeholder?: string;
  className?: string;
  clearable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [view, setView] = useState<{ y: number; m: number }>(() => {
    const dt = isIso(value) ? fromIso(value) : new Date();
    return { y: dt.getFullYear(), m: dt.getMonth() };
  });
  const [focusIso, setFocusIso] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const today = toIso(new Date());
  const lo = isIso(min) ? min : null;
  const hi = isIso(max) ? max : null;
  const allowed = (iso: string) => (!lo || iso >= lo) && (!hi || iso <= hi);

  // Open on the selected day's month (or today's), with that day focused.
  useEffect(() => {
    if (!open) return;
    const start = isIso(value) ? value : allowed(today) ? today : lo ?? hi ?? today;
    const dt = fromIso(start);
    setView({ y: dt.getFullYear(), m: dt.getMonth() });
    setFocusIso(start);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Under the trigger, flipped above it when there is no room, kept inside the viewport.
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const place = () => {
      const r = triggerRef.current!.getBoundingClientRect();
      const left = Math.max(8, Math.min(r.left, window.innerWidth - POPOVER_W - 8));
      const below = r.bottom + 8;
      const top = below + POPOVER_H > window.innerHeight && r.top - POPOVER_H - 8 > 8 ? r.top - POPOVER_H - 8 : below;
      setPos({ top, left });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  // Close on an outside click or Escape. Escape stops here so a surrounding modal stays open.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (popRef.current?.contains(t) || triggerRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  // Keep keyboard focus on the focused day as it moves.
  useEffect(() => {
    if (!open || !focusIso) return;
    popRef.current?.querySelector<HTMLButtonElement>(`[data-iso="${focusIso}"]`)?.focus({ preventScroll: true });
  }, [open, focusIso, view, pos]);

  const pick = (iso: string) => {
    if (!allowed(iso)) return;
    onChange(iso);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const shiftMonth = (n: number) => setView(({ y, m }) => {
    const dt = new Date(y, m + n, 1);
    return { y: dt.getFullYear(), m: dt.getMonth() };
  });

  const moveFocus = (iso: string) => {
    const dt = fromIso(iso);
    setFocusIso(iso);
    setView({ y: dt.getFullYear(), m: dt.getMonth() });
  };

  const onGridKey = (e: React.KeyboardEvent) => {
    if (!focusIso) return;
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (e.key in steps) {
      e.preventDefault();
      moveFocus(addDays(focusIso, steps[e.key]));
    } else if (e.key === "PageUp" || e.key === "PageDown") {
      e.preventDefault();
      const dt = fromIso(focusIso);
      dt.setMonth(dt.getMonth() + (e.key === "PageUp" ? -1 : 1));
      moveFocus(toIso(dt));
    }
  };

  // Six full weeks, starting on the Sunday on or before the 1st, so the grid never changes height.
  const first = new Date(view.y, view.m, 1);
  const gridStart = toIso(new Date(view.y, view.m, 1 - first.getDay()));
  const cells = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const monthTitle = first.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const prevDisabled = !!lo && toIso(new Date(view.y, view.m, 0)) < lo;
  const nextDisabled = !!hi && toIso(new Date(view.y, view.m + 1, 1)) > hi;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className={`${styles.trigger} ${open ? styles.triggerOpen : ""} ${className}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel ? `${ariaLabel}${isIso(value) ? `: ${label(value)}` : ""}` : undefined}
      >
        <span className={isIso(value) ? styles.value : styles.placeholder}>{isIso(value) ? label(value) : placeholder}</span>
        <Calendar size={16} strokeWidth={2} aria-hidden="true" className={styles.icon} />
      </button>

      {open && pos && createPortal(
        <div
          ref={popRef}
          className={styles.popover}
          style={{ top: pos.top, left: pos.left, width: POPOVER_W }}
          role="dialog"
          aria-label={ariaLabel ? `Choose ${ariaLabel.toLowerCase()}` : "Choose a date"}
        >
          <div className={styles.header}>
            <span className={styles.title} aria-live="polite">{monthTitle}</span>
            <div className={styles.navs}>
              <button type="button" className={styles.nav} onClick={() => shiftMonth(-1)} disabled={prevDisabled} aria-label="Previous month">
                <ChevronLeft size={17} strokeWidth={2.2} />
              </button>
              <button type="button" className={styles.nav} onClick={() => shiftMonth(1)} disabled={nextDisabled} aria-label="Next month">
                <ChevronRight size={17} strokeWidth={2.2} />
              </button>
            </div>
          </div>

          <div className={styles.grid} role="grid" onKeyDown={onGridKey}>
            {WEEKDAYS.map((w) => (
              <div key={w} className={styles.weekday} role="columnheader">{w}</div>
            ))}
            {cells.map((iso) => {
              const dt = fromIso(iso);
              const outside = dt.getMonth() !== view.m;
              const selected = iso === value;
              const isToday = iso === today;
              const ok = allowed(iso);
              return (
                <button
                  key={iso}
                  type="button"
                  data-iso={iso}
                  tabIndex={iso === focusIso ? 0 : -1}
                  className={[
                    styles.day,
                    outside ? styles.outside : "",
                    isToday ? styles.today : "",
                    selected ? styles.selected : "",
                  ].join(" ")}
                  disabled={!ok}
                  aria-pressed={selected}
                  aria-label={`${fromIso(iso).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}${isToday ? ", today" : ""}`}
                  onClick={() => pick(iso)}
                  onFocus={() => setFocusIso(iso)}
                >
                  {dt.getDate()}
                </button>
              );
            })}
          </div>

          <div className={styles.foot}>
            {clearable ? (
              <button type="button" className={styles.link} onClick={() => { onChange(""); setOpen(false); triggerRef.current?.focus(); }} disabled={!isIso(value)}>
                Clear
              </button>
            ) : <span />}
            <button type="button" className={`${styles.link} ${styles.linkAccent}`} onClick={() => pick(today)} disabled={!allowed(today)}>
              Today
            </button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
