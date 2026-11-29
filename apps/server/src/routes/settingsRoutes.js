const solarTruth = require("@solar-track/core/physics");
const {
  DEFAULT_SETTINGS,
  clampNumber,
  loadSettings,
  saveSettings,
  getStationSettings,
  applyScopedSettingsUpdate,
  applyStationWashUpdate,
} = require("../config/settingsStore");
const {
  flowMemoryCache,
  lastKnownFallbackCache,
  intelligenceCache,
  inFlightAnnualBaselines,
  getWeatherCache,
  clearModelCaches,
  isBackoffActive,
  getBackoffRemainingSec,
  getBackoffReason,
} = require("../storage/memoryCaches");
const { getISTDateParts, getISTDate } = require("../time/istClock");
const { loadAccounts, getPrimaryStationAndToken } = require("../waaree/accountsStore");
const { fetchOpenMeteoWeather } = require("../weather/openMeteoClient");
const {
  ensureHistoricalAtmosphereBackfill,
  fetchOrGetAnnualMonthlyBaseline,
} = require("../weather/historicalBackfill");
const { broadcastSettingsUpdated } = require("../sync/sseBroker");
const { runSimultaneousSync } = require("../sync/syncCoordinator");
const { resolveAndDismissIncidents } = require("../notifications/alertEngine");
const { sendJson, readJsonBody } = require("./httpUtils");

/**
 * Handle `/api/dashboard/init`, `/api/proxy/status`, `/api/settings*`, and `/api/cache/refresh`.
 * @returns {Promise<boolean>}
 */
