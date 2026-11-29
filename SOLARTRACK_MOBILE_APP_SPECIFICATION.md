# SolarTrack Mobile: Architecture, UX Blueprint & Spotify Clone Adaptation Guide

> **Document Version:** 1.0.0  
> **Target Environment:** iOS & Android (React Native / Expo or Progressive Web App via Vite + Tailwind)  
> **Backend Integration:** Existing SolarTrack Node/Express Gateway (`/api/app/v1/*` & SSE broker)  
> **Interactive Workflow Diagram:** [.archify/workflow-solartrack-mobile-20261122-143500/mobile-workflow.html](file:///c:/Users/perso/Downloads/trading%20notes/.archify/workflow-solartrack-mobile-20261122-143500/mobile-workflow.html)

---

## 1. Executive Summary & Paradigm Shift

The desktop version of SolarTrack is an extensive, data-dense engineering cockpit featuring Modbus channel breakdowns, multi-tier tenant cashflow models, and multi-variable atmospheric telemetry. 

Bringing this directly to mobile without curating content would result in cluttered screens, sluggish scrolling, and poor battery life. Instead, **SolarTrack Mobile adopts the "Spotify for Solar" paradigm**:

1. **The Dynamic Top Canvas** (Spotify’s album-art tinting header): Directly inherited from our `RealisticAtmosphereBackground.tsx`, dynamically tinting the sky gradient based on live sun elevation and weather (Golden Amber at noon, Slate Blue during rain, Crimson at golden hour, Indigo at night).
2. **The Persistent Bottom Player Bar** (Spotify’s Now Playing bar): Replaces audio playback with a **Solar Day Scrubber** (`05:30 AM → 06:45 PM`), allowing users to slide through today's sun arc or hit "Play" to watch today's power generation curve animate smoothly.
3. **Glanceable Native Cards** (Apple Health inspiration): Essential KPIs are presented in glanceable, card-based metrics with clear visual hierarchy, keeping heavy tables hidden behind quick-expanding modal sheets.

---

## 2. Module-by-Module Audit: Website vs. Mobile App

| Website Module | What to Show on Mobile | What NOT to Show on Mobile | How to Show It (Mobile Interaction) |
| :--- | :--- | :--- | :--- |
| **Hero Atmosphere Stage** | • Live generation power (`0.64 kW`)<br>• Dynamic sky gradient & weather artwork<br>• Sun altitude & weather pill (`19°C · Clear Sky`)<br>• Synced status dot (`🟢 Synced 2m ago`) | ❌ Static multi-building city skyline SVG<br>❌ Verbose model comparisons (`Model: ~0.72 kW (89%)`)<br>❌ Debug coordinates | Full-bleed top hero card (`height: 240px`) with smooth rounded bottom corners. Uses CSS `clamp()` and dynamic viewport units (`dvh`). |
| **KPI Strip (Cards 1-4)** | • Today’s Yield (`kWh`) with green live pulse<br>• Lifetime Yield (`kWh`) & total cash saved (₹)<br>• Current month total (`kWh`) | ❌ Redundant benchmark formulas<br>❌ Inactive partial outage banners (when system is healthy)<br>❌ Multi-line environmental math | Compact 2x2 grid of rounded glass cards with high-contrast tabular numerals (`font-variant-numeric: tabular-nums`). |
| **Panel Hygiene & Dew Card** | • Cleanliness score (`96% Clean`)<br>• Power loss gauge (`-4% power loss`)<br>• Primary Action: **`[ 📅 Log Clean ]`** button | ❌ High-density radiative night dew formulas<br>❌ Aerosol Optical Depth (AOD) raw histograms<br>❌ Multi-paragraph physics disclaimers | A single visual hygiene gauge card. Tapping **`Log Clean`** triggers a native iOS-style bottom drawer/action sheet. |
| **Tomorrow Outlook & Forecast** | • Tomorrow’s estimated yield (`13.2 kWh`)<br>• Peak sunlight window (`09:22 AM – 02:47 PM`)<br>• 3-day horizontal weather outlook | ❌ Detailed hourly physics decay charts<br>❌ Complex cloud transmissivity coefficients | Horizontal scroll carousel with snap points (`scroll-snap-type: x mandatory`). |
| **Generation History & Performance** | • 7-Day bar chart with tap-to-inspect<br>• Today’s 15-minute generation curve<br>• Peak generation stamp (`0.64 kW @ 08:23 AM`) | ❌ 30-day desktop multi-column data table<br>❌ CSV / Excel export buttons<br>❌ Raw JSON telemetry inspector | Interactive SVG / Recharts area curve responsive to finger drag. Tapping any bar displays that day's total yield in a floating tooltip. |
| **Savings & Financials** | • Total money saved today (₹) & this month (₹)<br>• Carbon offset (`kg CO₂`) and trees planted equivalent | ❌ Landlord-tenant sub-meter configuration tables<br>❌ Complex 10-year depreciation tables<br>❌ Raw tariff escalation matrix | High-impact emerald green financial summary card with green energy impact badges. |
| **Health & Telemetry** | • Inverter Status pill (`🟢 Normal Generating`)<br>• PV1 String voltage (`258.9 V`) & current (`7.1 A`)<br>• Inverter core temperature (`41.5°C`)<br>• Grid voltage (`255.6 V`) & frequency (`50.01 Hz`) | ❌ Raw Modbus register addresses (e.g. `0x3100`)<br>❌ Hex packet payloads<br>❌ Diagnostic byte dumps | Clean status checklist with warning badges only if voltages/temperatures deviate outside safe bounds. |
| **Settings** | • Plant name & capacity (`3.27 kWp`)<br>• Electricity tariff editor (`₹7.35 / kWh`)<br>• Inverter connection credentials<br>• Logout / Account switcher | ❌ System file cache path configuration<br>❌ Port & reverse-proxy bindings | Native list layout with platform-native switches (`<input type="checkbox" switch>`) and secure credential fields. |

---

## 3. How to Use the Spotify Clone Code: What to Keep, Edit & Delete

### A. Code to Reuse Directly
1. **App Shell Structure (`AppLayout.tsx`)**:
   - The outer container with fixed bottom navigation and upper scrollable viewport (`overscroll-behavior: none`).
   - Spotify’s 4-tab bottom navigation bar: **Overview**, **History**, **Savings**, **Health**.
2. **Dynamic Gradient Engine (`HeaderGradient.tsx`)**:
   - Spotify extracts the dominant color of the playlist cover. In our app, replace the image extractor with our existing `resolveEffectiveAtmosphereMode()` mapping:
     - `sunny`: Golden amber (`#F59E0B` → `#FFFDF5`)
     - `partly_cloudy`: Sky blue (`#38BDF8` → `#F0F9FF`)
     - `rainy` / `showers`: Deep electric blue (`#1D4ED8` → `#93C5FD`)
     - `sunset`: Crimson-orange twilight (`#BE185D` → `#FDF2F8`)
     - `night`: Deep starry indigo (`#0F172A` → `#020617`)
3. **Card Lists & Grid Layouts**:
   - The responsive album grid styling (rounded corners, subtle hover/touch scale `transform: scale(0.98)` on press).

### B. Code to Completely Delete / Remove
- ❌ All audio streaming logic (`new Audio()`, `AudioContext`, buffer decoders).
- ❌ Spotify Web Playback SDK scripts and track streaming tokens.
- ❌ MP3 / FLAC file uploaders and audio volume sliders.
- ❌ Repeat, shuffle, and lyrics sync timers.

### C. The Core Transformation: `PlayerBar` → `SolarScrubberBar`

| Spotify Audio Component | SolarTrack Solar Equivalent | Functionality |
| :--- | :--- | :--- |
| **Track Cover Art** | **Weather Art Avatar** | Mini 32x32 animated sun/cloud icon reflecting current weather. |
| **Track Title** | **Plant Capacity & Power** | `Waaree 3.27 kWp` (Top line, bold), `0.64 kW Live` (Bottom line, green). |
| **Play / Pause Button** | **Day Simulation Play/Pause** | Pressing **Play** smoothly advances the time slider from sunrise (`05:30 AM`) to sunset (`06:45 PM`), animating power output across the entire screen. |
| **Track Progress Bar (0:00 - 3:45)** | **Solar Time Slider (05:30 - 18:45)** | Sliding your finger scrubs through today’s daylight hours. The generation curve, sun altitude, and sky gradient reflect the selected hour. |
| **Spotify Connect (Device Speaker)** | **Inverter Sync Status** | Tap to view inverter connection latency (`🟢 48ms · Inverter Synced via Modbus`). |

---

## 4. Mobile Architecture & Workflow

### A. Authentication & Credential Storage Workflow
```
[User Opens App]
       │
       ▼
[Check Secure Keystore] ── Token Exists? ──► YES ──► [Biometric Prompt (FaceID/TouchID)]
       │                                                         │
       NO                                                  Success? ──► YES ──► [Restore Session]
       ▼                                                         │
[Login Sheet Displayed]                                         NO
(Username/Password)                                              ▼
       │                                               [Enter Master PIN/Pass]
       ▼
[POST /api/app/v1/auth/login]
       │
   Success?
  ├── YES ──► Save JWT in Secure Keystore (iOS Keychain / Android EncryptedSharedPreferences)
  └── NO  ──► Display contextual error with shake animation
```

- **Credential Security:**
  - Tokens and passwords are **never** stored in plaintext `localStorage` or `AsyncStorage`.
  - Use `expo-secure-store` / `react-native-keychain` for AES-256 encrypted hardware-backed storage.
  - Implement biometric gating (`expo-local-authentication`) on app resume.

### B. Data Hydration & Zero-Lag Loading (SWR)
To ensure the app opens in under **100ms** even on slow 4G connections:
1. **0ms Initial Paint:** Read the last cached snapshot from device storage (SQLite/MMKV) and immediately render the cockpit with a subtle "Cached" badge.
2. **Background Fresh Hydration:** Simultaneously send `GET /api/app/v1/overview`. When the response arrives, smoothly interpolate the numbers (using `framer-motion` or CSS transitions) without layout shifts.
3. **Real-time Telemetry:** Open an SSE connection to `/api/live-stream` to receive 15-second generation ticks.
4. **Offline Resilience:** If offline, the app stays fully operational on cached telemetry with a clear offline banner indicating the time of the last sync.

---

## 5. Live Backend API Mapping (Zero Hardcoded Data)

Every single screen is backed exclusively by our existing Node.js endpoints in `apps/server/src/routes/mobileApiRoutes.js`:

```
┌────────────────────────────────────────────────────────────────────────┐
│                        SolarTrack Mobile App                           │
└──────────────────────────────────┬─────────────────────────────────────┘
                                   │
       ┌───────────────────────────┼───────────────────────────┐
       ▼                           ▼                           ▼
[GET /api/app/v1/overview]  [GET /api/app/v1/history]   [GET /api/app/v1/health]
  • liveDial.currentPowerKw   • todayKwh                  • inverter.status
  • todayEnergy.todayKwh      • hourlyCurve (15m pts)     • mppt[0].voltageV
  • panelHygiene.cleanScore   • past7Days[]               • mppt[0].powerW
  • forecast.tomorrowKwh      • peakGenerationKw          • grid.frequencyHz
       │                           │                           │
       └───────────────────────────┼───────────────────────────┘
                                   │
       ┌───────────────────────────┴───────────────────────────┐
       ▼                                                       ▼
[GET /api/app/v1/savings]                         [POST /settings/clean-panels]
  • savings.todayInr                                • Reset dust surface loss %
  • savings.monthInr                                • Set lastCleanDate to today
  • environmental.co2AvoidedKg                      • Returns updated hygiene score
```

---

## 6. Mobile UX Innovations & Best Practices

1. **Native Dynamic Viewport:** Use CSS `100dvh` instead of `100vh` to avoid layout resizing when the mobile Safari / Chrome browser chrome expands or contracts.
2. **Pull-to-Refresh:** Pulling down on the overview triggers a smooth haptic feedback tick and an animated rotating solar corona icon while refetching `/api/app/v1/overview`.
3. **Swipeable Bottom Sheets:** Modals (like `Daily Report`, `Log Clean`, and `Telemetry Details`) slide up as native sheets with a drag handle and touch snap points (`25%`, `50%`, `90%`).
4. **Haptic Feedback:**
   - Soft impact (`selection`) when scrubbing through the day's solar timeline.
   - Success vibration (`notificationSuccess`) when logging a panel clean.
   - Light warning vibration if inverter status flips to Standby during daylight hours.
5. **Dark Mode First:** Matches Spotify’s `#121212` base canvas with high-contrast text (`#FFFFFF` and `#94A3B8`), saving OLED battery life on mobile screens.

---

## 7. Interactive Workflow Diagram

The complete end-to-end user journey, authentication gate, SWR cache hydration, and SSE stream pipeline has been compiled into a standalone interactive HTML diagram:

🔗 **Open Architecture Diagram:** [.archify/workflow-solartrack-mobile-20261122-143500/mobile-workflow.html](file:///c:/Users/perso/Downloads/trading%20notes/.archify/workflow-solartrack-mobile-20261122-143500/mobile-workflow.html)

*(Features interactive nodes, signal-flow motion traces, failure recovery branches, and delivery validation receipts).*
