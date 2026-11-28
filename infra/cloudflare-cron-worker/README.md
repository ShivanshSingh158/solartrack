# SolarTrack Free 5-Minute Alert Scheduler (05:30 – 23:25 IST)

Triggers `POST https://solartrack-j9wx.onrender.com/api/internal/alerts/tick` every 5 minutes during the active solar window (`05:30 IST` to `23:25 IST` = `00:00–17:55 UTC`) for **$0/month**.

## Option A: Cloudflare Worker (Recommended, Zero Card Needed)

1. Go to Cloudflare Dashboard → **Workers & Pages** → **Create Worker** (or run Wrangler CLI).
2. Paste `src/index.js`, deploy, then add Secret `CRON_SECRET` (same value set on Render).
3. Add Cron Trigger: `*/5 0-17 * * *` (UTC).

With Wrangler CLI:
```bash
npx wrangler secret put CRON_SECRET
npx wrangler deploy
```

## Option B: `cron-job.org` (No Code / Pure Web UI, 100% Free)

1. Sign up at [cron-job.org](https://cron-job.org).
2. **URL**: `https://solartrack-j9wx.onrender.com/api/internal/alerts/tick`
3. **Method**: `POST`
4. **Header**: `Authorization: Bearer <YOUR_CRON_SECRET>`
5. **Schedule**: Every `5` minutes, custom hours `0` to `17` UTC (Timezone `Asia/Kolkata`: `05:30` to `23:25` IST).
6. Endpoint replies `202 Accepted` in <50ms, avoiding any timeout even on free hosting.
