const { getISTDateParts, parseClockMins } = require("../time/istClock");
const { loadSettings, getStationSettings } = require("../config/settingsStore");
const { listAllProfiles, resolveAccountsForProfile } = require("../auth/appProfileStore");
const { loadAccounts } = require("../waaree/accountsStore");
const { stationSyncState } = require("../storage/memoryCaches");
const {
  extractFlowAcPowerKw,
  extractRelativeMinutesAgo,
} = require("../sync/alignment");
const { parseIstUploadTimestamp } = require("../waaree/endpoints");
const {
  loadAlertState,
  saveAlertState,
  ensureStationState,
  ensureProfileState,
  upsertActiveIncident,
  resolveActiveIncident,
  appendAlertHistory,
} = require("./alertStateStore");
const { getActiveDevicesForProfile } = require("./pushRegistryStore");
const {
  dispatchAlertNotifications,
  sendIncidentDismissNotifications,
  checkPendingExpoReceipts,
} = require("./expoPushClient");
const { broadcastIncidentEvent } = require("../sync/sseBroker");

const round2 = (v) => (Number.isFinite(Number(v)) ? parseFloat(Number(v).toFixed(2)) : 0);

function formatKwh(kwh) {
  const n = Number(kwh) || 0;
  return n >= 100 ? n.toFixed(1) : n.toFixed(2);
}

function formatOutageDuration(ms, isHi = false) {
  const mins = Math.max(1, Math.round((Number(ms) || 0) / 60000));
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  if (isHi) {
    if (hrs >= 1) return rem > 0 ? `${hrs} घंटे ${rem} मि` : `${hrs} घंटे`;
    return `${mins} मिनट`;
  }
  if (hrs >= 1) return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
  return `${mins} min`;
}

/**
 * Resolve dongle upload freshness deterministically against `nowMs` and `istClock`.
 */
function resolveDongleFreshness(lastUpdateStr, deviceState, nowMs, istClock) {
  const raw = String(lastUpdateStr || "").trim();
  const relMins = extractRelativeMinutesAgo(raw);
  if (relMins !== null) {
    const syncMs = nowMs - relMins * 60000;
    const syncIst = getISTDateParts(new Date(syncMs));
    return {
      diffMinutes: relMins,
      isFromToday: syncIst.ymd === istClock.ymd,
      isOffline: deviceState === 0 || relMins >= 30 || syncIst.ymd !== istClock.ymd,
    };
  }

  const parsedIst = parseIstUploadTimestamp(raw);
  if (parsedIst) {
    const isFromToday = parsedIst.ymd === istClock.ymd;
    const diffMinutes = isFromToday
      ? Math.max(0, istClock.minutesSinceMidnight - parsedIst.minutes)
      : 1440;
    return {
      diffMinutes,
      isFromToday,
      isOffline: deviceState === 0 || !isFromToday || diffMinutes >= 30,
    };
  }

  const fallbackMs = Date.parse(raw);
  if (Number.isFinite(fallbackMs)) {
    const diffMinutes = Math.max(0, Math.floor((nowMs - fallbackMs) / 60000));
    const syncIst = getISTDateParts(new Date(fallbackMs));
    return {
      diffMinutes,
      isFromToday: syncIst.ymd === istClock.ymd,
      isOffline: deviceState === 0 || syncIst.ymd !== istClock.ymd || diffMinutes >= 30,
    };
  }

  if (/offline/i.test(raw) || !raw) {
    return { diffMinutes: 1440, isFromToday: false, isOffline: true };
  }

  return {
    diffMinutes: 0,
    isFromToday: true,
    isOffline: deviceState === 0,
  };
}

function buildProfilesToEvaluate() {
  const profiles = listAllProfiles();
  if (profiles.length > 0) {
    return profiles.map((profile) => {
      const accounts = resolveAccountsForProfile(profile);
      const plants = [];
      const seen = new Set();
      for (const acc of accounts) {
        for (const p of Array.isArray(acc.plants) ? acc.plants : []) {
          const sid = p?.stationID || p?.id;
          if (!sid || seen.has(sid)) continue;
          seen.add(sid);
          plants.push({
            stationId: sid,
            plantName: String(p.plantName || "Solar Plant").trim(),
            capacityKwp: parseFloat(p.capacity || "3.0") || 3.0,
          });
        }
      }
      return { profileId: profile.profileId, plants };
    });
  }

  const fallbackAccounts = loadAccounts();
  const plants = [];
  const seen = new Set();
  for (const acc of fallbackAccounts) {
    for (const p of Array.isArray(acc.plants) ? acc.plants : []) {
      const sid = p?.stationID || p?.id;
      if (!sid || seen.has(sid)) continue;
      seen.add(sid);
      plants.push({
        stationId: sid,
        plantName: String(p.plantName || "Solar Plant").trim(),
        capacityKwp: parseFloat(p.capacity || "3.0") || 3.0,
      });
    }
  }
  return plants.length > 0 ? [{ profileId: "default", plants }] : [];
}

