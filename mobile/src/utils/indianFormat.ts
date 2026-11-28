/**
 * Indian Standard date, time, and currency formatters (`DD-MM-YYYY`, `Asia/Kolkata`).
 */

function toCleanYmd(input: string | null | undefined): string {
  if (!input) return "";
  const match = String(input).match(/(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : "";
}

/**
 * Formats ISO/YYYY-MM-DD as Indian numeric DD-MM-YYYY (e.g. `11-08-2026`).
 */
export function formatDateIN(input: string | null | undefined, fallback = "--"): string {
  const ymd = toCleanYmd(input);
  if (!ymd) return input ? String(input) : fallback;
  const [y, m, d] = ymd.split("-");
  return `${d}-${m}-${y}`;
}

/**
 * Formats YYYY-MM-DD as short Indian DD-MM (e.g. `11-08`).
 */
export function formatShortDateIN(input: string | null | undefined, fallback = "--"): string {
  const ymd = toCleanYmd(input);
  if (!ymd) return input ? String(input) : fallback;
  const [, m, d] = ymd.split("-");
  return `${d}-${m}`;
}

/**
 * Returns current date in Asia/Kolkata as `YYYY-MM-DD` (internal API key)
 * and `DD-MM-YYYY` (Indian display format).
 */
export function getTodayIstParts(): {
  ymd: string;
  displayIN: string;
  hour: number;
  minuteOfDay: number;
} {
  try {
    const now = new Date();
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
    const pick = (t: string) => parts.find((p) => p.type === t)?.value || "01";
    const y = pick("year");
    const m = pick("month");
    const d = pick("day");
    const hr = parseInt(pick("hour"), 10) % 24;
    const min = parseInt(pick("minute"), 10) % 60;
    return {
      ymd: `${y}-${m}-${d}`,
      displayIN: `${d}-${m}-${y}`,
      hour: hr,
      minuteOfDay: hr * 60 + min,
    };
  } catch {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return {
      ymd: `${y}-${m}-${d}`,
      displayIN: `${d}-${m}-${y}`,
      hour: now.getHours(),
      minuteOfDay: now.getHours() * 60 + now.getMinutes(),
    };
  }
}

export function shiftYmdStr(ymd: string, deltaDays: number): string {
  const dt = new Date(`${ymd}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

/**
 * Returns e.g. `Today · 27-11-2026`, `Yesterday · 26-11-2026`, or `22-11-2026`.
 */
export function formatFriendlyDateIN(ymd: string, todayYmd?: string): string {
  const today = todayYmd || getTodayIstParts().ymd;
  const ddmmyyyy = formatDateIN(ymd);
  if (ymd === today) return `Today · ${ddmmyyyy}`;
  if (ymd === shiftYmdStr(today, -1)) return `Yesterday · ${ddmmyyyy}`;
  return ddmmyyyy;
}

/**
 * Formats an Indian date range (`01-11-2026 – 28-11-2026`).
 */
export function formatDateRangeIN(startYmd?: string | null, endYmd?: string | null): string {
  if (!startYmd || !endYmd) return "--";
  return `${formatDateIN(startYmd)} – ${formatDateIN(endYmd)}`;
}

/**
 * Formats Indian Rupee count with `en-IN` lakh/crore grouping (e.g. `₹1,85,000`).
 */
export function formatInr(val: number | null | undefined, fallback = "--"): string {
  if (val == null || !Number.isFinite(Number(val))) return fallback;
  return `₹${Math.round(Number(val)).toLocaleString("en-IN")}`;
}
