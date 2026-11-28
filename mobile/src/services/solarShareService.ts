import * as Clipboard from "expo-clipboard";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as WebBrowser from "expo-web-browser";
import * as StoreReview from "expo-store-review";
import { HistoryPayload, OverviewPayload, SavingsPayload } from "../api/solarClient";
import { formatDateIN } from "../utils/indianFormat";

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    await Clipboard.setStringAsync(text);
    return true;
  } catch {
    return false;
  }
}

export async function openInAppBrowser(url: string): Promise<void> {
  try {
    await WebBrowser.openBrowserAsync(url, {
      presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
      controlsColor: "#111827",
    });
  } catch {}
}

/**
 * Generates and opens the OS share sheet with a CSV solar report for History/Savings.
 */
export async function shareSolarSummaryCsv(params: {
  overview: OverviewPayload | null;
  history: HistoryPayload | null;
  savings: SavingsPayload | null;
}): Promise<boolean> {
  try {
    const canShare = await Sharing.isAvailableAsync();
    if (!canShare) return false;

    const { overview, history, savings } = params;
    const lines = [
      "SolarTrack Export Summary",
      `Plant,${overview?.meta?.plantName || "Solar Station"}`,
      `Capacity kWp,${overview?.meta?.capacityKwp ?? 0}`,
      `Today kWh,${overview?.energy?.todayKwh ?? 0}`,
      `Month kWh,${overview?.energy?.monthKwh ?? 0}`,
      `Lifetime kWh,${overview?.energy?.lifetimeKwh ?? 0}`,
      `Lifetime Savings INR,${savings?.savings?.lifetimeInr ?? overview?.energy?.lifetimeSavingsInr ?? 0}`,
      "",
      "Date (DD-MM-YYYY),Generation (kWh)",
      ...(history?.past7Days || []).map((d) => `${formatDateIN(d.ymd)},${d.kwh}`),
    ];

    const fileUri = `${FileSystem.cacheDirectory || ""}solartrack-report.csv`;
    await FileSystem.writeAsStringAsync(fileUri, lines.join("\n"));
    await Sharing.shareAsync(fileUri, {
      mimeType: "text/csv",
      dialogTitle: "Share Solar Generation Report",
    });
    return true;
  } catch {
    return false;
  }
}

export async function promptStoreReviewIfEligible(): Promise<void> {
  try {
    if (await StoreReview.hasAction()) {
      await StoreReview.requestReview();
    }
  } catch {}
}
