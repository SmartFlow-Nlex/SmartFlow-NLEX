/**
 * Which time buckets a range is long enough to support.
 *
 * A trend needs at least two buckets to be a trend; one is a dot and zero is an
 * empty panel. Rolling a two-day range up to "monthly" produced a single bar
 * that could not be compared with anything, and the control gave no sign that
 * the choice was meaningless.
 *
 * The thresholds are two WHOLE buckets rather than two partial ones, because the
 * trend builders drop incomplete edge buckets — a "month" holding two days reads
 * as a collapse in a stacked chart, so it is trimmed. Asking for monthly over
 * 40 days would therefore leave a single complete month after trimming.
 */

export type Grain = "hourly" | "daily" | "weekly" | "monthly" | "yearly";

/** Whole days spanned by an inclusive from/to pair. */
export function rangeDays(from?: string, to?: string): number | null {
  if (!from || !to) return null;
  const a = new Date(`${from}T00:00:00`).getTime();
  const b = new Date(`${to}T00:00:00`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86_400_000) + 1;
}

const MIN_DAYS: Record<Exclude<Grain, "hourly">, number> = {
  daily: 2,
  weekly: 14,   // two whole weeks
  monthly: 60,  // two whole months, near enough
  /* Two whole years' worth (2 Dec 2026, user request): Yearly opens for All or a long Custom range and stays locked on
     3 and 12 months. A 12-month range touches two calendar years, but holds neither whole, so a span in days is the test. */
  yearly: 730,
};

const LABEL: Record<Exclude<Grain, "hourly">, string> = {
  daily: "two days",
  weekly: "two weeks",
  monthly: "two months",
  yearly: "two years",
};

/**
 * Why this grain cannot be used for a range of `days`, or null if it can.
 * Returns a sentence for a tooltip rather than a boolean, so the control can say
 * what is wrong instead of just refusing.
 */
export function grainBlockedReason(grain: Grain, days: number | null): string | null {
  if (grain === "hourly") return null; // its own rule; the API decides
  if (days == null) return null;       // range unknown yet — do not restrict
  const need = MIN_DAYS[grain];
  return days < need
    ? `Needs at least ${LABEL[grain]} of data — this range is ${days} day${days === 1 ? "" : "s"}`
    : null;
}

/** A YYYY-MM-DD day moved by `n` days, in calendar arithmetic (UTC, so no time zone can shift it). */
function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** First and last calendar day of a bucket: a week keyed by its Monday ("2026-01-05") or a month ("2026-01"). */
export function bucketSpan(key: string, grain: "weekly" | "monthly" | "yearly"): [string, string] {
  if (grain === "weekly") return [key, addDays(key, 6)];
  if (grain === "yearly") return [`${key.slice(0, 4)}-01-01`, `${key.slice(0, 4)}-12-31`];
  const [y, m] = key.split("-").map(Number);
  return [`${key}-01`, new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)];
}

/**
 * Which buckets of a summed weekly or monthly trend to draw, as the index range [lo, hi) of `keys` (sorted).
 *
 * A bucket at either end is drawn only if the data covers the whole of it (21 Nov 2026, audit T-1). The Traffic
 * trend summed each week and month, and a range rarely starts on a Monday or a 1st: the 12-month range began on a
 * Sunday, so its first "week" held one day and its first "month" seven, and both were drawn as a 76-87% collapse
 * beside whole periods. Only the edges can be cut by the range, so only they are tested; an interior bucket is kept
 * whatever it holds. A range shorter than one whole bucket keeps everything rather than drawing nothing.
 */
export function wholeBucketRange(
  keys: string[],
  grain: "weekly" | "monthly",
  firstDay: string,
  lastDay: string,
): { lo: number; hi: number } {
  let lo = 0;
  let hi = keys.length;
  const whole = (key: string) => {
    const [s, e] = bucketSpan(key, grain);
    return s >= firstDay && e <= lastDay;
  };
  if (hi > lo && !whole(keys[lo])) lo += 1;
  if (hi > lo && !whole(keys[hi - 1])) hi -= 1;
  return hi > lo ? { lo, hi } : { lo: 0, hi: keys.length };
}

/**
 * One year of a Yearly trend, inside the range [from, to] (inclusive YYYY-MM-DD): how many of its days the range covers,
 * and its label. Yearly trends are drawn as an AVERAGE PER DAY (2 Dec 2026, user choice), so a year the range or the
 * record cuts short (2026, to 24 May) sits fairly beside whole years instead of plotting as a collapse; its label says
 * which part of the year it is, "2026 (1 Jan – 24 May)". A whole year's label is just "2025".
 */
export function yearBucket(year: string, from: string, to: string): { days: number; label: string } {
  const y0 = `${year}-01-01`;
  const y1 = `${year}-12-31`;
  const s = from > y0 ? from : y0;
  const e = to < y1 ? to : y1;
  const days = e < s ? 0 : (rangeDays(s, e) ?? 0);
  if (s === y0 && e === y1) return { days, label: year };
  const dm = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return { days, label: `${year} (${dm(s)} – ${dm(e)})` };
}

/** The finest grain a range supports, used to demote an impossible selection. */
export function bestGrainFor(days: number | null, allowHourly: boolean): Grain {
  if (days == null) return "daily";
  if (days >= MIN_DAYS.monthly) return "monthly";
  if (days >= MIN_DAYS.weekly) return "weekly";
  return allowHourly ? "hourly" : "daily";
}

