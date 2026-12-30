/**
 * Free Cloudflare Worker cron trigger for SolarTrack background notification engine.
 * Wakes Render cleanly if sleeping, then triggers POST /api/internal/alerts/tick (202 Accepted).
 */

async function fetchWithTimeout(url, options, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function runAlertTick(env) {
  const origin = String(env.SOLARTRACK_ORIGIN || "https://solartrack-two.vercel.app").replace(/\/+$/, "");
  const secret = String(env.CRON_SECRET || "").trim();
  if (!secret) {
    throw new Error("Missing CRON_SECRET binding in Cloudflare Worker environment.");
  }

  // Hit zero-byte HEAD /api/healthz first so cold Render free instances wake smoothly
  try {
    await fetchWithTimeout(`${origin}/api/healthz`, { method: "HEAD" }, 25000);
  } catch {
    await new Promise((r) => setTimeout(r, 2500));
    await fetchWithTimeout(`${origin}/api/healthz`, { method: "HEAD" }, 25000).catch(() => {});
  }

  const res = await fetchWithTimeout(
    `${origin}/api/internal/alerts/tick?wait=1`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ source: "cloudflare-cron" }),
    },
    30000
  );

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Tick HTTP ${res.status}: ${text.slice(0, 160)}`);
  }

  return res.json().catch(() => ({ ok: true }));
}

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(
      runAlertTick(env).catch((err) => {
        console.error("[SolarTrack Cron Error]", err?.message || err);
      })
    );
  },

  async fetch(_request, env) {
    return new Response(
      JSON.stringify({
        worker: "solartrack-alert-cron",
        targetOrigin: env.SOLARTRACK_ORIGIN || "https://solartrack-two.vercel.app",
        configured: Boolean(env.CRON_SECRET),
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  },
};