function evaluateStationAnomalies({
  stationId,
  plantName,
  snap,
  state,
  settings,
  istClock,
  nowMs,
}) {
  const alerts = [];
  const resolvedIncidentIds = [];
  if (!snap) return { alerts, resolvedIncidentIds, summaryMeta: null };

  const st = ensureStationState(state, stationId);
  const istYmd = istClock.ymd;
  const nowMin = istClock.minutesSinceMidnight;

  // Midnight reset for daily streak flags
  if (nowMin < 240 && st.wifiOutageYmd && st.wifiOutageYmd !== istYmd && (st.wifiState === "ALERTED" || st.wifiAwaitingRestore)) {
    st.wifiState = "ONLINE";
    st.wifiSuspectSinceMs = 0;
    st.wifiHealthyStreak = 0;
    st.wifiAwaitingRestore = false;
  }

  const sunriseMin = parseClockMins(snap?.weather?.todayForecast?.sunrise, 384);
  const sunsetMin = parseClockMins(snap?.weather?.todayForecast?.sunset, 1040);
  const flow = snap?.waaree?.flow || null;
  const flowStatus = flow?.result?.status || {};
  const lastUpdateStr = flowStatus.lastUpdateDate || snap?.waaree?.summary?.lastUpdateDate || "";
  const deviceState = flowStatus.state ?? 1;
  const liveKw = extractFlowAcPowerKw(flow);
  const realElec = snap?.realElectrical || snap?.waaree?.realElectrical || null;
  const elecTimestamp = Number(realElec?.timestamp || 0);
  const isElecFresh = Boolean(
    realElec && (elecTimestamp === 0 || Math.abs(nowMs - elecTimestamp) <= 15 * 60 * 1000)
  );
  const rVolt = isElecFresh ? realElec?.grid?.r?.volt ?? null : null;
  const rFreq = isElecFresh ? realElec?.grid?.r?.freqHz ?? null : null;
  const invTemp = isElecFresh ? realElec?.temperatures?.invTemp ?? null : null;
  const boostTemp = isElecFresh ? realElec?.temperatures?.boostTemp ?? null : null;
  const isoResistance = isElecFresh ? realElec?.safety?.isoResistance ?? null : null;

  const alarmsData = snap?.alarms || snap?.waaree?.alarms || null;
  const activeGridDrop = alarmsData?.activeGridDropAlarm || null;
  const alarmsList = Array.isArray(alarmsData?.alarms) ? alarmsData.alarms : [];

  const expectedKw = Number(snap?.alignment?.calcKwNow ?? 0);
  const cloudCover = Number(snap?.weather?.current?.cloudCover ?? 0);
  const gtiNow = Number(snap?.weather?.current?.globalTiltedIrradiance ?? 0);
  const sum = snap?.waaree?.summary || {};
  const realTodayKwh = round2(
    Math.max(
      Number(sum.generationToday || 0),
      Number(sum.hardwareTodayKwh || 0),
      Number(sum.flowYieldTodayRaw || 0)
    )
  );
  const isHardwareLive = Boolean(snap?.waaree?.isHardwareLive);
  const upstreamAuthError = Boolean(snap?.upstreamAuthError);
  const upstreamNetworkError = Boolean(snap?.upstreamNetworkError || snap?.waaree?.inBackoff);

  const freshness = resolveDongleFreshness(lastUpdateStr, deviceState, nowMs, istClock);

  const summaryMeta = {
    stationId,
    plantName,
    sunriseMin,
    sunsetMin,
    liveKw,
    realTodayKwh,
    expectedFullDayKwh: Number(snap?.alignment?.calcFullDayKwh ?? snap?.weather?.todayForecast?.expectedYieldKwh ?? 0),
    isHardwareLive,
    isFromToday: freshness.isFromToday,
    diffMinutes: freshness.diffMinutes,
    deviceState,
    isRealConfirmed: Boolean(isHardwareLive && freshness.isFromToday && realTodayKwh > 0.05),
  };

  // 1. Upstream Auth Error guard (never confuse expired Waaree login with Wi-Fi outage)
  if (upstreamAuthError) {
    st.authFailStreak += 1;
    if (st.authFailStreak >= 2 && nowMs - st.lastAuthAlertAtMs > 24 * 60 * 60 * 1000) {
      st.lastAuthAlertAtMs = nowMs;
      alerts.push({
        type: "AUTH_RELOGIN_REQUIRED",
        severity: "warning",
        channelId: "solar-hardware",
        priority: "default",
        screen: "settings",
        stationId,
        plantName,
        incidentId: `auth_expired:${stationId}`,
        incidentAction: "OPEN",
        ymd: istYmd,
        copyEn: {
          title: `Waaree Login Expired (${plantName})`,
          body: "Open SolarTrack once and sign in so background solar & outage monitoring can resume.",
        },
        copyHi: {
          title: `Waaree लॉगिन समय पूरा (${plantName})`,
          body: "बैकग्राउंड सोलर और आउटेज अलर्ट चालू रखने के लिए एक बार SolarTrack में साइन इन करें।",
        },
      });
    }
    return { alerts, resolvedIncidentIds, summaryMeta };
  }
  if (st.authFailStreak > 0) {
    resolvedIncidentIds.push(`auth_expired:${stationId}`);
  } else {
    resolvedIncidentIds.push(`auth_expired:${stationId}`);
  }
  st.authFailStreak = 0;

  // 2. Determine daytime & grid cut truth BEFORE evaluating hardware faults (prevents night/offline/grid-cut false faults)
  const isNightWindow = nowMin < sunriseMin + 10 || nowMin > sunsetMin + 15;
  const isDaytimeGridWindow = nowMin >= sunriseMin + 15 && nowMin <= sunsetMin + 15;
  const rawGridDrop =
    isDaytimeGridWindow &&
    isElecFresh &&
    rVolt !== null &&
    ((rVolt > 0 && rVolt < 180) || (rVolt === 0 && deviceState !== 0 && expectedKw >= 0.3)) &&
    liveKw <= 0.02;
  const isGridCutNow = Boolean(activeGridDrop) || rawGridDrop;

  // Hardware Operating Faults (official Waaree alarms OR sustained fresh daytime State 3)
  if (settings.alertVoltageSpike !== false) {
    for (const a of alarmsList) {
      if (!a || a.isGridDrop || !a.isRecent) continue;
      const alarmKey = `${stationId}:${a.code ?? 0}:${a.time || ""}`;
      if (st.seenAlarmKeys.includes(alarmKey)) continue;
      st.seenAlarmKeys.push(alarmKey);
      if (st.seenAlarmKeys.length > 40) st.seenAlarmKeys = st.seenAlarmKeys.slice(-40);
      st.lastFaultAlertAtMs = nowMs;
      alerts.push({
        type: "INVERTER_FAULT",
        severity: "critical",
        channelId: "solar-hardware",
        priority: "high",
        screen: "diagnostics",
        stationId,
        plantName,
        incidentId: `inverter_fault:${stationId}`,
        incidentAction: "OPEN",
        ymd: istYmd,
        copyEn: {
          title: `Waaree Fault (${plantName})`,
          body: `${a.content || `Code ${a.code}`}${a.time ? ` · ${a.time}` : ""}`,
        },
        copyHi: {
          title: `इन्वर्टर फॉल्ट (${plantName})`,
          body: `${a.content || `कोड ${a.code}`}${a.time ? ` · ${a.time}` : ""}`,
        },
      });
    }

    const canTrustDeviceStateFault =
      !isNightWindow &&
      !upstreamNetworkError &&
      !isGridCutNow &&
      freshness.isFromToday &&
      freshness.diffMinutes !== null &&
      freshness.diffMinutes <= 20 &&
      liveKw <= 0.05;

    if (deviceState === 3 && canTrustDeviceStateFault) {
      st.faultStreak += 1;
      if (st.faultStreak >= 3 && nowMs - st.lastFaultAlertAtMs > 60 * 60 * 1000) {
        st.lastFaultAlertAtMs = nowMs;
        alerts.push({
          type: "INVERTER_FAULT",
          severity: "critical",
          channelId: "solar-hardware",
          priority: "high",
          screen: "diagnostics",
          stationId,
          plantName,
          incidentId: `inverter_fault:${stationId}`,
          incidentAction: "OPEN",
          ymd: istYmd,
          copyEn: {
            title: `Hardware Fault (${plantName})`,
            body: "Inverter reported hardware fault state while online.",
          },
          copyHi: {
            title: `इन्वर्टर में खराबी (${plantName})`,
            body: "ऑनलाइन रहते समय इन्वर्टर ने हार्डवेयर फॉल्ट दिखाया है।",
          },
        });
      }
    } else {
      st.faultStreak = 0;
      if (isHardwareLive && !alarmsList.some((a) => a && !a.isGridDrop && a.isRecent)) {
        resolvedIncidentIds.push(`inverter_fault:${stationId}`);
      }
    }
  } else {
    st.faultStreak = 0;
  }

  // 3. Grid Outage & Electrical / Thermal Abnormalities
  if (settings.alertVoltageSpike !== false) {
    if (activeGridDrop) {
      const gridKey = `${stationId}:grid:${activeGridDrop.code || 3009}:${activeGridDrop.time || ""}`;
      if (!st.seenAlarmKeys.includes(gridKey) && nowMs - st.lastGridAlertAtMs > 60 * 60 * 1000) {
        st.seenAlarmKeys.push(gridKey);
        if (st.seenAlarmKeys.length > 40) st.seenAlarmKeys = st.seenAlarmKeys.slice(-40);
        st.lastGridAlertAtMs = nowMs;
        st.gridActive = true;
        st.gridHealthyStreak = 0;
        alerts.push({
          type: "GRID_ABNORMALITY",
          severity: "critical",
          channelId: "solar-hardware",
          priority: "high",
          screen: "diagnostics",
          stationId,
          plantName,
          incidentId: `grid_cut:${stationId}`,
          incidentAction: "OPEN",
          ymd: istYmd,
          copyEn: {
            title: `Grid Outage (${plantName})`,
            body: `${activeGridDrop.content || `Grid power off (Code ${activeGridDrop.code || 3009})`}`,
          },
          copyHi: {
            title: `ग्रिड बंद (${plantName})`,
            body: `मेन बिजली बंद है (कोड ${activeGridDrop.code || 3009})।`,
          },
        });
      }
    } else if (rawGridDrop) {
      st.gridStreak += 1;
      st.gridHealthyStreak = 0;
      if (
        st.gridStreak >= 2 &&
        !st.gridActive &&
        nowMs - st.lastGridAlertAtMs > 60 * 60 * 1000
      ) {
        st.lastGridAlertAtMs = nowMs;
        st.gridActive = true;
        alerts.push({
          type: "GRID_ABNORMALITY",
          severity: "critical",
          channelId: "solar-hardware",
          priority: "high",
          screen: "diagnostics",
          stationId,
          plantName,
          incidentId: `grid_cut:${stationId}`,
          incidentAction: "OPEN",
          ymd: istYmd,
          copyEn: {
            title: `Grid Outage (${plantName})`,
            body: `Grid voltage dropped to ${Math.round(rVolt || 0)}V.`,
          },
          copyHi: {
            title: `मेन बिजली गुल (${plantName})`,
            body: `ग्रिड वोल्टेज कम है (${Math.round(rVolt || 0)}V)।`,
          },
        });
      }
    } else {
      st.gridStreak = 0;
      const gridVoltageHealthy = rVolt === null ? !isGridCutNow : rVolt >= 185 && rVolt <= 265;
      const loggerFreshForGrid = freshness.isFromToday && freshness.diffMinutes <= 20 && deviceState !== 0;
      if (gridVoltageHealthy) {
        st.gridHealthyStreak += 1;
        if (st.gridHealthyStreak >= 2) {
          resolvedIncidentIds.push(`grid_cut:${stationId}`);
        }
        if (st.gridHealthyStreak >= 2 && st.gridActive) {
          st.gridActive = false;
          if (
            isDaytimeGridWindow &&
            loggerFreshForGrid &&
            !upstreamNetworkError &&
            nowMs - (st.lastGridRestoredAtMs || 0) > 30 * 60 * 1000
          ) {
            st.lastGridRestoredAtMs = nowMs;
            const voltLabel = rVolt != null ? `${Math.round(rVolt)}V` : null;
            const genSuffixEn =
              liveKw > 0.05 ? ` · Generating ${liveKw.toFixed(2)} kW` : " · Inverter restarting";
            const genSuffixHi =
              liveKw > 0.05 ? ` · ${liveKw.toFixed(2)} kW बन रही है` : " · इन्वर्टर चालू हो रहा है";
            alerts.push({
              type: "GRID_RESTORED",
              severity: "info",
              channelId: "solar-alerts",
              priority: "default",
              screen: "diagnostics",
              stationId,
              plantName,
              dismissIncidentId: `grid_cut:${stationId}`,
              incidentAction: "RESOLVE",
              ymd: istYmd,
              copyEn: {
                title: `Grid Power Restored (${plantName})`,
                body: `Main supply is back${voltLabel ? ` (${voltLabel})` : ""}${genSuffixEn}.`,
              },
              copyHi: {
                title: `मेन बिजली वापस आ गई (${plantName})`,
                body: `ग्रिड सप्लाई चालू है${voltLabel ? ` (${voltLabel})` : ""}${genSuffixHi}।`,
              },
            });
          }
        }
      } else {
        st.gridHealthyStreak = 0;
      }
    }

    // Over-voltage or frequency instability
    const hasVoltageOrFreqSpike =
      isElecFresh &&
      ((rVolt !== null && rVolt > 268) ||
        (rFreq !== null && rFreq > 0 && (rFreq < 48.5 || rFreq > 51.5)));
    if (hasVoltageOrFreqSpike) {
      st.voltageStreak += 1;
      if (st.voltageStreak >= 2 && nowMs - st.lastVoltageAlertAtMs > 60 * 60 * 1000) {
        st.lastVoltageAlertAtMs = nowMs;
        alerts.push({
          type: "VOLTAGE_SPIKE",
          severity: "critical",
          channelId: "solar-hardware",
          priority: "high",
          screen: "diagnostics",
          stationId,
          plantName,
          incidentId: `voltage_spike:${stationId}`,
          incidentAction: "OPEN",
          ymd: istYmd,
          copyEn: {
            title: `Grid Voltage / Frequency Spike (${plantName})`,
            body: `Measured ${rVolt != null ? `${rVolt.toFixed(0)}V` : "--"} · ${rFreq != null ? `${rFreq.toFixed(2)}Hz` : "--"}. Check utility supply.`,
          },
          copyHi: {
            title: `वोल्टेज / फ्रीक्वेंसी गड़बड़ी (${plantName})`,
            body: `मेन लाइन ${rVolt != null ? `${rVolt.toFixed(0)}V` : "--"} · ${rFreq != null ? `${rFreq.toFixed(2)}Hz` : "--"}। लाइन चेक करें।`,
          },
        });
      }
    } else {
      st.voltageStreak = 0;
      if (isElecFresh) {
        resolvedIncidentIds.push(`voltage_spike:${stationId}`);
      }
    }

    // Thermal overheat or low DC insulation resistance
    const hasThermalOrIsoFault =
      isElecFresh &&
      ((invTemp !== null && invTemp >= 68) ||
        (boostTemp !== null && boostTemp >= 72) ||
        (isoResistance !== null &&
          isoResistance < 0.5 &&
          (liveKw > 0.05 || deviceState === 1 || deviceState === 3)));
    if (hasThermalOrIsoFault) {
      st.thermalStreak += 1;
      if (st.thermalStreak >= 2 && nowMs - st.lastThermalAlertAtMs > 120 * 60 * 1000) {
        st.lastThermalAlertAtMs = nowMs;
        const isIso = isoResistance !== null && isoResistance < 0.5;
        alerts.push({
          type: "THERMAL_ISO_FAULT",
          severity: "critical",
          channelId: "solar-hardware",
          priority: "high",
          screen: "diagnostics",
          stationId,
          plantName,
          incidentId: `thermal_iso:${stationId}`,
          incidentAction: "OPEN",
          ymd: istYmd,
          copyEn: {
            title: isIso
              ? `Low Insulation Resistance (${plantName})`
              : `Inverter Overheating (${plantName})`,
            body: isIso
              ? `DC wire insulation dropped to ${isoResistance.toFixed(2)} MΩ. Inspect solar wiring for moisture or damage.`
              : `Inverter temperature reached ${Math.round(invTemp ?? boostTemp ?? 0)}°C. Ensure airflow around inverter.`,
          },
          copyHi: {
            title: isIso
              ? `तार सुरक्षा चेतावनी (${plantName})`
              : `इन्वर्टर ज्यादा गर्म (${plantName})`,
            body: isIso
              ? `DC तार इंसुलेशन ${isoResistance.toFixed(2)} MΩ है। नमी या तार की जांच करें।`
              : `इन्वर्टर तापमान ${Math.round(invTemp ?? boostTemp ?? 0)}°C पहुंच गया है। हवा की जगह जांचें।`,
          },
        });
      }
    } else {
      st.thermalStreak = 0;
      if (isElecFresh) {
        resolvedIncidentIds.push(`thermal_iso:${stationId}`);
      }
    }
  }

  // Skip Wi-Fi / Morning / Underperformance checks if Waaree Cloud itself is unreachable/in backoff
  if (upstreamNetworkError) {
    return { alerts, resolvedIncidentIds, summaryMeta };
  }

  // 4. Daytime Wi-Fi / Datalogger Outage (strictly daylight, not grid cut, 2-tick hysteresis)
  const delayMin = Math.max(5, Math.min(240, Number(settings.offlineDelayMinutes) || 30));
  const isDaylightOutageWindow = nowMin >= sunriseMin + 35 && nowMin <= sunsetMin - 20;
  const isWifiStaleNow =
    isDaylightOutageWindow &&
    expectedKw >= 0.25 &&
    !isGridCutNow &&
    (freshness.diffMinutes >= delayMin || deviceState === 0 || !freshness.isFromToday);

  if (settings.alertOfflineDelay !== false) {
    const isLoggerFreshNow =
      freshness.isFromToday &&
      !freshness.isOffline &&
      freshness.diffMinutes < Math.min(15, delayMin) &&
      deviceState !== 0;

    const pushWifiRestoredAlert = () => {
      st.wifiAwaitingRestore = false;
      st.lastWifiRestoredAtMs = nowMs;
      const outageStartMs =
        st.wifiAlertedAtMs && st.wifiAlertedAtMs > 0 && st.wifiOutageYmd === istYmd
          ? st.wifiAlertedAtMs
          : 0;
      const outageDurEn = outageStartMs
        ? ` after ${formatOutageDuration(nowMs - outageStartMs, false)}`
        : "";
      const outageDurHi = outageStartMs
        ? `${formatOutageDuration(nowMs - outageStartMs, true)} बाद `
        : "";
      const liveEn = liveKw > 0.05 ? `Live ${liveKw.toFixed(2)} kW · ` : "";
      const liveHi = liveKw > 0.05 ? `अभी ${liveKw.toFixed(2)} kW चालू · ` : "";

      alerts.push({
        type: "WIFI_RESTORED",
        severity: "info",
        channelId: "solar-alerts",
        priority: "default",
        screen: "diagnostics",
        stationId,
        plantName,
        dismissIncidentId: `wifi_offline:${stationId}`,
        incidentAction: "RESOLVE",
        ymd: istYmd,
        copyEn: {
          title: `Wi-Fi Back Online (${plantName})`,
          body: `Logger reconnected${outageDurEn}. ${liveEn}${formatKwh(realTodayKwh)} kWh synced today.`,
        },
        copyHi: {
          title: `सोलर Wi-Fi वापस चालू (${plantName})`,
          body: `${outageDurHi}लॉगर जुड़ गया। ${liveHi}आज ${formatKwh(realTodayKwh)} kWh सिंक हुआ।`,
        },
      });
    };

    if (isWifiStaleNow) {
      st.wifiHealthyStreak = 0;
      if (st.wifiState === "ONLINE") {
        st.wifiState = "SUSPECT";
        st.wifiSuspectSinceMs = nowMs;
      } else if (st.wifiState === "SUSPECT" && nowMs - (st.wifiSuspectSinceMs || 0) >= 3 * 60 * 1000) {
        st.wifiState = "ALERTED";
        st.wifiAlertedAtMs = nowMs;
        st.wifiOutageYmd = istYmd;
        st.wifiAwaitingRestore = true;
        alerts.push({
          type: "WIFI_OUTAGE",
          severity: "warning",
          channelId: "solar-hardware",
          priority: "high",
          screen: "diagnostics",
          stationId,
          plantName,
          incidentId: `wifi_offline:${stationId}`,
          incidentAction: "OPEN",
          ymd: istYmd,
          copyEn: {
            title: `Wi-Fi / Logger Offline (${plantName})`,
            body: `No Waaree updates for ${freshness.diffMinutes >= 1440 ? "over 1 day" : `${freshness.diffMinutes} min`} during sunlight.`,
          },
          copyHi: {
            title: `सोलर वाई-फाई ऑफलाइन (${plantName})`,
            body: `तेज धूप में ${freshness.diffMinutes >= 1440 ? "1 दिन से ज्यादा" : `${freshness.diffMinutes} मिनट`} से डेटा नहीं आया।`,
          },
        });
      }
    } else if (isDaylightOutageWindow && isLoggerFreshNow) {
      st.wifiHealthyStreak += 1;
      if (st.wifiHealthyStreak >= 2) {
        resolvedIncidentIds.push(`wifi_offline:${stationId}`);
        if (
          st.wifiAwaitingRestore &&
          nowMs - (st.lastWifiRestoredAtMs || 0) > 30 * 60 * 1000
        ) {
          pushWifiRestoredAlert();
        }
        st.wifiState = "ONLINE";
        st.wifiSuspectSinceMs = 0;
      }
    } else if (!isDaylightOutageWindow) {
      if (isLoggerFreshNow) {
        resolvedIncidentIds.push(`wifi_offline:${stationId}`);
      }
      if (
        isLoggerFreshNow &&
        st.wifiAwaitingRestore &&
        nowMs - (st.lastWifiRestoredAtMs || 0) > 30 * 60 * 1000
      ) {
        pushWifiRestoredAlert();
        st.wifiState = "ONLINE";
        st.wifiSuspectSinceMs = 0;
        st.wifiHealthyStreak = 2;
      } else {
        st.wifiHealthyStreak = 0;
        if (st.wifiState === "SUSPECT") {
          st.wifiState = "ONLINE";
          st.wifiSuspectSinceMs = 0;
        }
      }
    }

    // 5. Pre-midnight EDay rescue warning if Wi-Fi stayed offline into the night
    const isPreMidnightWindow = nowMin >= 22 * 60 + 45 && nowMin <= 23 * 60 + 25;
    if (
      settings.alertPreMidnightWifi !== false &&
      isPreMidnightWindow &&
      st.preMidnightWarnYmd !== istYmd &&
      !summaryMeta.isRealConfirmed &&
      (!freshness.isFromToday || deviceState === 0 || st.wifiOutageYmd === istYmd)
    ) {
      st.preMidnightWarnYmd = istYmd;
      st.wifiAwaitingRestore = true;
      if (!st.wifiAlertedAtMs || st.wifiOutageYmd !== istYmd) {
        st.wifiOutageYmd = istYmd;
        st.wifiAlertedAtMs = nowMs;
      }
      alerts.push({
        type: "PRE_MIDNIGHT_WIFI_WARN",
        severity: "warning",
        channelId: "solar-hardware",
        priority: "high",
        screen: "diagnostics",
        stationId,
        plantName,
        incidentId: `wifi_offline:${stationId}`,
        incidentAction: "OPEN",
        ymd: istYmd,
        copyEn: {
          title: `Reconnect Solar Wi-Fi Before Midnight (${plantName})`,
          body: "Inverter Wi-Fi is still offline. Reconnect before 12:00 AM IST so today's EDay energy saves to Waaree Cloud.",
        },
        copyHi: {
          title: `रात 12 से पहले वाई-फाई जोड़ें (${plantName})`,
          body: "इन्वर्टर का Wi-Fi अभी बंद है। आज की बिजली क्लाउड में सेव करने के लिए 12:00 AM से पहले राउटर चालू करें।",
        },
      });
    }
  }

  // 6. Morning Wake-Up Failure (anomaly-only: dongle online + bright morning sun, yet 0 W)
  const isMorningCheckWindow = nowMin >= sunriseMin + 75 && nowMin <= sunriseMin + 135;
  if (
    settings.alertMorningYield !== false &&
    isMorningCheckWindow &&
    st.morningAlertSentYmd !== istYmd &&
    gtiNow >= 200 &&
    freshness.isFromToday &&
    freshness.diffMinutes <= 15 &&
    deviceState !== 0 &&
    !isGridCutNow &&
    liveKw <= 0.01 &&
    realTodayKwh <= 0.02
  ) {
    st.morningZeroStreak += 1;
    if (st.morningZeroStreak >= 2) {
      st.morningAlertSentYmd = istYmd;
      alerts.push({
        type: "DAWN_WAKE_FAILURE",
        severity: "warning",
        channelId: "solar-hardware",
        priority: "high",
        screen: "diagnostics",
        stationId,
        plantName,
        incidentId: `morning_zero:${stationId}`,
        incidentAction: "OPEN",
        ymd: istYmd,
        copyEn: {
          title: `Zero Morning Generation (${plantName})`,
          body: `Sunlight is bright (~${Math.round(gtiNow)} W/m²) but inverter output is 0.00 kW. Check AC/DC isolator & MCB.`,
        },
        copyHi: {
          title: `सुबह बिजली शुरू नहीं हुई (${plantName})`,
          body: `बाहर अच्छी धूप (~${Math.round(gtiNow)} W/m²) है, पर इन्वर्टर 0.00 kW दिखा रहा है। MCB / स्विच चेक करें।`,
        },
      });
    }
  } else {
    st.morningZeroStreak = 0;
    if (liveKw > 0.05 || realTodayKwh > 0.05 || isNightWindow) {
      resolvedIncidentIds.push(`morning_zero:${stationId}`);
    }
  }

  // 7. Severe Sustained Clear-Sky Underperformance (disabled by default; ignores clouds)
  const isMiddayWindow = nowMin >= sunriseMin + 60 && nowMin <= sunsetMin - 45;
  const minRatio = Math.max(0.4, Math.min(0.95, (Number(settings.underperformanceThresholdPct) || 82) / 100));
  if (
    settings.alertUnderperformance === true &&
    isMiddayWindow &&
    st.underperfSentYmd !== istYmd &&
    cloudCover < 25 &&
    expectedKw >= 0.8 &&
    freshness.isFromToday &&
    freshness.diffMinutes <= 12 &&
    deviceState !== 0 &&
    !isGridCutNow &&
    liveKw < expectedKw * minRatio
  ) {
    st.underperfStreak += 1;
    if (st.underperfStreak >= 6) {
      st.underperfSentYmd = istYmd;
      const pctNow = Math.round((liveKw / expectedKw) * 100);
      alerts.push({
        type: "SEVERE_UNDERPERFORMANCE",
        severity: "warning",
        channelId: "solar-alerts",
        priority: "default",
        screen: "cockpit",
        stationId,
        plantName,
        incidentId: `underperf:${stationId}`,
        incidentAction: "OPEN",
        ymd: istYmd,
        copyEn: {
          title: `Low Solar Output Alert (${plantName})`,
          body: `Generating ${liveKw.toFixed(2)} kW vs ~${expectedKw.toFixed(2)} kW clear-sky model (${pctNow}%) for 30+ min.`,
        },
        copyHi: {
          title: `कम सोलर बिजली अलर्ट (${plantName})`,
          body: `साफ आसमान में उम्मीद ~${expectedKw.toFixed(2)} kW के मुकाबले ${liveKw.toFixed(2)} kW (${pctNow}%) बन रही है।`,
        },
      });
    }
  } else {
    st.underperfStreak = 0;
    if (expectedKw < 0.2 || liveKw >= expectedKw * minRatio || isNightWindow) {
      resolvedIncidentIds.push(`underperf:${stationId}`);
    }
  }

  // 8. Per-Station Panel Wash Advisory (self-clears automatically on rain reset or manual wash)
  const soiling = snap?.intelligenceReport?.soiling || null;
  if (soiling) {
    const washThresh = Number(settings.washRecommendPct) || 7.0;
    const lossPct = Number(soiling.surfaceLossPct) || 0;
    const washNeeded = Boolean(
      (soiling.actionState === "WASH_RECOMMENDED" || lossPct >= washThresh) &&
        !soiling.incomingRainHold
    );
    if (washNeeded && isMiddayWindow && isHardwareLive && st.washAlertSentYmd !== istYmd) {
      st.washAlertSentYmd = istYmd;
      alerts.push({
        type: "PANEL_WASH_NEEDED",
        severity: "info",
        channelId: "solar-maintenance",
        priority: "default",
        screen: "cockpit",
        stationId,
        plantName,
        incidentId: `panel_wash:${stationId}`,
        incidentAction: "OPEN",
        ymd: istYmd,
        copyEn: {
          title: `Wash Panels (${plantName})`,
          body: `Dust is reducing output by ~${Math.round(lossPct)}%. Rinsing panels recovers lost generation.`,
        },
        copyHi: {
          title: `पैनल धोने का समय (${plantName})`,
          body: `धूल से ~${Math.round(lossPct)}% बिजली कम बन रही है। पानी से धोकर पूरी पावर वापस पाएं।`,
        },
      });
    } else if (!washNeeded && lossPct < washThresh * 0.65) {
      resolvedIncidentIds.push(`panel_wash:${stationId}`);
    }
  }

  return { alerts, resolvedIncidentIds, summaryMeta };
}

