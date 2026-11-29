import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");

let tempDataDir = null;
let server = null;
let baseUrl = "";
let sessionToken = "";
let prevCronSecret;

before(async () => {
  prevCronSecret = process.env.CRON_SECRET;
  delete process.env.CRON_SECRET;

  tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "solartrack-notif-api-"));
  fs.mkdirSync(path.join(tempDataDir, "config"), { recursive: true });
  fs.mkdirSync(path.join(tempDataDir, "secrets"), { recursive: true });
  fs.mkdirSync(path.join(tempDataDir, "cache"), { recursive: true });

  fs.writeFileSync(
    path.join(tempDataDir, "secrets", "accounts.json"),
    JSON.stringify(
      [
        {
          id: "acc-notif-test",
          username: "PushTestSolar",
          token: "",
          plants: [
            {
              stationID: "station-notif-1",
              plantName: "Push Test Plant",
              country: "India",
              capacity: "3.00",
              createdDate: "2026-10-28 08:00:00",
            },
          ],
        },
      ],
      null,
      2
    )
  );

  process.env.SOLAR_DATA_DIR = tempDataDir;
  const { createAppServer } = require(path.join(ROOT_DIR, "apps", "server", "src", "app.js"));
  server = createAppServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;

  const { createOrUpdateProfileForLogin } = require(
    path.join(ROOT_DIR, "apps", "server", "src", "auth", "appProfileStore.js")
  );
  const { createSession } = require(
    path.join(ROOT_DIR, "apps", "server", "src", "auth", "sessionStore.js")
  );
  const { profile } = createOrUpdateProfileForLogin({
    username: "PushTestSolar",
    password: "test-password",
    accountId: "acc-notif-test",
    rememberMe: true,
    deviceLabel: "Push Test Phone",
  });

  sessionToken = createSession(profile.primaryUsername, {
    ip: "127.0.0.1",
    userAgent: "PushTestAgent",
    profileId: profile.profileId,
  });
  assert.ok(sessionToken, "Expected valid v2 session token for push notification tests");
});

after(async () => {
  if (prevCronSecret === undefined) {
    delete process.env.CRON_SECRET;
  } else {
    process.env.CRON_SECRET = prevCronSecret;
  }
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (tempDataDir && fs.existsSync(tempDataDir)) {
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  }
  delete process.env.SOLAR_DATA_DIR;
});

test("v2 push endpoints require auth, validate tokens, register, dispatch Hindi test push, report history, and unregister", async () => {
  const unauthRes = await fetch(`${baseUrl}/api/app/v2/notifications/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ expoPushToken: "ExponentPushToken[abc]" }),
  });
  assert.equal(unauthRes.status, 401);

  const badTokRes = await fetch(`${baseUrl}/api/app/v2/notifications/register`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${sessionToken}`,
    },
    body: JSON.stringify({ expoPushToken: "not-a-valid-token" }),
  });
  assert.equal(badTokRes.status, 400);

  const regRes = await fetch(`${baseUrl}/api/app/v2/notifications/register`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${sessionToken}`,
    },
    body: JSON.stringify({
      expoPushToken: "ExponentPushToken[pixel-8-test]",
      platform: "android",
      deviceLabel: "Pixel 8",
      lang: "hi",
      enabled: true,
    }),
  });
  assert.equal(regRes.status, 200);
  const regJson = await regRes.json();
  assert.equal(regJson.registered, true);
  assert.equal(regJson.device?.lang, "hi");

  const histRes1 = await fetch(`${baseUrl}/api/app/v2/notifications/history`, {
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  assert.equal(histRes1.status, 200);
  const histJson1 = await histRes1.json();
  assert.equal(histJson1.activeDevicesCount, 1);
  assert.ok(Array.isArray(histJson1.devices) && histJson1.devices.length === 1);
  assert.deepEqual(histJson1.history, []);

  // Test push endpoint while intercepting outbound call to exp.host
  const origFetch = globalThis.fetch;
  let capturedPushPayload = null;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("https://exp.host/")) {
      capturedPushPayload = JSON.parse(String(init?.body || "[]"));
      return new Response(
        JSON.stringify({ data: [{ status: "ok", id: "expo-ticket-001" }] }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return origFetch(url, init);
  };

  try {
    const testRes = await fetch(`${baseUrl}/api/app/v2/notifications/test`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({}),
    });
    assert.equal(testRes.status, 200);
    const testJson = await testRes.json();
    assert.equal(testJson.sentCount, 1);
    assert.equal(testJson.scheduled, false);
    assert.equal(testJson.activeDevicesCount, 1);
    assert.ok(Array.isArray(capturedPushPayload) && capturedPushPayload.length === 1);
    assert.equal(capturedPushPayload[0].to, "ExponentPushToken[pixel-8-test]");
    assert.equal(capturedPushPayload[0].channelId, "solar-alerts");
    assert.match(capturedPushPayload[0].title, /SolarTrack/);

    // Delayed background test push scheduling
    const delayedRes = await fetch(`${baseUrl}/api/app/v2/notifications/test`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({ delaySec: 2 }),
    });
    assert.equal(delayedRes.status, 200);
    const delayedJson = await delayedRes.json();
    assert.equal(delayedJson.scheduled, true);
    assert.equal(delayedJson.delaySec, 2);
  } finally {
    globalThis.fetch = origFetch;
  }

  const unregRes = await fetch(`${baseUrl}/api/app/v2/notifications/unregister`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${sessionToken}`,
    },
    body: JSON.stringify({ expoPushToken: "ExponentPushToken[pixel-8-test]" }),
  });
  assert.equal(unregRes.status, 200);
  const unregJson = await unregRes.json();
  assert.equal(unregJson.removed, true);

  const histRes2 = await fetch(`${baseUrl}/api/app/v2/notifications/history`, {
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  const histJson2 = await histRes2.json();
  assert.equal(histJson2.activeDevicesCount, 0);
});

test("POST /api/internal/alerts/tick enforces CRON_SECRET and accepts async + wait ticks", async () => {
  const noSecretRes = await fetch(`${baseUrl}/api/internal/alerts/tick`, { method: "POST" });
  assert.equal(noSecretRes.status, 503);

  process.env.CRON_SECRET = "super-secret-cron-value-123";

  const badAuthRes = await fetch(`${baseUrl}/api/internal/alerts/tick`, {
    method: "POST",
    headers: { Authorization: "Bearer wrong-secret" },
  });
  assert.equal(badAuthRes.status, 401);

  const asyncRes = await fetch(`${baseUrl}/api/internal/alerts/tick`, {
    method: "POST",
    headers: { Authorization: "Bearer super-secret-cron-value-123" },
  });
  assert.equal(asyncRes.status, 202);
  const asyncJson = await asyncRes.json();
  assert.equal(asyncJson.accepted, true);

  const waitRes = await fetch(`${baseUrl}/api/internal/alerts/tick?wait=1`, {
    method: "POST",
    headers: { "x-cron-secret": "super-secret-cron-value-123" },
  });
  assert.equal(waitRes.status, 200);
  const waitJson = await waitRes.json();
  assert.equal(waitJson.ok, true);
  assert.equal(typeof waitJson.evaluatedProfiles, "number");
});