async function handleSettingsRoutes(req, res, reqUrl) {
  if (reqUrl.pathname === "/api/dashboard/init" && req.method === "GET") {
    const s = loadSettings();
    const weatherCache = getWeatherCache();
    sendJson(res, 200, {
      errno: 0,
      capabilities: {
        hasSmartMeter: false,
        hasWeatherSensor: false,
        hasBattery: false,
      },
      defaultTariff: Number(s.tariffPerKwh) || solarTruth.SOLAR_CONSTANTS.DEFAULT_TARIFF_INR,
      systemCapacity:
        Number(s.dcCapacityKwp ?? s.systemCapacity) ||
        solarTruth.SOLAR_CONSTANTS.DEFAULT_CAPACITY_KWP,
      dcCapacityKwp:
        Number(s.dcCapacityKwp ?? s.systemCapacity) ||
        solarTruth.SOLAR_CONSTANTS.DEFAULT_CAPACITY_KWP,
      acInverterCapacityKw:
        Number(s.acInverterCapacityKw ?? s.systemCapacity) ||
        solarTruth.SOLAR_CONSTANTS.DEFAULT_AC_CAPACITY_KW,
      currency: "INR",
      timezone: "Asia/Kolkata",
      proxyRulesActive: {
        rule1_tokenCached: true,
        rule2_flowCacheTTLSeconds: 30,
        rule3_mobileHeaders: true,
        rule4_sequentialStaggerMs: 400,
        rule5_autoBackoffMinutes: 10,
      },
      backoffActive: isBackoffActive(),
      backoffRemainingSec: getBackoffRemainingSec(),
      settings: s,
      weatherCacheMeta: {
        cachedAtIso: weatherCache.timestamp ? new Date(weatherCache.timestamp).toISOString() : null,
        dateYmd: weatherCache.dateYmd || null,
        ttlMin: Number(s.weatherCacheTtlMin) || 12,
      },
    });
    return true;
  }

  if (reqUrl.pathname === "/api/proxy/status" && req.method === "GET") {
    sendJson(res, 200, {
      errno: 0,
      rules: {
        rule1_tokenCaching:
          "Active (Stored in accounts.json/token.txt, never refreshed per request)",
        rule2_flowCache: "Active (30-second in-memory TTL)",
        rule3_mobileHeaders: "Active (Dalvik/Android 14 Pixel 8 Pro com.odm.waaree v1.0.3)",
        rule4_sequentialQueue: "Active (Minimum 400ms stagger, no Promise.all bursts)",
        rule5_autoBackoff:
          "Active (10-minute cooldown on 429/upstream errors with last-known cache)",
      },
      backoffActive: isBackoffActive(),
      backoffRemainingSec: getBackoffRemainingSec(),
      backoffReason: getBackoffReason(),
      activeFlowCachedStations: Array.from(flowMemoryCache.keys()),
      lastKnownCachedEndpointsCount: lastKnownFallbackCache.size,
      systemTimeIST: getISTDate().toISOString(),
    });
    return true;
  }

  if (reqUrl.pathname === "/api/settings" && req.method === "GET") {
    const current = loadSettings();
    const sid = reqUrl.searchParams.get("stationId") || reqUrl.searchParams.get("stationID") || null;
    if (sid && sid !== "combined") {
      const fleet = loadAccounts().flatMap((a) =>
        (a.plants || []).map((p) => ({
          stationId: p.stationID || p.id,
          plantName: p.plantName,
          capacityKwp: parseFloat(p.capacity) || 3.0,
          createdDate: p.createdDate || "",
        }))
      );
      const meta = fleet.find((p) => p.stationId === sid) || null;
      sendJson(res, 200, {
        errno: 0,
        settings: current,
        effectiveSettings: getStationSettings(current, sid, meta, fleet),
      });
      return true;
    }
    sendJson(res, 200, { errno: 0, settings: current });
    return true;
  }

  if (reqUrl.pathname === "/api/settings" && req.method === "POST") {
    try {
      const payload = await readJsonBody(req);
      const current = loadSettings();
      const fleetPlants = loadAccounts().flatMap((a) =>
        (a.plants || []).map((p) => ({
          stationId: p.stationID || p.id,
          plantName: p.plantName,
          capacityKwp: parseFloat(p.capacity) || 3.0,
          createdDate: p.createdDate || "",
        }))
      );
      const primary = getPrimaryStationAndToken(null);
      const targetSid =
        payload?.stationId ||
        reqUrl.searchParams.get("stationId") ||
        reqUrl.searchParams.get("stationID") ||
        null;
      const compareSid =
        targetSid && targetSid !== "combined" ? targetSid : primary?.stationId || null;
      const beforeEff = getStationSettings(
        current,
        compareSid,
        fleetPlants.find((p) => p.stationId === compareSid) || null,
        fleetPlants
      );
      const updated = applyScopedSettingsUpdate(current, payload || {}, {
        stationId: targetSid,
        primaryStationId: primary?.stationId || null,
        fleetPlants,
      });
      const afterEff = getStationSettings(
        updated,
        compareSid,
        fleetPlants.find((p) => p.stationId === compareSid) || null,
        fleetPlants
      );
      const geometryOrLocationChanged =
        (Boolean(payload?.plantLocation) &&
          (Math.abs(afterEff.plantLocation.lat - beforeEff.plantLocation.lat) > 0.0001 ||
            Math.abs(afterEff.plantLocation.lon - beforeEff.plantLocation.lon) > 0.0001)) ||
        Math.abs(afterEff.arrayTiltDeg - beforeEff.arrayTiltDeg) > 0.05 ||
        Math.abs(afterEff.arrayAzimuthDeg - beforeEff.arrayAzimuthDeg) > 0.5;
      const modelChanged =
        geometryOrLocationChanged ||
        Math.abs(afterEff.dcCapacityKwp - beforeEff.dcCapacityKwp) > 0.01 ||
        Math.abs(afterEff.acInverterCapacityKw - beforeEff.acInverterCapacityKw) > 0.01 ||
        afterEff.mountingType !== beforeEff.mountingType ||
        Math.abs(afterEff.roofAlbedo - beforeEff.roofAlbedo) > 0.005 ||
        Math.abs(afterEff.dcCleanFactor - beforeEff.dcCleanFactor) > 0.0005 ||
        afterEff.useCalibratedTwin !== beforeEff.useCalibratedTwin ||
        afterEff.kSiteOverride !== beforeEff.kSiteOverride ||
        afterEff.inverterTareKw !== beforeEff.inverterTareKw ||
        afterEff.inverterLinearLoss !== beforeEff.inverterLinearLoss ||
        afterEff.inverterQuadLoss !== beforeEff.inverterQuadLoss ||
        Math.abs(afterEff.thermalCoeffPerC - beforeEff.thermalCoeffPerC) > 0.00001 ||
        Math.abs(afterEff.basePrAtStc - beforeEff.basePrAtStc) > 0.0005 ||
        Math.abs(afterEff.inverterEfficiency - beforeEff.inverterEfficiency) > 0.0005 ||
        afterEff.panelTechPreset !== beforeEff.panelTechPreset ||
        afterEff.commissioningDateOverride !== beforeEff.commissioningDateOverride ||
        Math.abs(updated.washRecommendPct - current.washRecommendPct) > 0.05 ||
        Math.abs(updated.rainResetDailyMm - current.rainResetDailyMm) > 0.05 ||
        updated.weatherCacheTtlMin !== current.weatherCacheTtlMin;

      if (geometryOrLocationChanged) {
        clearModelCaches({ clearWeather: true });
      } else if (modelChanged) {
        inFlightAnnualBaselines.clear();
      }

      saveSettings(updated);
      intelligenceCache.clear();
      broadcastSettingsUpdated(updated, {
        geometryOrLocationChanged,
        stationId: targetSid || "combined",
      });
      const syncTargets =
        targetSid && targetSid !== "combined"
          ? [targetSid]
          : fleetPlants.length > 0
          ? fleetPlants.map((p) => p.stationId).filter(Boolean)
          : [null];
      for (const sid of syncTargets) {
        setImmediate(() => {
          runSimultaneousSync(sid, {
            force: geometryOrLocationChanged,
            trigger: "settings_updated",
          }).catch(() => {});
        });
      }
      sendJson(res, 200, {
        errno: 0,
        settings: updated,
        effectiveSettings: compareSid ? afterEff : updated,
      });
    } catch (e) {
      sendJson(res, 500, { errno: -1, error: e.message });
    }
    return true;
  }

  if (reqUrl.pathname === "/api/settings/reset" && req.method === "POST") {
    try {
      const payload = await readJsonBody(req);
      const current = loadSettings();
      const preserveLocation = payload.preserveLocation !== false && !payload.fullReset;
      const preserveCleaning = payload.preserveCleaning !== false && !payload.fullReset;
      const fleetPlants = loadAccounts().flatMap((a) =>
        (a.plants || []).map((p) => ({
          stationId: p.stationID || p.id,
          plantName: p.plantName,
          capacityKwp: parseFloat(p.capacity) || 3.0,
          createdDate: p.createdDate || "",
        }))
      );
      const primary = getPrimaryStationAndToken(null);
      const resetBase = applyScopedSettingsUpdate(
        DEFAULT_SETTINGS,
        {
          plantLocation: preserveLocation ? current.plantLocation : DEFAULT_SETTINGS.plantLocation,
          cleaningEvents: preserveCleaning ? current.cleaningEvents : [],
          lastCleanedDate: preserveCleaning ? current.lastCleanedDate : null,
        },
        {
          stationId: primary?.stationId || null,
          primaryStationId: primary?.stationId || null,
          fleetPlants,
        }
      );
      clearModelCaches({ clearWeather: true });
      saveSettings(resetBase);
      broadcastSettingsUpdated(resetBase, { geometryOrLocationChanged: true });
      setImmediate(() => {
        runSimultaneousSync(null, { force: true, trigger: "settings_reset" }).catch(() => {});
      });
      sendJson(res, 200, { errno: 0, settings: resetBase });
    } catch (e) {
      sendJson(res, 500, { errno: -1, error: e.message });
    }
    return true;
  }

  if (reqUrl.pathname === "/api/cache/refresh" && req.method === "POST") {
    try {
      const settings = loadSettings();
      const lat = parseFloat(settings.plantLocation?.lat ?? solarTruth.SOLAR_CONSTANTS.DEFAULT_LAT);
      const lon = parseFloat(settings.plantLocation?.lon ?? solarTruth.SOLAR_CONSTANTS.DEFAULT_LON);
      const tilt = clampNumber(settings.arrayTiltDeg, 0, 60, 26.5);
      const azimuth = clampNumber(settings.arrayAzimuthDeg, -180, 180, 0);
      const physicsOverrides = {
        thermalCoeffPerC: settings.thermalCoeffPerC,
        basePrAtStc: settings.basePrAtStc,
        inverterEfficiency: settings.inverterEfficiency,
      };
      clearModelCaches({ clearWeather: true });
      const [weather, baseline] = await Promise.all([
        fetchOpenMeteoWeather(lat, lon, {
          force: true,
          tilt,
          azimuth,
          dayTtlMin: settings.weatherCacheTtlMin,
        }),
        fetchOrGetAnnualMonthlyBaseline(lat, lon, true, tilt, azimuth, physicsOverrides),
      ]);
      await ensureHistoricalAtmosphereBackfill(
        lat,
        lon,
        getPrimaryStationAndToken(null).commissioningYmd || "2026-10-28",
        true,
        tilt,
        azimuth
      ).catch(() => {});
      const primary = getPrimaryStationAndToken();
      if (primary.stationId) {
        runSimultaneousSync(primary.stationId, { force: true, trigger: "cache_refresh" }).catch(
          () => {}
        );
      }
      sendJson(res, 200, {
        errno: 0,
        weatherAvailable: Boolean(weather),
        baselineMonths: baseline?.months?.length || 0,
        archivePeriod: baseline ? `${baseline.startYmd} -> ${baseline.endYmd}` : null,
        refreshedAtIso: new Date().toISOString(),
      });
    } catch (e) {
      sendJson(res, 500, { errno: -1, error: e.message });
    }
    return true;
  }

  if (reqUrl.pathname === "/api/settings/clean-panels" && req.method === "POST") {
    try {
      const payload = await readJsonBody(req);
      const current = loadSettings();
      const istTodayYmd = getISTDateParts().ymd;
      const requestedYmd =
        typeof payload.dateYmd === "string" && /^\d{4}-\d{2}-\d{2}$/.test(payload.dateYmd)
          ? payload.dateYmd
          : istTodayYmd;
      const clampedYmd = requestedYmd > istTodayYmd ? istTodayYmd : requestedYmd;
      const action = payload.action === "remove" ? "remove" : "add";
      const fleetPlants = loadAccounts().flatMap((a) =>
        (a.plants || []).map((p) => ({
          stationId: p.stationID || p.id,
          plantName: p.plantName,
          capacityKwp: parseFloat(p.capacity) || 3.0,
          createdDate: p.createdDate || "",
        }))
      );
      const primary = getPrimaryStationAndToken(null);
      const targetSid = payload?.stationId || reqUrl.searchParams.get("stationId") || "combined";
      const updated = applyStationWashUpdate(current, {
        stationId: targetSid,
        dateYmd: clampedYmd,
        action,
        note: payload?.note || null,
        fleetPlants,
        primaryStationId: primary?.stationId || null,
      });

      saveSettings(updated);
      intelligenceCache.clear();
      broadcastSettingsUpdated(updated, { stationId: targetSid });
      const syncTargets =
        targetSid && targetSid !== "combined"
          ? [targetSid]
          : fleetPlants.length > 0
          ? fleetPlants.map((p) => p.stationId).filter(Boolean)
          : [null];
      for (const sid of syncTargets) {
        setImmediate(() => {
          runSimultaneousSync(sid, { force: false, trigger: "wash_logged" }).catch(() => {});
        });
      }
      if (action === "add") {
        const incidentIds = syncTargets.filter(Boolean).map((sid) => `panel_wash:${sid}`);
        setImmediate(() => {
          resolveAndDismissIncidents({ incidentIds }).catch(() => {});
        });
      }
      const eff =
        targetSid && targetSid !== "combined"
          ? getStationSettings(updated, targetSid, null, fleetPlants)
          : updated;
      sendJson(res, 200, {
        errno: 0,
        stationId: targetSid,
        message:
          action === "remove"
            ? `Removed wash log for ${clampedYmd}`
            : `Panels marked clean on ${clampedYmd}`,
        cleanedYmd: clampedYmd,
        lastCleanedDate: eff.lastCleanedDate || null,
        cleaningEvents: eff.cleaningEvents || [],
        settings: updated,
      });
    } catch (e) {
      sendJson(res, 400, { errno: -1, error: e.message });
    }
    return true;
  }

  return false;
}

module.exports = {
  handleSettingsRoutes,
};