/**
 * Evaluate consolidated post-sunset real generation notification per AppProfile.
 */
function evaluateProfileSunsetSummary({
  profileId,
  stationMetas,
  state,
  settings,
  istClock,
}) {
  if (settings.alertSunsetSummary === false) return null;
  if (!Array.isArray(stationMetas) || stationMetas.length === 0) return null;

  const pState = ensureProfileState(state, profileId);
  const istYmd = istClock.ymd;
  const nowMin = istClock.minutesSinceMidnight;
  if (pState.sunsetSummarySentYmd === istYmd) return null;

  const maxSunsetMin = Math.max(...stationMetas.map((m) => m.sunsetMin || 1040));
  if (nowMin < maxSunsetMin + 20) return null;

  const allSettled = stationMetas.every(
    (m) => m.liveKw <= 0.02 || nowMin >= (m.sunsetMin || maxSunsetMin) + 35
  );
  if (!allSettled) return null;

  const confirmedMetas = stationMetas.filter((m) => m.isRealConfirmed);
  if (confirmedMetas.length === 0) {
    // Hold until real confirmed generation arrives (e.g. if Wi-Fi reconnects before midnight)
    return null;
  }

  const unconfirmedRecent = stationMetas.filter(
    (m) => !m.isRealConfirmed && m.diffMinutes <= 240
  );
  if (unconfirmedRecent.length > 0 && nowMin < maxSunsetMin + 45) {
    // Wait up to +45m past sunset in case a sibling plant's dongle uploads slightly late
    return null;
  }

  const totalRealKwh = round2(
    confirmedMetas.reduce((acc, m) => acc + (Number(m.realTodayKwh) || 0), 0)
  );
  if (totalRealKwh <= 0.05) return null;

  const totalExpectedKwh = confirmedMetas.reduce(
    (acc, m) => acc + (Number(m.expectedFullDayKwh) || 0),
    0
  );
  const tariff = Number(settings.tariffPerKwh) || 7.35;
  const savedInr = Math.round(totalRealKwh * tariff);
  const modelPct =
    totalExpectedKwh > 0.3 ? Math.min(130, Math.round((totalRealKwh / totalExpectedKwh) * 100)) : null;

  pState.sunsetSummarySentYmd = istYmd;
  pState.sunsetSummarySentKwh = totalRealKwh;

  const isMulti = stationMetas.length > 1;
  const breakdownText = isMulti
    ? ` (${confirmedMetas.map((m) => `${m.plantName} ${formatKwh(m.realTodayKwh)}`).join(" + ")})`
    : "";
  const pctSuffixEn = modelPct !== null ? ` · ${modelPct}% of target` : "";
  const pctSuffixHi = modelPct !== null ? ` · ${modelPct}% Target` : "";

  return {
    type: "POST_SUNSET_REAL_GENERATION",
    severity: "info",
    channelId: "solar-alerts",
    priority: "default",
    screen: "history",
    stationId: confirmedMetas.length === 1 ? confirmedMetas[0].stationId : "combined",
    ymd: istYmd,
    copyEn: {
      title: isMulti
        ? "Today's Fleet Generation Complete"
        : `Today's Solar Generation Complete`,
      body: `Generated ${formatKwh(totalRealKwh)} kWh today (₹${savedInr.toLocaleString("en-IN")} saved${pctSuffixEn})${breakdownText}.`,
    },
    copyHi: {
      title: isMulti ? "आज की कुल सोलर बिजली पूरी हुई" : "आज की सोलर बिजली पूरी हुई",
      body: `आज ${formatKwh(totalRealKwh)} kWh बिजली बनी (₹${savedInr.toLocaleString("en-IN")} बचत${pctSuffixHi})${breakdownText}।`,
    },
  };
}

