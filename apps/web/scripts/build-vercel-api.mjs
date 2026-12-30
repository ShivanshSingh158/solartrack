import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(WEB_DIR, "..", "..");
const CORE_SRC = path.join(REPO_ROOT, "packages", "solar-core", "src");
const SIGNER_SRC = path.join(REPO_ROOT, "apps", "server", "src", "waaree", "signer");
const SEED_SRC = path.join(REPO_ROOT, "data");
const API_DIR = path.join(WEB_DIR, "api");

const coreAliasPlugin = {
  name: "solar-core-alias",
  setup(build) {
    build.onResolve({ filter: /^@solar-track\/core(?:\/(.*))?$/ }, (args) => {
      const sub = args.path.slice("@solar-track/core".length).replace(/^\/+/, "");
      const target = sub ? path.join(CORE_SRC, sub) : path.join(CORE_SRC, "index.ts");
      if (fs.existsSync(target) && fs.statSync(target).isFile()) {
        return { path: target };
      }
      if (fs.existsSync(`${target}.ts`)) {
        return { path: `${target}.ts` };
      }
      const idx = path.join(target, "index.ts");
      if (fs.existsSync(idx)) {
        return { path: idx };
      }
      return { path: target };
    });
  },
};

// 1. Copy WASM signer assets into api/signer/
const signerDst = path.join(API_DIR, "signer");
fs.mkdirSync(signerDst, { recursive: true });
for (const file of ["signature.wasm", "waaree_signature.cjs"]) {
  const src = path.join(SIGNER_SRC, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(signerDst, file));
  }
}

// 2. Copy non-secret seed baseline files into api/seed-data/
const seedFiles = [
  "config/settings.json",
  "config/settings.example.json",
  "cache/history_cache.json",
  "cache/day_raw_cache.json",
  "cache/weather_history_cache.json",
];
for (const rel of seedFiles) {
  const src = path.join(SEED_SRC, rel);
  const dst = path.join(API_DIR, "seed-data", rel);
  if (fs.existsSync(src)) {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
}

// 3. Bundle apps/web/api/_entry.cjs + apps/server + @solar-track/core -> api/_bundle.js (loaded by committed api/index.js)
await esbuild.build({
  entryPoints: [path.join(API_DIR, "_entry.cjs")],
  outfile: path.join(API_DIR, "_bundle.js"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  minify: true,
  sourcemap: false,
  plugins: [coreAliasPlugin],
  logLevel: "info",
});

const stats = fs.statSync(path.join(API_DIR, "_bundle.js"));
console.log(`[build-vercel-api] Built api/_bundle.js (${(stats.size / 1024).toFixed(1)} kB)`);
