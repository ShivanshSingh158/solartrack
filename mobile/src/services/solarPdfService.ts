import * as Print from "expo-print";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { Alert, Platform } from "react-native";
import {
  HistoryCurvePoint,
  HistoryPayload,
  OverviewPayload,
  SavingsPayload,
} from "../api/solarClient";
import { AppLanguage } from "../i18n/solarCopy";
import {
  formatDateIN,
  formatDateTimeIST,
  formatInr,
  formatShortDateIN,
  getTodayIstParts,
} from "../utils/indianFormat";

export type SolarReportPeriod = "day" | "week" | "month";

export interface SolarPdfBuildParams {
  period: SolarReportPeriod;
  lang?: AppLanguage;
  overview: OverviewPayload | null;
  history: HistoryPayload | null;
  savings?: SavingsPayload | null;
}

export interface GeneratedPdfResult {
  uri: string;
  fileName: string;
  baseName: string;
}

const MONTH_NAMES_EN = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function escHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function r1(n: number | null | undefined): string {
  const num = Number(n);
  return Number.isFinite(num) ? num.toFixed(1) : "0.0";
}

function r2(n: number | null | undefined): string {
  const num = Number(n);
  return Number.isFinite(num) ? num.toFixed(2) : "0.00";
}

function fmtSignedInr(val: number | null | undefined, fallback = "--"): string {
  const num = Number(val);
  if (val == null || !Number.isFinite(num)) return fallback;
  if (num < 0) return `-${formatInr(Math.abs(num), fallback)}`;
  return formatInr(num, fallback);
}

function fmtMinute12h(minuteOfDay: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(minuteOfDay)));
  const h24 = Math.floor(clamped / 60);
  const m = clamped % 60;
  const ampm = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(m).padStart(2, "0")} ${ampm}`;
}

function fmtHourSlot12h(hour24: number): string {
  const h = ((hour24 % 24) + 24) % 24;
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return `${String(h12).padStart(2, "0")} ${ampm}`;
}

function formatMonthTitleIN(ym: string, isHi: boolean): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!m) return ym;
  const y = m[1];
  const moIdx = Math.max(0, Math.min(11, parseInt(m[2], 10) - 1));
  const label = MONTH_NAMES_EN[moIdx] || m[2];
  return isHi ? `${label} ${y} (${m[2]}/${y})` : `${label} ${y} (${m[2]}/${y})`;
}

function formatDateBadge(ymd: string): string {
  return formatDateIN(ymd, getTodayIstParts().displayIN).replace(/\//g, "-");
}

function resolveTariff(overview: OverviewPayload | null, savings?: SavingsPayload | null): number {
  const t = Number(savings?.tariffPerKwh ?? overview?.energy?.tariffPerKwh ?? 0);
  return Number.isFinite(t) && t > 0 ? t : 7.35;
}

function statusPillHtml(status: string | undefined, isHi: boolean): string {
  switch (status) {
    case "real":
      return `<span class="badge b-real">${isHi ? "असली डेटा (Real)" : "Real"}</span>`;
    case "mixed":
      return `<span class="badge b-buf">${isHi ? "असली + अनुमानित" : "Real + Est. Buffer"}</span>`;
    case "estimated":
    case "eeprom_bridge":
      return `<span class="badge b-buf">${isHi ? "अनुमानित बफर" : "Est. Buffer"}</span>`;
    case "grid_off":
      return `<span class="badge b-off">${isHi ? "ग्रिड बंद (Grid Off)" : "Grid Off"}</span>`;
    case "future":
      return `<span class="badge b-muted">${isHi ? "बाकी" : "Upcoming"}</span>`;
    default:
      return `<span class="badge b-muted">${isHi ? "डेटा" : "Recorded"}</span>`;
  }
}

function buildReportDocumentHtml(opts: {
  isHi: boolean;
  reportTitle: string;
  reportSubtitle: string;
  periodBadge: string;
  plantName: string;
  location: string;
  capacityKwp: number;
  generatedLabel: string;
  tariff: number;
  kpisHtml: string;
  chartTitle: string;
  chartLegendHtml: string;
  chartSvgHtml: string;
  secondarySectionHtml?: string;
  tableTitle: string;
  tableHtml: string;
}): string {
  const {
    isHi,
    reportTitle,
    reportSubtitle,
    periodBadge,
    plantName,
    location,
    capacityKwp,
    generatedLabel,
    tariff,
    kpisHtml,
    chartTitle,
    chartLegendHtml,
    chartSvgHtml,
    secondarySectionHtml = "",
    tableTitle,
    tableHtml,
  } = opts;

  return `<!DOCTYPE html>