/**
 * Pure deterministic alert evaluation across all profiles and stations.
 * Mutates `state` in place and returns `{ alertsByProfile, stateChanged }`.
 */
function evaluateAlertsFromState({
  profiles,
  snapshotsByStation,
  settings,
  state,
  istClock,
  nowMs,
}) {
  const beforeJson = JSON.stringify(state);
  const stationAlertsCache = new Map();
  const alertsByProfile = [];
  const resolvedByProfile = [];

  for (const prof of profiles) {
    const profileAlerts = [];
    const profileResolved = [];
    const stationMetas = [];

    for (const plant of prof.plants) {
      let evalRes = stationAlertsCache.get(plant.stationId);
      if (!evalRes) {
        const snap =
          snapshotsByStation instanceof Map
            ? snapshotsByStation.get(plant.stationId)
            : snapshotsByStation?.[plant.stationId];
        const plantSettings = getStationSettings(settings, plant.stationId, plant, prof.plants);
        const resolvedName =
          plantSettings.plantDisplayName ||
          (settings.plantDisplayName && prof.plants.length === 1
            ? settings.plantDisplayName
            : plant.plantName);
        evalRes = evaluateStationAnomalies({
          stationId: plant.stationId,
          plantName: resolvedName,
          snap,
          state,
          settings: plantSettings,
          istClock,
          nowMs,
        });
        stationAlertsCache.set(plant.stationId, evalRes);
      }
      if (evalRes.alerts.length > 0) {
        profileAlerts.push(...evalRes.alerts);
      }
      if (Array.isArray(evalRes.resolvedIncidentIds)) {
        for (const incId of evalRes.resolvedIncidentIds) {
          const resInc = resolveActiveIncident(state, incId, { nowMs });
          if (resInc) profileResolved.push(resInc);
        }
      }
      if (evalRes.summaryMeta) {
        stationMetas.push(evalRes.summaryMeta);
      }
    }

    const sunsetAlert = evaluateProfileSunsetSummary({
      profileId: prof.profileId,
      stationMetas,
      state,
      settings,
      istClock,
    });
    if (sunsetAlert) {
      profileAlerts.push(sunsetAlert);
    }

    for (const al of profileAlerts) {
      if (al.incidentId && al.incidentAction !== "RESOLVE") {
        upsertActiveIncident(state, {
          incidentId: al.incidentId,
          profileId: prof.profileId,
          stationId: al.stationId,
          plantName: al.plantName || "Solar Plant",
          type: al.type,
          severity: al.severity,
          screen: al.screen,
          titleEn: al.copyEn?.title || "",
          bodyEn: al.copyEn?.body || "",
          titleHi: al.copyHi?.title || "",
          bodyHi: al.copyHi?.body || "",
          nowMs,
        });
      } else if (al.dismissIncidentId) {
        const resInc = resolveActiveIncident(state, al.dismissIncidentId, {
          nowMs,
          reasonEn: al.copyEn?.body || "",
          reasonHi: al.copyHi?.body || "",
        });
        if (resInc) profileResolved.push(resInc);
      }
    }

    if (profileAlerts.length > 0) {
      alertsByProfile.push({
        profileId: prof.profileId,
        alerts: profileAlerts,
      });
    }
    if (profileResolved.length > 0) {
      resolvedByProfile.push({
        profileId: prof.profileId,
        resolvedIncidents: profileResolved,
      });
    }
  }

  const afterJson = JSON.stringify(state);
  return {
    alertsByProfile,
    resolvedByProfile,
    stateChanged: beforeJson !== afterJson,
  };
}