/**
 * X-axis label for a trend bucket, given the grain.
 *
 * The bucket keys are storage formats — "2026-01" for a month, "2026-01-05" for
 * a day or a week start, "2026-01-05 14:00" for an hour — and they were reaching
 * the axis almost untouched. Monthly rendered "2026-01" literally; daily and
 * weekly were sliced back to "2026-01"; two of the three tabs had no formatter at
 * all and printed the raw key.
 *
 * The grain also decides WHICH buckets get a label: the charts only draw one
 * where the period changes, so for daily and weekly the labelled bucket is the
 * first of a month and should read as that month, not as its date. That is why
 * daily and weekly share the monthly format rather than showing a day number
 * that would look arbitrary.
 */
export function axisLabelFor(grain: Grain): (key: string) => string {
  // A Yearly key is already its label ("2025", or "2026 (1 Jan – 24 May)" for a part-year).
  if (grain === "yearly") return (key) => key;
  if (grain === "hourly") {
    // Labelled at day boundaries, so the day is the useful part.
    return (key) => {
      const d = new Date(`${key.slice(0, 10)}T00:00:00`);
      return Number.isNaN(d.getTime())
        ? key
        : d.toLocaleDateString("en-US", { day: "numeric", month: "short" });
    };
  }
  return (key) => {
    // Month keys have no day; give them one so Date can parse them.
    const iso = key.length === 7 ? `${key}-01` : key.slice(0, 10);
    const d = new Date(`${iso}T00:00:00`);
    return Number.isNaN(d.getTime())
      ? key
      : d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
  };
}

/**
 * A week bucket (keyed by its Monday) as "Week of July 21, 2025 (Week 3)" (2 Dec 2026, user request). The week
 * number counts the Mondays of that month: the week starting on its 1st-7th is Week 1, 8th-14th Week 2, and so on,
 * so a week belongs to the month it starts in.
 */
export function weekOfLabel(key: string): string {
  const d = new Date(`${key.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return `Week of ${key}`;
  const day = d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  return `Week of ${day} (Week ${Math.ceil(d.getDate() / 7)})`;
}

/**
 * Full description of a bucket, for a tooltip.
 *
 * Deliberately more precise than the axis label. The axis only labels the bucket
 * that starts a month, so for daily and weekly it names the month — but a tooltip
 * is pointing at one specific bucket, and "Jan 2026" would not say which day of
 * January was under the cursor.
 */
export function bucketLabelFor(grain: Grain): (key: string) => string {
  return (key) => {
    // A Yearly key is already its label; the values say "a day" themselves.
    if (grain === "yearly") return key;
    const iso = key.length === 7 ? `${key}-01` : key.slice(0, 10);
    const d = new Date(`${iso}T00:00:00`);
    if (Number.isNaN(d.getTime())) return key;

    if (grain === "monthly") {
      return d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
    const day = d.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
    if (grain === "weekly") return weekOfLabel(iso);
    if (grain === "hourly") {
      const hour = Number(key.slice(11, 13));
      const h = Number.isNaN(hour)
        ? ""
        : `, ${hour === 0 ? "12 AM" : hour < 12 ? `${hour} AM` : hour === 12 ? "12 PM" : `${hour - 12} PM`}`;
      return `${day}${h}`;
    }
    return d.toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  };
}

/**
 * Which labels a time axis shows, and how, the same on every analytics tab.
 *
 * Labelling every period boundary and letting the chart drop whichever ones collided left ragged
 * gaps on long ranges (Jan, Feb, a gap, Apr, a gap, Jun ...). The boundaries are thinned instead to
 * a regular step that keeps about a dozen: every 1, 2, 3, 6 or 12 months, counted from January so
 * the same months are named in every year, or every nth day for the hourly view. The year is said
 * once, on January and on the first label; "Apr" is enough between them.
 */
export function timeAxisLabels(labels: string[], grain: Grain): { interval: (index: number) => boolean; formatter: (key: string, index: number) => string } {
  // A handful of years: every one is labelled, as itself.
  if (grain === "yearly") return { interval: () => true, formatter: (key) => key };
  const boundaryKey = grain === "hourly" ? (l: string) => l.slice(0, 10) : grain === "monthly" ? (l: string) => l : (l: string) => l.slice(0, 7);
  const boundaries = labels.map((_, i) => i).filter((i) => i === 0 || boundaryKey(labels[i]) !== boundaryKey(labels[i - 1]));
  const MAX_LABELS = 12;
  const rawStep = Math.max(1, Math.ceil(boundaries.length / MAX_LABELS));
  const monthStep = [1, 2, 3, 6, 12].find((n) => n >= rawStep) ?? 12 * Math.ceil(rawStep / 12);
  const monthIndex = (l: string) => Number(l.slice(0, 4)) * 12 + (Number(l.slice(5, 7)) - 1);
  const shown = new Set(
    grain === "hourly" ? boundaries.filter((_, n) => n % rawStep === 0) : boundaries.filter((i) => monthIndex(labels[i]) % monthStep === 0),
  );
  if (shown.size === 0 && boundaries.length > 0) shown.add(boundaries[0]);
  const first = shown.size > 0 ? Math.min(...shown) : 0;
  const base = axisLabelFor(grain);
  return {
    interval: (index) => shown.has(index),
    formatter:
      grain === "hourly"
        ? (key) => base(key)
        : (key, index) => {
            const full = base(key);
            return index === first || key.slice(5, 7) === "01" ? full : full.replace(/\s*\d{4}$/, "");
          },
  };
}