<html lang="${isHi ? "hi" : "en"}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escHtml(reportTitle)} - ${escHtml(plantName)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 11mm 11mm 12mm 11mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      margin: 0;
      padding: 0;
      background: #FFFFFF;
      color: #0F172A;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Devanagari", Helvetica, Arial, sans-serif;
      font-size: 10.5px;
      line-height: 1.4;
    }
    .page-wrap {
      width: 100%;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 14px;
      padding: 13px 16px;
      border-radius: 12px;
      background: linear-gradient(135deg, #0F172A 0%, #1E293B 100%);
      color: #F8FAFC;
      margin-bottom: 12px;
    }
    .brand-row {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 4px;
    }
    .brand-pill {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      background: rgba(16, 185, 129, 0.2);
      border: 1px solid rgba(52, 211, 153, 0.45);
      color: #6EE7B7;
      font-size: 9px;
      font-weight: 700;
      letter-spacing: 0.6px;
      text-transform: uppercase;
    }
    .h-title {
      margin: 0;
      font-size: 18px;
      font-weight: 800;
      letter-spacing: -0.3px;
      color: #FFFFFF;
    }
    .h-sub {
      margin: 2px 0 0 0;
      font-size: 10px;
      color: #CBD5E1;
    }
    .h-right {
      text-align: right;
      flex-shrink: 0;
    }
    .period-pill {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 8px;
      background: #FFFFFF;
      color: #0F172A;
      font-size: 10.5px;
      font-weight: 800;
      margin-bottom: 5px;
    }
    .h-meta {
      font-size: 9px;
      color: #94A3B8;
      line-height: 1.45;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
      margin-bottom: 12px;
    }
    .kpi-card {
      border: 1px solid #E2E8F0;
      background: #F8FAFC;
      border-radius: 10px;
      padding: 9px 10px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .kpi-card.accent-emerald {
      border-color: #A7F3D0;
      background: #ECFDF5;
    }
    .kpi-card.accent-sky {
      border-color: #BAE6FD;
      background: #F0F9FF;
    }
    .kpi-card.accent-amber {
      border-color: #FDE68A;
      background: #FFFBEB;
    }
    .kpi-label {
      font-size: 8.8px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      color: #475569;
      margin-bottom: 3px;
    }
    .kpi-val {
      font-size: 16px;
      font-weight: 800;
      color: #0F172A;
      font-variant-numeric: tabular-nums;
      line-height: 1.15;
    }
    .kpi-sub {
      font-size: 8.8px;
      color: #475569;
      margin-top: 3px;
      line-height: 1.3;
    }
    .card {
      border: 1px solid #E2E8F0;
      background: #FFFFFF;
      border-radius: 10px;
      padding: 10px 12px;
      margin-bottom: 11px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .card-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      margin-bottom: 7px;
      padding-bottom: 6px;
      border-bottom: 1px solid #F1F5F9;
    }
    .card-title {
      font-size: 11px;
      font-weight: 800;
      color: #0F172A;
      letter-spacing: -0.1px;
    }
    .legend {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      font-size: 8.8px;
      color: #475569;
      font-weight: 600;
    }
    .leg-item {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .swatch {
      width: 10px;
      height: 4px;
      border-radius: 2px;
      display: inline-block;
    }
    .swatch-dash {
      width: 12px;
      height: 0;
      border-top: 2px dashed #0284C7;
      display: inline-block;
    }
    .swatch-orange-dash {
      width: 12px;
      height: 0;
      border-top: 2px dashed #F59E0B;
      display: inline-block;
    }
    .two-col {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 9px;
      margin-bottom: 11px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .info-box {
      border: 1px solid #E2E8F0;
      background: #F8FAFC;
      border-radius: 10px;
      padding: 9px 11px;
    }
    .info-title {
      font-size: 9.8px;
      font-weight: 800;
      color: #0F172A;
      margin-bottom: 6px;
      text-transform: uppercase;
      letter-spacing: 0.35px;
    }
    .kv-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .kv-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      font-size: 9.5px;
    }
    .kv-k {
      color: #475569;
    }
    .kv-v {
      color: #0F172A;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      text-align: right;
    }
    .attr-strip {
      display: grid;
      grid-template-columns: repeat(6, minmax(0, 1fr));
      gap: 6px;
    }
    .attr-pill {
      border: 1px solid #E2E8F0;
      background: #F8FAFC;
      border-radius: 8px;
      padding: 6px 7px;
      text-align: center;
    }
    .attr-k {
      font-size: 8.2px;
      color: #64748B;
      font-weight: 600;
      margin-bottom: 2px;
    }
    .attr-v {
      font-size: 11px;
      font-weight: 800;
      color: #0F172A;
      font-variant-numeric: tabular-nums;
    }
    .table-card {
      border: 1px solid #E2E8F0;
      border-radius: 10px;
      overflow: hidden;
      background: #FFFFFF;
      margin-bottom: 10px;
    }
    .table-head-bar {
      padding: 8px 12px;
      background: #F8FAFC;
      border-bottom: 1px solid #E2E8F0;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 9.4px;
      font-variant-numeric: tabular-nums;
    }
    thead {
      display: table-header-group;
    }
    tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    th {
      background: #F1F5F9;
      color: #334155;
      font-weight: 700;
      text-align: left;
      padding: 6px 8px;
      border-bottom: 1px solid #CBD5E1;
      font-size: 8.6px;
      text-transform: uppercase;
      letter-spacing: 0.3px;
    }
    td {
      padding: 5.5px 8px;
      border-bottom: 1px solid #F1F5F9;
      color: #0F172A;
      vertical-align: middle;
    }
    tbody tr:nth-child(even) {
      background: #FAFCFF;
    }
    tr.total-row td {
      background: #ECFDF5 !important;
      border-top: 1.5px solid #10B981;
      border-bottom: none;
      font-weight: 800;
      color: #064E3B;
      padding-top: 7px;
      padding-bottom: 7px;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .c-emerald { color: #059669; font-weight: 700; }
    .c-amber { color: #D97706; font-weight: 700; }
    .c-sky { color: #0284C7; font-weight: 700; }
    .c-red { color: #DC2626; font-weight: 700; }
    .c-muted { color: #64748B; }
    .badge {
      display: inline-block;
      padding: 1.5px 6px;
      border-radius: 999px;
      font-size: 8px;
      font-weight: 700;
      white-space: nowrap;
    }
    .b-real { background: #D1FAE5; color: #065F46; }
    .b-buf { background: #FEF3C7; color: #92400E; }
    .b-off { background: #FEE2E2; color: #991B1B; }
    .b-muted { background: #F1F5F9; color: #475569; }
    .footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 8.3px;
      color: #64748B;
      padding-top: 6px;
      border-top: 1px solid #E2E8F0;
    }
  </style>
</head>
<body>
  <div class="page-wrap">
    <div class="header">
      <div>
        <div class="brand-row">
          <span class="brand-pill">SolarTrack PDF</span>
          <span style="font-size:9.5px;color:#94A3B8;font-weight:600;">${escHtml(reportSubtitle)}</span>
        </div>
        <h1 class="h-title">${escHtml(reportTitle)}</h1>
        <p class="h-sub">${escHtml(plantName)} · ${escHtml(location)} · ${capacityKwp > 0 ? `${r2(capacityKwp)} kWp` : "--"}</p>
      </div>
      <div class="h-right">
        <div class="period-pill">${escHtml(periodBadge)}</div>
        <div class="h-meta">
          ${isHi ? "तारीख/समय" : "Generated"}: ${escHtml(generatedLabel)}<br/>
          ${isHi ? "बिजली रेट" : "Tariff"}: ₹${r2(tariff)} / kWh
        </div>
      </div>
    </div>

    ${kpisHtml}

    <div class="card">
      <div class="card-head">
        <div class="card-title">${escHtml(chartTitle)}</div>
        <div class="legend">${chartLegendHtml}</div>
      </div>
      ${chartSvgHtml}
    </div>

    ${secondarySectionHtml}

    <div class="table-card">
      <div class="table-head-bar">
        <div class="card-title">${escHtml(tableTitle)}</div>
        <div style="font-size:8.6px;color:#64748B;">${isHi ? "IST भारतीय समय" : "IST · DD/MM/YYYY"}</div>
      </div>
      ${tableHtml}
    </div>

    <div class="footer">
      <span>${escHtml(plantName)} · SolarTrack App</span>
      <span>${isHi ? "सिर्फ रीड-ओनली ऑडिट रिपोर्ट · रियल क्लाउड + आउटएज बफर रिकंस्ट्रक्शन" : "SolarTrack Verified Audit Report · Cloud Telemetry + Outage Buffer Reconstruction"}</span>
    </div>
  </div>
</body>
</html>`;
}

function buildDayCurveSvg(
  points: HistoryCurvePoint[],
  outageZones: NonNullable<HistoryPayload["daySummary"]>["outageZones"],
  hasPrevDay: boolean
): string {
  const W = 680;
  const H = 205;
  const padL = 38;
  const padR = 14;
  const padT = 16;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const minStart = 355;
  const minEnd = 1090;
  const span = minEnd - minStart;

  const toX = (minute: number) =>
    padL + ((Math.max(minStart, Math.min(minEnd, minute)) - minStart) / span) * plotW;

  let maxKw = 1.0;
  for (const pt of points) {
    maxKw = Math.max(
      maxKw,
      Number(pt.actualKw ?? 0),
      Number(pt.estimatedKw ?? 0),
      Number(pt.expectedKw ?? 0),
      hasPrevDay ? Number(pt.prevDayKw ?? 0) : 0
    );
  }
  const yCeiling = Math.max(1, Math.ceil((maxKw * 1.14) * 2) / 2);
  const toY = (kw: number) => padT + plotH - (Math.max(0, kw) / yCeiling) * plotH;
  const baseY = padT + plotH;

  const buildPolylineSegments = (
    getter: (pt: HistoryCurvePoint) => number | null
  ): string[] => {
    const segs: string[] = [];
    let current: string[] = [];
    for (const pt of points) {
      const val = getter(pt);
      if (val != null && Number.isFinite(val)) {
        current.push(`${toX(pt.minute).toFixed(1)},${toY(val).toFixed(1)}`);
      } else if (current.length > 0) {
        if (current.length === 1) current.push(current[0]);
        segs.push(current.join(" "));
        current = [];
      }
    }
    if (current.length > 0) {
      if (current.length === 1) current.push(current[0]);
      segs.push(current.join(" "));
    }
    return segs;
  };

  const buildAreaPaths = (getter: (pt: HistoryCurvePoint) => number | null): string[] => {
    const areas: string[] = [];
    let run: Array<{ x: number; y: number }> = [];
    const flush = () => {
      if (run.length >= 2) {
        const line = run.map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
        areas.push(
          `${line} L${run[run.length - 1].x.toFixed(1)},${baseY.toFixed(1)} L${run[0].x.toFixed(1)},${baseY.toFixed(1)} Z`
        );
      }
      run = [];
    };
    for (const pt of points) {
      const val = getter(pt);
      if (val != null && Number.isFinite(val)) {
        run.push({ x: toX(pt.minute), y: toY(val) });
      } else {
        flush();
      }
    }
    flush();
    return areas;
  };

  const realSegs = buildPolylineSegments((pt) =>
    pt.source === "real" || (!pt.source && pt.actualKw != null && pt.estimatedKw == null)
      ? pt.actualKw
      : null
  );
  const realAreas = buildAreaPaths((pt) =>
    pt.source === "real" || (!pt.source && pt.actualKw != null && pt.estimatedKw == null)
      ? pt.actualKw
      : null
  );
  const estSegs = buildPolylineSegments((pt) => {
    if (pt.source === "estimated" || pt.source === "eeprom_bridge") {
      return pt.estimatedKw ?? pt.actualKw ?? null;
    }
    return pt.estimatedKw ?? null;
  });
  const expSegs = buildPolylineSegments((pt) => pt.expectedKw ?? null);
  const prevSegs = hasPrevDay ? buildPolylineSegments((pt) => pt.prevDayKw ?? null) : [];

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((frac) => {
    const val = frac * yCeiling;
    const y = toY(val);
    return `
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#E2E8F0" stroke-width="1" />
      <text x="${padL - 5}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="8.5" fill="#64748B">${val.toFixed(1)}</text>
    `;
  });

  const xTicks = [360, 540, 720, 900, 1080].map((min) => {
    const x = toX(min);
    const label = fmtHourSlot12h(Math.floor(min / 60));
    return `
      <line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${baseY}" stroke="#F1F5F9" stroke-width="1" />
      <text x="${x.toFixed(1)}" y="${H - 7}" text-anchor="middle" font-size="8.5" fill="#64748B">${label}</text>
    `;
  });

  const zoneRects = (outageZones || [])
    .map((z) => {
      const x1 = toX(z.startMin);
      const x2 = toX(z.endMin);
      const zw = Math.max(4, x2 - x1);
      const label = zw >= 34 && Number(z.kwh) > 0.05 ? `+${r1(z.kwh)}` : "";
      return `
        <rect x="${x1.toFixed(1)}" y="${padT}" width="${zw.toFixed(1)}" height="${plotH}" fill="url(#bufHatch)" opacity="0.7" />
        ${
          label
            ? `<text x="${(x1 + zw / 2).toFixed(1)}" y="${padT + 11}" text-anchor="middle" font-size="8.2" font-weight="700" fill="#B45309">${label} kWh</text>`
            : ""
        }
      `;
    })
    .join("");

  return `
  <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="realAreaGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#10B981" stop-opacity="0.28" />
        <stop offset="100%" stop-color="#10B981" stop-opacity="0.02" />
      </linearGradient>
      <pattern id="bufHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="6" height="6" fill="#FEF3C7" fill-opacity="0.45" />
        <line x1="0" y1="0" x2="0" y2="6" stroke="#F59E0B" stroke-width="1.3" stroke-opacity="0.38" />
      </pattern>
    </defs>
    <text x="${padL - 5}" y="${padT - 5}" text-anchor="end" font-size="8" font-weight="700" fill="#64748B">kW</text>
    ${yTicks.join("")}
    ${xTicks.join("")}
    ${zoneRects}
    ${realAreas.map((d) => `<path d="${d}" fill="url(#realAreaGrad)" />`).join("")}
    ${prevSegs
      .map(
        (pts) =>
          `<polyline fill="none" stroke="#94A3B8" stroke-width="1.3" stroke-dasharray="2 3" points="${pts}" />`
      )
      .join("")}
    ${expSegs
      .map(
        (pts) =>
          `<polyline fill="none" stroke="#0284C7" stroke-width="1.8" stroke-dasharray="5 4" points="${pts}" />`
      )
      .join("")}
    ${estSegs
      .map(
        (pts) =>
          `<polyline fill="none" stroke="#F59E0B" stroke-width="2.2" stroke-dasharray="5 3" stroke-linecap="round" points="${pts}" />`
      )
      .join("")}
    ${realSegs
      .map(
        (pts) =>
          `<polyline fill="none" stroke="#10B981" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" points="${pts}" />`
      )
      .join("")}
  </svg>`;
}

interface BarEntry {
  xLabel: string;
  realKwh: number;
  bufferKwh: number;
  expectedKwh: number;
  isPeak?: boolean;
}

function buildStackedBarsSvg(bars: BarEntry[], avgLabel: string): string {
  const W = 680;
  const H = 198;
  const padL = 38;
  const padR = 14;
  const padT = 20;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseY = padT + plotH;

  if (bars.length === 0) {
    return `<div style="padding:26px;text-align:center;color:#64748B;font-size:10px;">No generation data recorded yet.</div>`;
  }

  let maxVal = 1;
  let sumTotals = 0;
  for (const b of bars) {
    const tot = b.realKwh + b.bufferKwh;
    sumTotals += tot;
    maxVal = Math.max(maxVal, tot, b.expectedKwh || 0);
  }
  const avgVal = sumTotals / Math.max(1, bars.length);
  const yCeiling = Math.max(2, Math.ceil((maxVal * 1.18) / 2) * 2);
  const toY = (v: number) => padT + plotH - (Math.max(0, v) / yCeiling) * plotH;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => {
    const v = f * yCeiling;
    const y = toY(v);
    return `
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#E2E8F0" stroke-width="1" />
      <text x="${padL - 5}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="8.5" fill="#64748B">${v.toFixed(0)}</text>
    `;
  });

  const slotW = plotW / bars.length;
  const barW = Math.max(8, Math.min(34, slotW * 0.58));
  const dense = bars.length > 10;

  const barEls = bars
    .map((b, idx) => {
      const cx = padL + idx * slotW + slotW / 2;
      const bx = cx - barW / 2;
      const total = b.realKwh + b.bufferKwh;
      const realTopY = toY(b.realKwh);
      const realH = Math.max(0, baseY - realTopY);
      const totalTopY = toY(total);
      const bufH = Math.max(0, realTopY - totalTopY);
      const expY = b.expectedKwh > 0 ? toY(b.expectedKwh) : null;

      const showXLabel = !dense || idx === 0 || idx === bars.length - 1 || (idx + 1) % 5 === 0 || b.isPeak;
      const showValLabel = !dense || b.isPeak;

      return `
        ${
          realH > 0.5
            ? `<rect x="${bx.toFixed(1)}" y="${realTopY.toFixed(1)}" width="${barW.toFixed(1)}" height="${realH.toFixed(1)}" rx="${bufH > 0.5 ? 0 : 3}" fill="#10B981" />`
            : ""
        }
        ${
          bufH > 0.5
            ? `<rect x="${bx.toFixed(1)}" y="${totalTopY.toFixed(1)}" width="${barW.toFixed(1)}" height="${bufH.toFixed(1)}" rx="2.5" fill="#F59E0B" />`
            : ""
        }
        ${
          expY != null
            ? `<line x1="${(bx - 1.5).toFixed(1)}" y1="${expY.toFixed(1)}" x2="${(bx + barW + 1.5).toFixed(1)}" y2="${expY.toFixed(1)}" stroke="#0284C7" stroke-width="1.6" />`
            : ""
        }
        ${
          showValLabel && total > 0.05
            ? `<text x="${cx.toFixed(1)}" y="${Math.max(10, totalTopY - 4).toFixed(1)}" text-anchor="middle" font-size="${dense ? "8" : "8.8"}" font-weight="700" fill="#0F172A">${r1(total)}</text>`
            : ""
        }
        ${
          showXLabel
            ? `<text x="${cx.toFixed(1)}" y="${H - 7}" text-anchor="middle" font-size="${dense ? "8" : "8.6"}" fill="#475569">${escHtml(b.xLabel)}</text>`
            : ""
        }
      `;
    })
    .join("");

  const avgY = toY(avgVal);

  return `
  <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;" xmlns="http://www.w3.org/2000/svg">
    <text x="${padL - 5}" y="${padT - 7}" text-anchor="end" font-size="8" font-weight="700" fill="#64748B">kWh</text>
    ${yTicks.join("")}
    <line x1="${padL}" y1="${avgY.toFixed(1)}" x2="${W - padR}" y2="${avgY.toFixed(1)}" stroke="#64748B" stroke-width="1.2" stroke-dasharray="4 3" />
    ${barEls}
    <rect x="${W - padR - 92}" y="2" width="90" height="14" rx="4" fill="#F1F5F9" />
    <text x="${W - padR - 47}" y="11.5" text-anchor="middle" font-size="8" font-weight="700" fill="#334155">${escHtml(avgLabel)}: ${r1(avgVal)} kWh</text>
  </svg>`;
}

function buildDailySolarReportHtml(params: SolarPdfBuildParams) {
  const isHi = params.lang === "hi";
  const ov = params.overview;
  const h = params.history;
  const tariff = resolveTariff(ov, params.savings);
  const selectedYmd = h?.selectedYmd || getTodayIstParts().ymd;
  const ds = h?.daySummary;

  const actualKwh = Number(ds?.actualKwh ?? h?.todayKwh ?? ov?.energy?.todayKwh ?? 0);
  const inferredOfflineEst =
    ds?.dataStatus === "estimated" ||
    (ds?.cloudKwh == null &&
      ds?.bufferKwh == null &&
      ov?.meta?.dataState === "ESTIMATED" &&
      selectedYmd === getTodayIstParts().ymd &&
      actualKwh > 0.05 &&
      (ds?.peakKw ?? 0) <= 0.02);
  const bufferKwh = inferredOfflineEst
    ? Math.max(Number(ds?.bufferKwh ?? 0), actualKwh)
    : Number(ds?.bufferKwh ?? 0);
  const cloudKwh = inferredOfflineEst
    ? 0
    : Number(ds?.cloudKwh ?? Math.max(0, actualKwh - bufferKwh));
  const expectedKwh = Number(ds?.expectedKwh ?? 0);
  const matchPct =
    ds?.matchPct != null
      ? Math.round(Number(ds.matchPct))
      : expectedKwh > 0
      ? Math.round((actualKwh / expectedKwh) * 100)
      : null;
  const estSavings = Math.round(actualKwh * tariff);
  const peakKw = Number(ds?.peakKw ?? ov?.liveDial?.peakTodayKw ?? 0);
  const peakTime = ds?.peakTime || ov?.liveDial?.peakTodayTime || "--";

  const plantName = ov?.meta?.plantName || "SolarTrack Plant";
  const location = ov?.meta?.location || "India";
  const capacityKwp = Number(ov?.meta?.capacityKwp || 0);
  const generatedLabel = formatDateTimeIST(ov?.meta?.syncedAtIso || new Date().toISOString());

  const kpisHtml = `
    <div class="kpi-grid">
      <div class="kpi-card accent-emerald">
        <div class="kpi-label">${isHi ? "कुल सोलर (आज)" : "Total Solar"}</div>
        <div class="kpi-val">${r1(actualKwh)} kWh</div>
        <div class="kpi-sub">${isHi ? "असली" : "Real"} ${r1(cloudKwh)} + ${isHi ? "अनुमानित" : "Est."} ${r1(bufferKwh)} kWh</div>
      </div>
      <div class="kpi-card accent-sky">
        <div class="kpi-label">${isHi ? "अनुमानित लक्ष्य" : "Expected Target"}</div>
        <div class="kpi-val">${r1(expectedKwh)} kWh</div>
        <div class="kpi-sub">${escHtml(ds?.sunriseLabel || ov?.meta?.sunriseLabel || "06:15 AM")} – ${escHtml(ds?.sunsetLabel || ov?.meta?.sunsetLabel || "05:30 PM")}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">${isHi ? "लक्ष्य मिलान" : "Match Score"}</div>
        <div class="kpi-val">${matchPct != null ? `${matchPct}%` : "--"}</div>
        <div class="kpi-sub">${statusPillHtml(ds?.dataStatus || (inferredOfflineEst || (bufferKwh > 0.05 && cloudKwh <= 0.05) ? "estimated" : bufferKwh > 0.05 ? "mixed" : "real"), isHi)}</div>
      </div>
      <div class="kpi-card accent-amber">
        <div class="kpi-label">${isHi ? "अनुमानित बचत · पीक" : "Est. Savings · Peak"}</div>
        <div class="kpi-val">${escHtml(fmtSignedInr(estSavings))}</div>
        <div class="kpi-sub">${isHi ? "पीक" : "Peak"} ${r2(peakKw)} kW · ${escHtml(peakTime)}</div>
      </div>
    </div>`;

  const points = Array.isArray(h?.hourlyCurve) ? h.hourlyCurve : [];
  const zones = Array.isArray(ds?.outageZones) ? ds.outageZones : [];
  const hasPrev = Boolean(ds?.hasPrevDayCurve);

  const legendHtml = `
    <span class="leg-item"><span class="swatch" style="background:#10B981;"></span>${isHi ? "असली" : "Real"}</span>
    <span class="leg-item"><span class="swatch-orange-dash"></span>${isHi ? "अनुमानित बफर" : "Est. Buffer"}</span>
    <span class="leg-item"><span class="swatch-dash"></span>${isHi ? "उम्मीद (Expected)" : "Expected"}</span>
    ${hasPrev ? `<span class="leg-item"><span class="swatch" style="background:#94A3B8;"></span>${isHi ? "पिछला दिन" : "Prev Day"}</span>` : ""}
  `;

  const zoneRows =
    zones.length > 0
      ? zones
          .map((z) => {
            const durMin = Math.max(5, Math.round(z.endMin - z.startMin));
            const kindTxt =
              z.kind === "eeprom_bridge"
                ? isHi
                  ? "हार्डवेयर ब्रिज"
                  : "Hardware Bridge"
                : isHi
                ? "अनुमानित बफर"
                : "Outage Buffer";
            return `
              <div class="kv-row">
                <span class="kv-k">${escHtml(fmtMinute12h(z.startMin))} – ${escHtml(fmtMinute12h(z.endMin))} (${durMin}m · ${kindTxt})</span>
                <span class="kv-v c-amber">+${r1(z.kwh)} kWh</span>
              </div>`;
          })
          .join("")
      : `<div class="kv-row"><span class="kv-k c-emerald">${isHi ? "कोई इंटरनेट/लॉगर कटौती नहीं — पूरा डेटा लाइव क्लाउड से मिला।" : "No outage gaps — 100% live cloud telemetry received."}</span><span class="kv-v">✓</span></div>`;

  const hyg = ov?.panelHygiene;
  const fc = ov?.forecast;
  const secondarySectionHtml = `
    <div class="two-col">
      <div class="info-box">
        <div class="info-title">${isHi ? "आउटएज बफर ज़ोन (Outage Buffer)" : "Outage Buffer Zones"}</div>
        <div class="kv-list">${zoneRows}</div>
      </div>
      <div class="info-box">
        <div class="info-title">${isHi ? "पैनल सफाई और कल का मौसम" : "Panel Cleanliness & Next-Day Outlook"}</div>
        <div class="kv-list">
          <div class="kv-row">
            <span class="kv-k">${isHi ? "सफाई स्कोर" : "Cleanliness Score"}</span>
            <span class="kv-v">${hyg ? `${Math.round(hyg.cleanlinessScorePct)}%` : "--"}</span>
          </div>
          <div class="kv-row">
            <span class="kv-k">${isHi ? "धूल नुकसान / आखिरी धुलाई" : "Dust Loss · Last Wash"}</span>
            <span class="kv-v">${hyg ? `${r1(hyg.powerLossPct)}% · ${escHtml(hyg.lastCleanLabel)}` : "--"}</span>
          </div>
          <div class="kv-row">
            <span class="kv-k">${isHi ? "कल का अनुमान" : "Tomorrow Forecast"}</span>
            <span class="kv-v">${fc ? `${r1(fc.tomorrowExpectedKwh)} kWh (${escHtml(fc.tomorrowCondition)})` : "--"}</span>
          </div>
        </div>
      </div>
    </div>`;

  // Bucket 5-min points into hourly slots 06..18
  const buckets = new Map<
    number,
    {
      realSumKw: number;
      realCount: number;
      estSumKw: number;
      estCount: number;
      expSumKw: number;
      expCount: number;
      realKwh: number;
      bufKwh: number;
      expKwh: number;
      gridOffCount: number;
      futureCount: number;
      totalSamples: number;
    }
  >();
  for (let hr = 6; hr <= 18; hr++) {
    buckets.set(hr, {
      realSumKw: 0,
      realCount: 0,
      estSumKw: 0,
      estCount: 0,
      expSumKw: 0,
      expCount: 0,
      realKwh: 0,
      bufKwh: 0,
      expKwh: 0,
      gridOffCount: 0,
      futureCount: 0,
      totalSamples: 0,
    });
  }
  for (const pt of points) {
    const hr = Math.max(6, Math.min(18, Math.floor(pt.minute / 60)));
    const b = buckets.get(hr)!;
    b.totalSamples += 1;
    const stepH = 5 / 60;
    const exp = Number(pt.expectedKw || 0);
    b.expSumKw += exp;
    b.expCount += 1;
    b.expKwh += exp * stepH;

    if (pt.source === "future") {
      b.futureCount += 1;
    } else if (pt.source === "grid_off") {
      b.gridOffCount += 1;
    } else if (pt.source === "estimated" || pt.source === "eeprom_bridge") {
      const val = Number(pt.estimatedKw ?? pt.actualKw ?? 0);
      b.estSumKw += val;
      b.estCount += 1;
      b.bufKwh += val * stepH;
    } else if (pt.actualKw != null) {
      const val = Number(pt.actualKw || 0);
      b.realSumKw += val;
      b.realCount += 1;
      b.realKwh += val * stepH;
    } else if (pt.estimatedKw != null) {
      const val = Number(pt.estimatedKw || 0);
      b.estSumKw += val;
      b.estCount += 1;
      b.bufKwh += val * stepH;
    }
  }

  const hourlyRowsHtml = Array.from(buckets.entries())
    .map(([hr, b]) => {
      const totalHrKwh = b.realKwh + b.bufKwh;
      const avgRealKw = b.realCount > 0 ? b.realSumKw / b.realCount : null;
      const avgEstKw = b.estCount > 0 ? b.estSumKw / b.estCount : null;
      const avgExpKw = b.expCount > 0 ? b.expSumKw / b.expCount : 0;
      const hrStatus =
        b.totalSamples > 0 && b.futureCount === b.totalSamples
          ? "future"
          : b.gridOffCount > 0 && b.realKwh <= 0.02 && b.bufKwh <= 0.02
          ? "grid_off"
          : b.realKwh > 0.02 && b.bufKwh > 0.02
          ? "mixed"
          : b.bufKwh > 0.02
          ? "estimated"
          : "real";
      return `
        <tr>
          <td><strong>${fmtHourSlot12h(hr)} – ${fmtHourSlot12h(hr + 1)}</strong></td>
          <td class="num c-emerald">${avgRealKw != null ? r2(avgRealKw) : "--"}</td>
          <td class="num c-amber">${avgEstKw != null ? r2(avgEstKw) : "--"}</td>
          <td class="num c-sky">${r2(avgExpKw)}</td>
          <td class="num"><strong>${r2(totalHrKwh)}</strong></td>
          <td class="num c-muted">${r2(b.expKwh)}</td>
          <td>${statusPillHtml(hrStatus, isHi)}</td>
        </tr>`;
    })
    .join("");

  const tableHtml = `
    <table>
      <thead>
        <tr>
          <th>${isHi ? "घंटा (IST)" : "Hour (IST)"}</th>
          <th class="num">${isHi ? "असली औसत (kW)" : "Avg Real (kW)"}</th>
          <th class="num">${isHi ? "बफर औसत (kW)" : "Avg Buffer (kW)"}</th>
          <th class="num">${isHi ? "उम्मीद (kW)" : "Expected (kW)"}</th>
          <th class="num">${isHi ? "कुल यूनिट (kWh)" : "Hour Total (kWh)"}</th>
          <th class="num">${isHi ? "लक्ष्य (kWh)" : "Target (kWh)"}</th>
          <th>${isHi ? "डेटा स्थिति" : "Status"}</th>
        </tr>
      </thead>
      <tbody>
        ${hourlyRowsHtml}
        <tr class="total-row">
          <td>${isHi ? "पूरे दिन का योग" : "Full Day Canonical Total"}</td>
          <td class="num" colspan="2">${isHi ? "असली" : "Real"} ${r1(cloudKwh)} + ${isHi ? "बफर" : "Buf"} ${r1(bufferKwh)} kWh</td>
          <td class="num">${isHi ? "पीक" : "Peak"} ${r2(peakKw)} kW</td>
          <td class="num">${r1(actualKwh)} kWh</td>
          <td class="num">${r1(expectedKwh)} kWh</td>
          <td>${matchPct != null ? `${matchPct}% ${isHi ? "मैच" : "Match"}` : "--"}</td>
        </tr>
      </tbody>
    </table>`;

  const dateBadge = formatDateBadge(selectedYmd);
  return {
    fileName: `SolarTrack-Day-${dateBadge}.pdf`,
    baseName: `SolarTrack-Day-${dateBadge}`,
    dialogTitle: isHi ? `दैनिक सोलर रिपोर्ट (${formatDateIN(selectedYmd)})` : `Daily Solar Report (${formatDateIN(selectedYmd)})`,
    html: buildReportDocumentHtml({
      isHi,
      reportTitle: isHi ? "दैनिक सोलर रिपोर्ट" : "Daily Solar Generation Report",
      reportSubtitle: isHi ? "Daily Performance Audit" : "Day-Level Telemetry & Outage Audit",
      periodBadge: formatDateIN(selectedYmd),
      plantName,
      location,
      capacityKwp,
      generatedLabel,
      tariff,
      kpisHtml,
      chartTitle: isHi ? "घंटेवार सोलर कर्व (असली + अनुमानित बफर + उम्मीद)" : "Intraday Solar Curve (Real vs Est. Outage Buffer vs Expected)",
      chartLegendHtml: legendHtml,
      chartSvgHtml: buildDayCurveSvg(points, zones, hasPrev),
      secondarySectionHtml,
      tableTitle: isHi ? "घंटे के हिसाब से सोलर डेटा (06 AM – 07 PM)" : "Hourly Generation Breakdown (06 AM – 07 PM)",
      tableHtml,
    }),
  };
}

function buildAttributionStripHtml(attr: HistoryPayload["attribution"], isHi: boolean): string {
  if (!attr) return "";
  return `
    <div class="card">
      <div class="card-head">
        <div class="card-title">${isHi ? "मौसम और लॉस विश्लेषण" : "Weather & Loss Attribution"}</div>
        <div style="font-size:8.8px;color:#64748B;">${attr.daysCount} ${isHi ? "दिनों का विश्लेषण" : "days audited"}</div>
      </div>
      <div class="attr-strip">
        <div class="attr-pill">
          <div class="attr-k">${isHi ? "साफ धूप वाले दिन" : "Optimal Days"}</div>
          <div class="attr-v c-emerald">${attr.optimalDays}</div>
        </div>
        <div class="attr-pill">
          <div class="attr-k">${isHi ? "बादल / बारिश" : "Cloud / Rain"}</div>
          <div class="attr-v c-sky">${attr.cloudRainDays}</div>
        </div>
        <div class="attr-pill">
          <div class="attr-k">${isHi ? "धुंध / कोहरा" : "Fog / Haze"}</div>
          <div class="attr-v">${attr.fogHazeDays}</div>
        </div>
        <div class="attr-pill">
          <div class="attr-k">${isHi ? "मौसम लॉस" : "Weather Loss"}</div>
          <div class="attr-v c-amber">-${r1(attr.weatherLossKwh)} kWh</div>
        </div>
        <div class="attr-pill">
          <div class="attr-k">${isHi ? "धूल / धुंध लॉस" : "Dust / Fog Loss"}</div>
          <div class="attr-v c-amber">-${r1(attr.dustFogLossKwh)} kWh</div>
        </div>
        <div class="attr-pill">
          <div class="attr-k">${isHi ? "कटौती लॉस" : "Outage Loss"}</div>
          <div class="attr-v c-red">-${r1(attr.outageLossKwh)} kWh</div>
        </div>
      </div>
    </div>`;
}

function buildWeeklySolarReportHtml(params: SolarPdfBuildParams) {
  const isHi = params.lang === "hi";
  const ov = params.overview;
  const h = params.history;
  const tariff = resolveTariff(ov, params.savings);
  const days = Array.isArray(h?.past7Days) ? h.past7Days : [];

  let realSum = 0;
  let bufSum = 0;
  let totalSum = 0;
  let expSum = 0;
  let bestDay = { label: "--", kwh: -1 };

  for (const d of days) {
    const tot = Number(d.kwh || 0);
    const real = Number(d.realKwh ?? tot);
    const buf = Number(d.bufferKwh ?? Math.max(0, tot - real));
    const exp = Number(d.expectedKwh ?? 0);
    realSum += real;
    bufSum += buf;
    totalSum += tot;
    expSum += exp;
    if (tot > bestDay.kwh) {
      bestDay = { label: formatDateIN(d.ymd), kwh: tot };
    }
  }

  const avgKwh = days.length > 0 ? totalSum / days.length : 0;
  const avgExp = days.length > 0 ? expSum / days.length : 0;
  const capturePct =
    h?.attribution?.capturePct != null
      ? Math.round(h.attribution.capturePct)
      : expSum > 0
      ? Math.round((totalSum / expSum) * 100)
      : null;
  const savingsInr = Math.round(totalSum * tariff);

  const firstYmd = days[0]?.ymd || getTodayIstParts().ymd;
  const lastYmd = days[days.length - 1]?.ymd || getTodayIstParts().ymd;
  const plantName = ov?.meta?.plantName || "SolarTrack Plant";
  const location = ov?.meta?.location || "India";
  const capacityKwp = Number(ov?.meta?.capacityKwp || 0);
  const generatedLabel = formatDateTimeIST(ov?.meta?.syncedAtIso || new Date().toISOString());

  const kpisHtml = `
    <div class="kpi-grid">
      <div class="kpi-card accent-emerald">
        <div class="kpi-label">${isHi ? "7 दिन की कुल बिजली" : "7-Day Total Solar"}</div>
        <div class="kpi-val">${r1(totalSum)} kWh</div>
        <div class="kpi-sub">${isHi ? "असली" : "Real"} ${r1(realSum)} + ${isHi ? "बफर" : "Buf"} ${r1(bufSum)} kWh</div>
      </div>
      <div class="kpi-card accent-sky">
        <div class="kpi-label">${isHi ? "रोज़ का औसत" : "Daily Average"}</div>
        <div class="kpi-val">${r1(avgKwh)} kWh</div>
        <div class="kpi-sub">${isHi ? "लक्ष्य औसत" : "Avg Target"}: ${r1(avgExp)} kWh/${isHi ? "दिन" : "day"}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">${isHi ? "7-दिन टारगेट मैच" : "Weekly Target Match"}</div>
        <div class="kpi-val">${capturePct != null ? `${capturePct}%` : "--"}</div>
        <div class="kpi-sub">${isHi ? "कुल उम्मीद" : "Total Target"}: ${r1(expSum)} kWh</div>
      </div>
      <div class="kpi-card accent-amber">
        <div class="kpi-label">${isHi ? "7 दिन की बचत" : "Est. Weekly Savings"}</div>
        <div class="kpi-val">${escHtml(fmtSignedInr(savingsInr))}</div>
        <div class="kpi-sub">${isHi ? "बेस्ट दिन" : "Best"}: ${bestDay.kwh >= 0 ? `${bestDay.label} (${r1(bestDay.kwh)})` : "--"}</div>
      </div>
    </div>`;

  const bars: BarEntry[] = days.map((d) => {
    const tot = Number(d.kwh || 0);
    const real = Number(d.realKwh ?? tot);
    const buf = Number(d.bufferKwh ?? Math.max(0, tot - real));
    return {
      xLabel: `${d.day} ${formatShortDateIN(d.ymd)}`,
      realKwh: real,
      bufferKwh: buf,
      expectedKwh: Number(d.expectedKwh ?? 0),
    };
  });

  const legendHtml = `
    <span class="leg-item"><span class="swatch" style="background:#10B981;"></span>${isHi ? "असली" : "Real Cloud"}</span>
    <span class="leg-item"><span class="swatch" style="background:#F59E0B;"></span>${isHi ? "अनुमानित बफर" : "Est. Buffer"}</span>
    <span class="leg-item"><span class="swatch" style="background:#0284C7;"></span>${isHi ? "उम्मीद (Target)" : "Expected"}</span>
  `;

  const rowsHtml = days
    .map((d) => {
      const tot = Number(d.kwh || 0);
      const real = Number(d.realKwh ?? tot);
      const buf = Number(d.bufferKwh ?? Math.max(0, tot - real));
      const exp = Number(d.expectedKwh ?? 0);
      const match = exp > 0 ? Math.round((tot / exp) * 100) : null;
      return `
        <tr>
          <td><strong>${escHtml(formatDateIN(d.ymd))}</strong></td>
          <td>${escHtml(d.day)}</td>
          <td class="num c-emerald">${r1(real)}</td>
          <td class="num c-amber">${buf > 0.05 ? r1(buf) : "0.0"}</td>
          <td class="num"><strong>${r1(tot)}</strong></td>
          <td class="num c-sky">${exp > 0 ? r1(exp) : "--"}</td>
          <td class="num">${match != null ? `${match}%` : "--"}</td>
          <td class="num">${escHtml(fmtSignedInr(tot * tariff))}</td>
          <td>${statusPillHtml(d.dataStatus, isHi)}</td>
        </tr>`;
    })
    .join("");

  const tableHtml = `
    <table>
      <thead>
        <tr>
          <th>${isHi ? "तारीख" : "Date"}</th>
          <th>${isHi ? "दिन" : "Day"}</th>
          <th class="num">${isHi ? "असली (kWh)" : "Real (kWh)"}</th>
          <th class="num">${isHi ? "बफर (kWh)" : "Buffer (kWh)"}</th>
          <th class="num">${isHi ? "कुल (kWh)" : "Total (kWh)"}</th>
          <th class="num">${isHi ? "उम्मीद (kWh)" : "Expected (kWh)"}</th>
          <th class="num">${isHi ? "मैच %" : "Match %"}</th>
          <th class="num">${isHi ? "बचत (₹)" : "Savings (₹)"}</th>
          <th>${isHi ? "डेटा" : "Status"}</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        <tr class="total-row">
          <td colspan="2">${isHi ? "7 दिन का कुल योग" : "7-Day Total"}</td>
          <td class="num">${r1(realSum)}</td>
          <td class="num">${r1(bufSum)}</td>
          <td class="num">${r1(totalSum)} kWh</td>
          <td class="num">${r1(expSum)}</td>
          <td class="num">${capturePct != null ? `${capturePct}%` : "--"}</td>
          <td class="num">${escHtml(fmtSignedInr(savingsInr))}</td>
          <td>${isHi ? "औसत" : "Avg"} ${r1(avgKwh)}/d</td>
        </tr>
      </tbody>
    </table>`;

  const filePeriod = `${formatShortDateIN(firstYmd).replace(/\//g, "-")}-to-${formatDateBadge(lastYmd)}`;
  return {
    fileName: `SolarTrack-Week-${filePeriod}.pdf`,
    baseName: `SolarTrack-Week-${filePeriod}`,
    dialogTitle: isHi ? `7-दिन की सोलर रिपोर्ट (${formatDateIN(firstYmd)} – ${formatDateIN(lastYmd)})` : `Weekly Solar Report (${formatDateIN(firstYmd)} – ${formatDateIN(lastYmd)})`,
    html: buildReportDocumentHtml({
      isHi,
      reportTitle: isHi ? "7-दिन की साप्ताहिक सोलर रिपोर्ट" : "7-Day Weekly Solar Report",
      reportSubtitle: isHi ? "Rolling 7-Day Performance Audit" : "Weekly Yield, Outage Buffer & Weather Loss Audit",
      periodBadge: `${formatDateIN(firstYmd)} – ${formatDateIN(lastYmd)}`,
      plantName,
      location,
      capacityKwp,
      generatedLabel,
      tariff,
      kpisHtml,
      chartTitle: isHi ? "पिछले 7 दिनों का उत्पादन (असली vs अनुमानित बफर)" : "7-Day Generation Bar Chart (Real Cloud vs Est. Buffer)",
      chartLegendHtml: legendHtml,
      chartSvgHtml: buildStackedBarsSvg(bars, isHi ? "7-दिन औसत" : "7-Day Avg"),
      secondarySectionHtml: buildAttributionStripHtml(h?.attribution, isHi),
      tableTitle: isHi ? "रोज़ाना 7-दिन हिसाब (Daily Audit)" : "7-Day Daily Audit Table",
      tableHtml,
    }),
  };
}

function buildMonthlySolarReportHtml(params: SolarPdfBuildParams) {
  const isHi = params.lang === "hi";
  const ov = params.overview;
  const h = params.history;
  const sav = params.savings;
  const tariff = resolveTariff(ov, sav);
  const targetYm = h?.selectedYm || getTodayIstParts().ymd.slice(0, 7);
  const days = Array.isArray(h?.monthDays) ? h.monthDays : [];

  let realSum = 0;
  let bufSum = 0;
  let totalWithBufSum = 0;
  let expSum = 0;
  let peakDay = { day: 0, ymd: "", kwh: -1 };

  for (const d of days) {
    const real = Number(d.realKwh ?? d.kwh ?? 0);
    const buf = Number(d.bufferKwh ?? 0);
    const tot = Number(d.totalWithBufferKwh ?? real + buf);
    const exp = Number(d.expectedKwh ?? 0);
    realSum += real;
    bufSum += buf;
    totalWithBufSum += tot;
    expSum += exp;
    if (tot > peakDay.kwh) {
      peakDay = { day: d.day, ymd: d.ymd, kwh: tot };
    }
  }

  const effectiveTotalKwh = totalWithBufSum > 0 ? totalWithBufSum : Number(h?.monthKwh ?? ov?.energy?.monthKwh ?? 0);
  const avgKwh = days.length > 0 ? effectiveTotalKwh / days.length : 0;
  const capturePct =
    h?.attribution?.capturePct != null
      ? Math.round(h.attribution.capturePct)
      : expSum > 0
      ? Math.round((effectiveTotalKwh / expSum) * 100)
      : null;

  const earnedInr = Math.round(effectiveTotalKwh * tariff);
  const weatherDustLossInr = sav?.monthlyPnl
    ? Math.round(Number(sav.monthlyPnl.weatherLossInr || 0) + Number(sav.monthlyPnl.dustLossInr || 0))
    : Math.round(((h?.attribution?.weatherLossKwh || 0) + (h?.attribution?.dustFogLossKwh || 0)) * tariff);
  const lifetimeKwh = Number(h?.lifetimeKwh ?? ov?.energy?.lifetimeKwh ?? 0);
  const co2Kg = Math.round(sav?.environmental?.co2AvoidedKg ?? ov?.energy?.co2PreventedKg ?? lifetimeKwh * 0.85);

  const plantName = ov?.meta?.plantName || "SolarTrack Plant";
  const location = ov?.meta?.location || "India";
  const capacityKwp = Number(ov?.meta?.capacityKwp || 0);
  const generatedLabel = formatDateTimeIST(ov?.meta?.syncedAtIso || new Date().toISOString());

  const kpisHtml = `
    <div class="kpi-grid">
      <div class="kpi-card accent-emerald">
        <div class="kpi-label">${isHi ? "महीने की कुल बिजली" : "Month Total Solar"}</div>
        <div class="kpi-val">${r1(effectiveTotalKwh)} kWh</div>
        <div class="kpi-sub">${isHi ? "असली" : "Cloud"} ${r1(realSum)} + ${isHi ? "बफर" : "Buf"} ${r1(bufSum)} kWh</div>
      </div>
      <div class="kpi-card accent-sky">
        <div class="kpi-label">${isHi ? "लक्ष्य कैप्चर स्कोर" : "Sky Capture Score"}</div>
        <div class="kpi-val">${capturePct != null ? `${capturePct}%` : "--"}</div>
        <div class="kpi-sub">${isHi ? "उम्मीद" : "Target"}: ${r1(expSum)} kWh · ${isHi ? "औसत" : "Avg"} ${r1(avgKwh)}/d</div>
      </div>
      <div class="kpi-card accent-amber">
        <div class="kpi-label">${isHi ? "महीने की कमाई / बचत" : "Est. Month Cash Earned"}</div>
        <div class="kpi-val">${escHtml(fmtSignedInr(earnedInr))}</div>
        <div class="kpi-sub">${isHi ? "मौसम/धूल लॉस" : "Weather/Dust Loss"}: -${escHtml(formatInr(weatherDustLossInr))}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">${isHi ? "लाइफटाइम और CO₂ बचाव" : "Lifetime & CO₂ Saved"}</div>
        <div class="kpi-val">${co2Kg.toLocaleString("en-IN")} kg</div>
        <div class="kpi-sub">${isHi ? "कुल लाइफटाइम" : "Lifetime"}: ${Math.round(lifetimeKwh).toLocaleString("en-IN")} kWh</div>
      </div>
    </div>`;

  const bars: BarEntry[] = days.map((d) => {
    const real = Number(d.realKwh ?? d.kwh ?? 0);
    const buf = Number(d.bufferKwh ?? 0);
    return {
      xLabel: String(d.day),
      realKwh: real,
      bufferKwh: buf,
      expectedKwh: Number(d.expectedKwh ?? 0),
      isPeak: d.day === peakDay.day && peakDay.kwh > 0.1,
    };
  });

  const legendHtml = `
    <span class="leg-item"><span class="swatch" style="background:#10B981;"></span>${isHi ? "असली" : "Real Cloud"}</span>
    <span class="leg-item"><span class="swatch" style="background:#F59E0B;"></span>${isHi ? "अनुमानित बफर" : "Est. Buffer"}</span>
    <span class="leg-item"><span class="swatch" style="background:#0284C7;"></span>${isHi ? "लक्ष्य" : "Target"}</span>
  `;

  const discomCard = `
    <div class="two-col">
      <div class="info-box">
        <div class="info-title">${isHi ? "मौसम और परफॉरमेंस सारांश" : "Weather & Efficiency Summary"}</div>
        <div class="kv-list">
          <div class="kv-row"><span class="kv-k">${isHi ? "साफ / बादल / कोहरा दिन" : "Optimal / Cloud / Fog Days"}</span><span class="kv-v">${h?.attribution ? `${h.attribution.optimalDays} / ${h.attribution.cloudRainDays} / ${h.attribution.fogHazeDays}` : "--"}</span></div>
          <div class="kv-row"><span class="kv-k">${isHi ? "मौसम + धूल + कटौती लॉस" : "Weather / Dust / Outage Loss"}</span><span class="kv-v c-amber">${h?.attribution ? `-${r1(h.attribution.weatherLossKwh)} / -${r1(h.attribution.dustFogLossKwh)} / -${r1(h.attribution.outageLossKwh)} kWh` : "--"}</span></div>
          <div class="kv-row"><span class="kv-k">${isHi ? "महीने का सबसे बेस्ट दिन" : "Peak Day This Month"}</span><span class="kv-v c-emerald">${peakDay.day > 0 ? `${formatDateIN(peakDay.ymd)} (${r1(peakDay.kwh)} kWh)` : "--"}</span></div>
        </div>
      </div>
      <div class="info-box">
        <div class="info-title">${isHi ? "डिस्कॉम बिल साइकल और पेबैक" : "DISCOM Billing & Payback Status"}</div>
        <div class="kv-list">
          <div class="kv-row"><span class="kv-k">${isHi ? "बिलिंग साइकल अवधि" : "Current DISCOM Cycle"}</span><span class="kv-v">${sav?.discomCycle ? `${formatDateIN(sav.discomCycle.cycleStartYmd)} – ${formatDateIN(sav.discomCycle.cycleEndYmd)}` : "--"}</span></div>
          <div class="kv-row"><span class="kv-k">${isHi ? "साइकल यूनिट और बचत" : "Cycle Units & Value"}</span><span class="kv-v c-emerald">${sav?.discomCycle ? `${r1(sav.discomCycle.cycleKwh)} kWh (${formatInr(sav.discomCycle.cycleSavingsInr)})` : "--"}</span></div>
          <div class="kv-row"><span class="kv-k">${isHi ? "लागत रिकवरी (Payback)" : "Net Cost Recovery"}</span><span class="kv-v">${sav?.payback ? `${r1(sav.payback.recoveredPct)}% (${formatInr(sav.payback.recoveredInr)})` : "--"}</span></div>
        </div>
      </div>
    </div>`;

  const rowsHtml = days
    .map((d) => {
      const real = Number(d.realKwh ?? d.kwh ?? 0);
      const buf = Number(d.bufferKwh ?? 0);
      const tot = Number(d.totalWithBufferKwh ?? real + buf);
      const exp = Number(d.expectedKwh ?? 0);
      const match = exp > 0 ? Math.round((tot / exp) * 100) : null;
      return `
        <tr>
          <td><strong>${escHtml(formatDateIN(d.ymd))}</strong></td>
          <td class="num c-emerald">${r1(real)}</td>
          <td class="num c-amber">${buf > 0.05 ? r1(buf) : "0.0"}</td>
          <td class="num"><strong>${r1(tot)}</strong></td>
          <td class="num c-sky">${exp > 0 ? r1(exp) : "--"}</td>
          <td class="num">${match != null ? `${match}%` : "--"}</td>
          <td class="num">${escHtml(fmtSignedInr(tot * tariff))}</td>
          <td>${statusPillHtml(d.dataStatus, isHi)}</td>
        </tr>`;
    })
    .join("");

  const tableHtml = `
    <table>
      <thead>
        <tr>
          <th>${isHi ? "तारीख (DD/MM/YYYY)" : "Date (DD/MM/YYYY)"}</th>
          <th class="num">${isHi ? "असली क्लाउड (kWh)" : "Real Cloud (kWh)"}</th>
          <th class="num">${isHi ? "आउटएज बफर (kWh)" : "Est. Buffer (kWh)"}</th>
          <th class="num">${isHi ? "कुल यूनिट (kWh)" : "Total (kWh)"}</th>
          <th class="num">${isHi ? "उम्मीद (kWh)" : "Expected (kWh)"}</th>
          <th class="num">${isHi ? "मैच %" : "Match %"}</th>
          <th class="num">${isHi ? "कमाई (₹)" : "Savings (₹)"}</th>
          <th>${isHi ? "डेटा स्थिति" : "Status"}</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        <tr class="total-row">
          <td>${isHi ? `महीने का कुल (${days.length} दिन)` : `Month Total (${days.length} days)`}</td>
          <td class="num">${r1(realSum)}</td>
          <td class="num">${r1(bufSum)}</td>
          <td class="num">${r1(effectiveTotalKwh)} kWh</td>
          <td class="num">${r1(expSum)}</td>
          <td class="num">${capturePct != null ? `${capturePct}%` : "--"}</td>
          <td class="num">${escHtml(fmtSignedInr(earnedInr))}</td>
          <td>${isHi ? "औसत" : "Avg"} ${r1(avgKwh)}/d</td>
        </tr>
      </tbody>
    </table>`;

  const [yPart, mPart] = targetYm.split("-");
  const fileMonthToken = mPart && yPart ? `${mPart}-${yPart}` : getTodayIstParts().displayIN.slice(3).replace(/\//g, "-");
  const periodRangeBadge =
    days.length > 0
      ? `${formatMonthTitleIN(targetYm, isHi)} · ${formatShortDateIN(days[0].ymd)} – ${formatDateIN(days[days.length - 1].ymd)}`
      : formatMonthTitleIN(targetYm, isHi);

  return {
    fileName: `SolarTrack-Month-${fileMonthToken}.pdf`,
    baseName: `SolarTrack-Month-${fileMonthToken}`,
    dialogTitle: isHi ? `मासिक सोलर स्टेटमेंट (${fileMonthToken})` : `Monthly Solar Statement (${fileMonthToken})`,
    html: buildReportDocumentHtml({
      isHi,
      reportTitle: isHi ? "मासिक सोलर स्टेटमेंट" : "Monthly Solar Statement",
      reportSubtitle: isHi ? "Executive & Financial Monthly Ledger" : "Full-Month Yield, Financial Value & Daily Audit",
      periodBadge: periodRangeBadge,
      plantName,
      location,
      capacityKwp,
      generatedLabel,
      tariff,
      kpisHtml,
      chartTitle: isHi ? "पूरे महीने का दैनिक सोलर बार चार्ट" : "Full-Month Daily Generation Bar Chart",
      chartLegendHtml: legendHtml,
      chartSvgHtml: buildStackedBarsSvg(bars, isHi ? "महीने का औसत" : "Month Avg"),
      secondarySectionHtml: discomCard,
      tableTitle: isHi ? "तारीख-वार मासिक खाता (Day 1 → अंत)" : "Complete Month Daily Ledger (Day 1 → Present)",
      tableHtml,
    }),
  };
}

/** Builds clean A4 HTML document, filename, and dialog title for a Daily, Weekly, or Monthly solar PDF report. */
export function buildSolarPdfReportSpec(params: SolarPdfBuildParams): {
  html: string;
  fileName: string;
  baseName: string;
  dialogTitle: string;
} {
  if (params.period === "week") return buildWeeklySolarReportHtml(params);
  if (params.period === "month") return buildMonthlySolarReportHtml(params);
  return buildDailySolarReportHtml(params);
}

/** Generates a real A4 portrait vector PDF file in app storage via expo-print. */
export async function generateSolarPdfFile(params: SolarPdfBuildParams): Promise<{
  pdf: GeneratedPdfResult;
  dialogTitle: string;
}> {
  const spec = buildSolarPdfReportSpec(params);
  const res = await Print.printToFileAsync({
    html: spec.html,
    width: 595,
    height: 842,
    base64: false,
  });

  const dir = FileSystem.documentDirectory || FileSystem.cacheDirectory;
  let finalUri = res.uri;
  if (dir) {
    const namedUri = `${dir}${spec.fileName}`;
    try {
      await FileSystem.deleteAsync(namedUri, { idempotent: true });
    } catch {}
    try {
      await FileSystem.copyAsync({ from: res.uri, to: namedUri });
      finalUri = namedUri;
    } catch {
      finalUri = res.uri;
    }
  }

  return {
    pdf: { uri: finalUri, fileName: spec.fileName, baseName: spec.baseName },
    dialogTitle: spec.dialogTitle,
  };
}

/** Saves the binary PDF into the user's chosen Android Downloads/folder using StorageAccessFramework. */
export async function savePdfToDownloadsAndroid(pdf: GeneratedPdfResult): Promise<{
  saved: boolean;
  cancelled: boolean;
  fileName: string;
}> {
  if (Platform.OS !== "android") {
    return { saved: false, cancelled: false, fileName: pdf.fileName };
  }
  const saf = FileSystem.StorageAccessFramework;
  if (!saf) {
    return { saved: false, cancelled: false, fileName: pdf.fileName };
  }
  try {
    const initialDir = saf.getUriForDirectoryInRoot("Download");
    const perm = await saf.requestDirectoryPermissionsAsync(initialDir);
    if (!perm?.granted || !perm.directoryUri) {
      return { saved: false, cancelled: true, fileName: pdf.fileName };
    }
    const base64 = await FileSystem.readAsStringAsync(pdf.uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    const createdUri = await saf.createFileAsync(
      perm.directoryUri,
      pdf.baseName,
      "application/pdf"
    );
    await saf.writeAsStringAsync(createdUri, base64, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return { saved: true, cancelled: false, fileName: pdf.fileName };
  } catch {
    return { saved: false, cancelled: false, fileName: pdf.fileName };
  }
}

/** Opens the native OS Share / Print / Save sheet with proper PDF MIME type and UTI. */
export async function sharePdfFile(
  pdf: GeneratedPdfResult,
  dialogTitle: string
): Promise<boolean> {
  try {
    const available = await Sharing.isAvailableAsync();
    if (!available) return false;
    await Sharing.shareAsync(pdf.uri, {
      mimeType: "application/pdf",
      UTI: "com.adobe.pdf",
      dialogTitle,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Generates an A4 PDF report for the chosen period and prompts Android users to either
 * Save to Downloads (SAF) or Share (WhatsApp / Drive / Files), or shares directly on iOS.
 */
export async function exportSolarPdfWithPrompt(
  params: SolarPdfBuildParams,
  hooks?: {
    onStart?: () => void;
    onFinish?: () => void;
    onSuccessHaptic?: () => void;
  }
): Promise<void> {
  const isHi = params.lang === "hi";
  hooks?.onStart?.();
  try {
    const { pdf, dialogTitle } = await generateSolarPdfFile(params);
    hooks?.onFinish?.();

    const doShare = async () => {
      const ok = await sharePdfFile(pdf, dialogTitle);
      if (!ok) {
        Alert.alert(
          isHi ? "शेयर नहीं खुला" : "Share Not Available",
          isHi ? "इस फोन पर PDF शेयर नहीं हो सकी।" : "Could not open PDF share on this phone."
        );
      }
    };

    if (Platform.OS === "android") {
      Alert.alert(
        dialogTitle,
        isHi
          ? `PDF "${pdf.fileName}" तैयार है। फोन के Downloads में सेव करें या WhatsApp / Drive पर शेयर करें?`
          : `PDF "${pdf.fileName}" is ready. Save directly to Downloads or share via apps?`,
        [
          { text: isHi ? "रद्द करें" : "Cancel", style: "cancel" },
          {
            text: isHi ? "शेयर / प्रिंट" : "Share / Print",
            onPress: () => {
              doShare().catch(() => {});
            },
          },
          {
            text: isHi ? "फोन में सेव करें" : "Save to Downloads",
            onPress: async () => {
              const res = await savePdfToDownloadsAndroid(pdf);
              if (res.saved) {
                hooks?.onSuccessHaptic?.();
                Alert.alert(
                  isHi ? "PDF सेव हो गई" : "PDF Saved",
                  isHi
                    ? `फाइल "${res.fileName}" आपके चुने हुए फोल्डर में सेव हो गई।`
                    : `Saved "${res.fileName}" to your chosen folder.`
                );
              } else if (!res.cancelled) {
                await doShare();
              }
            },
          },
        ]
      );
      return;
    }

    await doShare();
  } catch {
    hooks?.onFinish?.();
    Alert.alert(
      isHi ? "PDF तैयार नहीं हुई" : "PDF Generation Failed",
      isHi
        ? "कृपया इंटरनेट या डेटा लोड होने के बाद फिर से कोशिश करें।"
        : "Could not build the PDF report right now. Please try again."
    );
  }
}