/**
 * Evaluate current fleet state, dispatch Expo push notifications to registered devices,
 * check delayed Expo push receipts, auto-dismiss resolved incidents, and persist state.
 */
async function evaluateAndDispatchFleetAlerts({
  snapshotsByStation = null,
  settingsOverride = null,
  istClockOverride = null,
  nowMs = Date.now(),
  fetchImpl = null,
} = {}) {
  const settings = settingsOverride || loadSettings();
  const istClock = istClockOverride || getISTDateParts(new Date(nowMs));
  const profiles = buildProfilesToEvaluate();
  const state = loadAlertState();
  const prevTickMs = Number(state.lastAutoTickMs) || 0;

  const resolvedSnapshots = snapshotsByStation || new Map();
  if (!snapshotsByStation) {
    for (const [sid, entry] of stationSyncState.entries()) {
      if (entry?.lastSnapshot) {
        resolvedSnapshots.set(sid, entry.lastSnapshot);
      }
    }
  }

  const { alertsByProfile, resolvedByProfile, stateChanged } = evaluateAlertsFromState({
    profiles,
    snapshotsByStation: resolvedSnapshots,
    settings,
    state,
    istClock,
    nowMs,
  });

  let totalDispatched = 0;
  let historyOrTicketsChanged = false;

  for (const group of alertsByProfile) {
    const devices = getActiveDevicesForProfile(group.profileId);
    for (const alert of group.alerts) {
      if (alert.incidentId && alert.incidentAction !== "RESOLVE") {
        try {
          broadcastIncidentEvent("incident_opened", {
            incidentId: alert.incidentId,
            profileId: group.profileId,
            stationId: alert.stationId,
            plantName: alert.plantName,
            type: alert.type,
            severity: alert.severity,
            screen: alert.screen,
            titleEn: alert.copyEn?.title,
            bodyEn: alert.copyEn?.body,
            titleHi: alert.copyHi?.title,
            bodyHi: alert.copyHi?.body,
            openedAtIso: new Date(nowMs).toISOString(),
          });
        } catch {}
      }
      const result = await dispatchAlertNotifications({
        alert,
        devices,
        alertStateRef: state,
        fetchImpl,
      });
      totalDispatched += result.sentCount;
      appendAlertHistory(state, {
        type: alert.type,
        severity: alert.severity,
        profileId: group.profileId,
        stationId: alert.stationId,
        plantName: alert.plantName || null,
        incidentId: alert.incidentId || alert.dismissIncidentId || null,
        title: alert.copyEn.title,
        body: alert.copyEn.body,
        titleHi: alert.copyHi?.title || null,
        bodyHi: alert.copyHi?.body || null,
        ymd: alert.ymd,
        createdAtMs: nowMs,
        createdAtIso: new Date(nowMs).toISOString(),
        deliveredDevices: result.sentCount,
        deliveryStatus:
          result.sentCount > 0 || result.telegramSent
            ? "sent"
            : devices.length === 0
            ? "no_devices"
            : "failed",
        receiptStatus:
          result.sentCount > 0
            ? "pending"
            : devices.length === 0
            ? "no_devices"
            : "failed",
        ticketIds: result.ticketIds || [],
        errorMessage: result.errors?.[0]?.message || null,
      });
      historyOrTicketsChanged = true;
    }
  }

  for (const rGroup of resolvedByProfile || []) {
    const devices = getActiveDevicesForProfile(rGroup.profileId);
    for (const inc of rGroup.resolvedIncidents) {
      try {
        broadcastIncidentEvent("incident_resolved", inc);
      } catch {}
    }
    await sendIncidentDismissNotifications({
      resolvedIncidents: rGroup.resolvedIncidents,
      devices,
      fetchImpl,
    }).catch(() => {});
  }

  state.lastAutoTickMs = nowMs;
  state.lastAutoTickIso = new Date(nowMs).toISOString();

  if (stateChanged || historyOrTicketsChanged || nowMs - prevTickMs >= 60 * 1000) {
    saveAlertState(state);
  }

  // Opportunistically check 15-min delayed Expo receipts to prune Dead/Uninstalled device tokens
  await checkPendingExpoReceipts(nowMs, { fetchImpl }).catch(() => {});

  return {
    evaluatedProfiles: profiles.length,
    alertsTriggered: alertsByProfile.reduce((s, g) => s + g.alerts.length, 0),
    totalDispatched,
  };
}

/**
 * Resolve one or more deterministic incident IDs from immediate user action (wash logged, account re-linked),
 * broadcast `incident_resolved` via SSE, and dispatch quiet mobile push dismiss frames.
 */
async function resolveAndDismissIncidents({ incidentIds = [], profileId = null } = {}) {
  const cleanIds = Array.isArray(incidentIds)
    ? incidentIds.map((x) => String(x || "").trim()).filter(Boolean)
    : [];
  if (cleanIds.length === 0) return [];

  const nowMs = Date.now();
  const state = loadAlertState();
  const resolvedList = [];
  for (const incId of cleanIds) {
    const resInc = resolveActiveIncident(state, incId, { nowMs });
    if (resInc) resolvedList.push(resInc);
  }
  if (resolvedList.length === 0) return [];

  saveAlertState(state);
  for (const inc of resolvedList) {
    try {
      broadcastIncidentEvent("incident_resolved", inc);
    } catch {}
  }
  const devices = getActiveDevicesForProfile(profileId || "default");
  if (devices.length > 0) {
    await sendIncidentDismissNotifications({
      resolvedIncidents: resolvedList,
      devices,
    }).catch(() => {});
  }
  return resolvedList;
}

module.exports = {
  resolveDongleFreshness,
  evaluateStationAnomalies,
  evaluateProfileSunsetSummary,
  evaluateAlertsFromState,
  evaluateAndDispatchFleetAlerts,
  resolveAndDismissIncidents,
};
