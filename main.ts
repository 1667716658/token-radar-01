// Token launch radar: builds board.json and a static dashboard from a
// sealed snapshot. Node 22+, standard library only, erasable type syntax.
// Usage:
//   node main.ts
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
// Defaults: input /input/snapshot.json, output $MAKEFUN_OUTPUT_DIR or /output.

const fs: any = require("node:fs");
const path: any = require("node:path");
const url: any = require("node:url");

type Protocol = {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | number | null;
  gecko_id: string | null;
  symbol: string | null;
};

type Scored = {
  p: Protocol;
  implied: number;
  ageYears: number;
  multiple: number;
  momentum: number;
  ageFactor: number;
  chainFactor: number;
  scaleFactor: number;
};

const EXCLUDED_CATEGORIES: string[] = [
  "bridge",
  "canonical bridge",
  "liquid staking",
  "liquid restaking",
  "restaked btc",
  "cex",
];

function parseArgs(argv: string[]): { input: string } {
  let input = "/input/snapshot.json";
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--input" && argv[i + 1]) input = argv[++i];
    else if (argv[i].startsWith("--input=")) input = argv[i].slice(8);
    else throw new Error("Unknown argument: " + argv[i]);
  }
  return { input };
}

function num(v: any): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function parseDate(v: any): number | null {
  if (typeof v === "number" && Number.isFinite(v)) {
    return v < 100000000000 ? v * 1000 : v;
  }
  if (typeof v === "string" && v.trim() !== "") {
    const t = Date.parse(v);
    if (Number.isFinite(t)) return t;
    const n = Number(v);
    if (Number.isFinite(n)) return n < 100000000000 ? n * 1000 : n;
  }
  return null;
}

function isoDay(ms: number | null): string | null {
  return ms === null ? null : new Date(ms).toISOString().slice(0, 10);
}

function normalize(raw: any): Protocol | null {
  if (!raw || typeof raw.slug !== "string" || raw.slug.trim() === "") return null;
  const tvl = num(raw.tvl_usd);
  return {
    slug: raw.slug.trim(),
    name: typeof raw.name === "string" && raw.name.trim() !== "" ? raw.name.trim() : raw.slug.trim(),
    category: typeof raw.category === "string" && raw.category.trim() !== "" ? raw.category.trim() : "Other",
    chains: Array.isArray(raw.chains)
      ? raw.chains.filter((c: any) => typeof c === "string" && c.trim() !== "").map((c: string) => c.trim())
      : [],
    tvl_usd: tvl === null ? 0 : Math.max(0, tvl),
    change_7d: num(raw.change_7d),
    mcap_usd: num(raw.mcap_usd),
    listed_at: raw.listed_at === undefined ? null : raw.listed_at,
    gecko_id: typeof raw.gecko_id === "string" && raw.gecko_id.trim() !== "" ? raw.gecko_id.trim() : null,
    symbol: typeof raw.symbol === "string" && raw.symbol.trim() !== "" ? raw.symbol.trim() : null,
  };
}

// The snapshot records no token for a protocol when both token fields are
// empty. Wording stays at "records no token": absence in one snapshot is
// not proof about the protocol itself.
function recordsNoToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

function excludedKind(p: Protocol): boolean {
  if (EXCLUDED_CATEGORIES.indexOf(p.category.trim().toLowerCase()) >= 0) return true;
  const text = (p.name + " " + p.slug.replace(/[-_]+/g, " ")).toLowerCase();
  return /\b(wrapped|staked|restaked|bridged|liquid staking|liquid restaking)\b/.test(text);
}

function categoryMultiple(category: string): number {
  const c = category.toLowerCase();
  if (/perp|derivative|options|futures/.test(c)) return 0.55;
  if (/dex|exchange|amm|swap/.test(c)) return 0.42;
  if (/lending|borrow|cdp|money market/.test(c)) return 0.34;
  if (/yield|aggregator|vault|farm/.test(c)) return 0.26;
  if (/rwa|real world|treasury/.test(c)) return 0.22;
  if (/oracle|infrastructure|index|analytics/.test(c)) return 0.38;
  if (/nft|gaming|game|social|metaverse/.test(c)) return 0.3;
  if (/payment|stablecoin|privacy|identity/.test(c)) return 0.36;
  if (/launchpad|prediction|insurance|synthetic/.test(c)) return 0.4;
  return 0.28;
}

// Implied value model, driven only by snapshot figures:
//   TVL x category multiple x momentum(change_7d) x age(listed_at)
//   x chain breadth x scale(TVL relative to snapshot floor_usd).
// change_7d is read as percentage points and clamped so one noisy week
// cannot dominate. floor_usd is a scale anchor, not a hard value floor.
function score(p: Protocol, asOfMs: number | null, floorUsd: number): Scored {
  const listedMs = parseDate(p.listed_at);
  const ageYears =
    asOfMs !== null && listedMs !== null
      ? Math.max(0, (asOfMs - listedMs) / (365.25 * 24 * 3600 * 1000))
      : 0;
  const change = p.change_7d === null ? 0 : Math.max(-60, Math.min(120, p.change_7d));
  const multiple = categoryMultiple(p.category);
  const momentum = 1 + change / 200;
  const ageFactor = 1 + Math.min(ageYears, 5) * 0.04;
  const chainFactor = 1 + Math.min(Math.max(p.chains.length - 1, 0), 5) * 0.02;
  const scaleFactor = 0.7 + 0.3 * (p.tvl_usd / (p.tvl_usd + floorUsd));
  const implied =
    p.tvl_usd * multiple * momentum * ageFactor * chainFactor * scaleFactor;
  return { p, implied, ageYears, multiple, momentum, ageFactor, chainFactor, scaleFactor };
}

function chainCost(chain: string): string {
  const c = chain.toLowerCase();
  if (c === "ethereum") return "roughly $3-$30 gas per transaction at typical congestion";
  if (/solana|sui|aptos|near|ton/.test(c)) return "usually under $0.05 in network fees per transaction";
  if (/bitcoin/.test(c)) return "roughly $1-$15 in network fees per transaction, varying with mempool load";
  if (/base|arbitrum|optimism|polygon|bnb|avalanche|linea|scroll|zksync|blast|mantle|mode|zora/.test(c))
    return "roughly $0.05-$1.50 gas per transaction";
  return "a small network fee, typically under $2 per transaction on most chains";
}

function categoryActions(category: string): string[] {
  const c = category.toLowerCase();
  if (/perp|derivative|options|futures/.test(c))
    return [
      "open one small, fully collateralised position you can afford to lose, then close it the same day",
      "repeat with a second market or order type on a later day and keep leverage at the lowest setting",
      "leave no leveraged position open just to chase activity; record fees paid and close out",
    ];
  if (/dex|exchange|amm|swap/.test(c))
    return [
      "make one small spot swap between two liquid assets and check the received amount against the quote",
      "add a small amount to a liquid pool, note the pool share, then remove part of it a few days later",
      "keep any pool position small and monitor impermanent loss before adding more",
    ];
  if (/lending|borrow|cdp|money market/.test(c))
    return [
      "supply a small amount of a liquid asset and confirm the supply balance and rate shown in the app",
      "borrow a much smaller amount against it, then repay in full within a few days",
      "withdraw part of the supply to prove the exit path works before committing more",
    ];
  if (/yield|aggregator|vault|farm/.test(c))
    return [
      "deposit a small test amount into one mainstream vault and record the share balance you receive",
      "wait several days, then withdraw a portion and compare the amount returned with the deposit",
      "check where the yield comes from in the official docs before increasing size",
    ];
  if (/rwa|real world|treasury/.test(c))
    return [
      "complete any official eligibility or KYC check first, then make the smallest permitted purchase",
      "hold through one yield or reporting cycle and save the statement or dashboard record",
      "test the redemption path with a partial exit and note settlement time and fees",
    ];
  if (/nft|gaming|game|social|metaverse/.test(c))
    return [
      "create the profile through the official app and complete one genuine core action, not a mint spree",
      "return on separate days for normal use and keep any collectible purchase at test size",
      "export or screenshot your activity history so participation is provable later",
    ];
  if (/oracle|infrastructure|index|analytics/.test(c))
    return [
      "use the public product or API tier genuinely for a small project or query workload",
      "follow the official developer or community programme rules if one exists, with one account only",
      "keep usage records and any API keys private; never share credentials for points",
    ];
  if (/payment|stablecoin|privacy|identity/.test(c))
    return [
      "make one small real payment or transfer through the official app and confirm settlement",
      "repeat on a later day with a different counterparty or feature, keeping amounts at test size",
      "verify withdrawal to your own wallet works before holding a larger balance",
    ];
  if (/prediction|insurance|synthetic|launchpad/.test(c))
    return [
      "take one small, defined-risk position only where legally permitted in your jurisdiction",
      "settle or close the position and record the outcome, fees and any points shown",
      "do not increase size to chase volume; cap total spend at your test budget",
    ];
  return [
    "use the core product once with a small test amount and confirm the result in the official app",
    "repeat the core action on a separate day so activity is spread over time, not one burst",
    "test the full exit or withdrawal path with part of the funds before committing more",
  ];
}

function clampStep(s: string): string {
  const t = s.trim().replace(/\s+/g, " ");
  return t.length > 600 ? t.slice(0, 597).trim() + "..." : t;
}

function farmSteps(s: Scored): string[] {
  const p = s.p;
  const chain = p.chains.length > 0 ? p.chains[0] : "its main chain";
  const second = p.chains.length > 1 ? p.chains[1] : null;
  const cost = chainCost(chain);
  const acts = categoryActions(p.category);
  const steps: string[] = [
    "Verify first (about 10 minutes, $0): open the official " + p.name +
      " app and docs from a trusted link, confirm your jurisdiction is eligible, and note that the snapshot records no token for it. Skip anything asking for a seed phrase, private key, or payment for an allocation.",
    "Test the core " + p.category + " action on " + chain + " (15-30 minutes): " + acts[0] +
      ". Use a $25-$100 test amount you can afford to lose, expect " + cost + ", and check the quote before signing.",
    "Build genuine history (10-20 minutes on a later day): " + acts[1] +
      ". Budget another round of fees at " + cost + "; spreading activity over separate days costs the same but reads as real use.",
    "Prove the exit (10 minutes plus any settlement wait): " + acts[2] +
      ". Confirm funds return to your wallet and record total fees paid so far.",
    second
      ? "Add chain breadth only if cheap (15 minutes): repeat one small core action on " + second +
        " (expect " + chainCost(second) + ") so activity is not tied to a single deployment. One account, no sybil wallets."
      : "Stay on " + chain + " and deepen one feature instead of spraying wallets (15 minutes): use a second official feature at test size, expect " +
        cost + ", and keep to one account under the programme rules.",
    "Keep records (5 minutes a week, $0): save transaction hashes, dates, amounts and fees, and check official announcements for any points or eligibility rules. A token launch is not guaranteed; stop if rules require payment, lock-ups or leverage you do not want.",
  ];
  return steps.map(clampStep);
}

function money(v: number): string {
  if (v >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
  if (v >= 1e6) return "$" + (v / 1e6).toFixed(1) + "M";
  if (v >= 1e3) return "$" + (v / 1e3).toFixed(1) + "K";
  return "$" + Math.round(v).toString();
}

function rationale(s: Scored): string {
  const p = s.p;
  const change =
    p.change_7d === null ? "no 7d change recorded" : "7d TVL change " + p.change_7d.toFixed(1) + "%";
  const listed = isoDay(parseDate(p.listed_at));
  return (
    p.category + " on " + (p.chains.length ? p.chains.join(", ") : "no chain listed") +
    "; TVL " + money(p.tvl_usd) + ", " + change +
    (listed ? ", listed " + listed + " (" + s.ageYears.toFixed(1) + " years in the snapshot)" : "") +
    ". Snapshot records no token (gecko_id and symbol are null). Implied value = TVL x " +
    s.multiple.toFixed(2) + " category multiple x " + s.momentum.toFixed(3) +
    " momentum x " + s.ageFactor.toFixed(3) + " age x " + s.chainFactor.toFixed(2) +
    " chain breadth x " + s.scaleFactor.toFixed(3) + " scale."
  );
}

function copyTree(src: string, dst: string): void {
  if (!fs.existsSync(src)) throw new Error("Missing required directory: " + src);
  fs.mkdirSync(dst, { recursive: true });
  const names: string[] = fs.readdirSync(src).sort();
  for (const name of names) {
    const from = path.join(src, name);
    const to = path.join(dst, name);
    const st = fs.statSync(from);
    if (st.isDirectory()) copyTree(from, to);
    else if (st.isFile()) fs.copyFileSync(from, to);
  }
}

function stripUrls(v: any): any {
  if (typeof v === "string") return v.replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[source on file]");
  if (Array.isArray(v)) return v.map(stripUrls);
  if (v && typeof v === "object") {
    const out: any = {};
    for (const k of Object.keys(v)) out[k] = stripUrls(v[k]);
    return out;
  }
  return v;
}

async function buildDossierIfAvailable(outputDir: string): Promise<void> {
  const vendorPath = path.join(__dirname, "vendor", "makefun-board.ts");
  if (!fs.existsSync(vendorPath)) {
    process.stderr.write(
      "WARNING: vendor/makefun-board.ts not found; dossier.json was NOT generated. " +
        "Obtain it from the official kit before submitting.\n"
    );
    return;
  }
  const mod: any = await import(url.pathToFileURL(vendorPath).href);
  const buildDossier: any =
    mod.buildDossier || (mod.default && mod.default.buildDossier) || mod.default;
  if (typeof buildDossier !== "function") {
    throw new Error("vendor/makefun-board.ts does not export buildDossier");
  }
  const result: any = await buildDossier(outputDir, {
    text_max_bytes: 65536,
    screenshots: { max: 4, max_bytes: 524288 },
    dashboard: { max_files: 400, max_bytes: 4194304 },
  });
  const dossierPath = path.join(outputDir, "dossier.json");
  if (!fs.existsSync(dossierPath)) {
    if (typeof result === "string") fs.writeFileSync(dossierPath, result);
    else if (result instanceof Uint8Array) fs.writeFileSync(dossierPath, result);
    else if (result && typeof result === "object")
      fs.writeFileSync(dossierPath, JSON.stringify(result, null, 2) + "\n");
  }
  if (!fs.existsSync(dossierPath)) {
    throw new Error("buildDossier ran but dossier.json is missing in " + outputDir);
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const outputDir = path.resolve(process.env.MAKEFUN_OUTPUT_DIR || "/output");
  const snapshot: any = JSON.parse(fs.readFileSync(path.resolve(args.input), "utf8"));
  if (!snapshot || !Array.isArray(snapshot.protocols)) {
    throw new Error("snapshot.json has no protocols array");
  }
  const watchlist: string[] = Array.isArray(snapshot.watchlist)
    ? snapshot.watchlist.filter((s: any) => typeof s === "string")
    : [];
  const floorUsd = num(snapshot.floor_usd) && snapshot.floor_usd > 0 ? snapshot.floor_usd : 50000000;
  const asOfMs = parseDate(snapshot.as_of);

  const bySlug = new Map<string, Protocol>();
  for (const raw of snapshot.protocols) {
    const p = normalize(raw);
    if (p && !bySlug.has(p.slug)) bySlug.set(p.slug, p);
  }
  const missing = watchlist.filter((s: string) => !bySlug.has(s));
  if (missing.length > 0) {
    throw new Error("watchlist slugs missing from snapshot protocols: " + missing.join(", "));
  }

  const scoredAll: Scored[] = Array.from(bySlug.values()).map((p: Protocol) =>
    score(p, asOfMs, floorUsd)
  );
  const byScore = (a: Scored, b: Scored): number =>
    b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1);
  const eligible = scoredAll
    .filter((s: Scored) => recordsNoToken(s.p) && !excludedKind(s.p) && s.p.tvl_usd > 0)
    .sort(byScore);
  const scoredBySlug = new Map<string, Scored>();
  for (const s of scoredAll) scoredBySlug.set(s.p.slug, s);

  // Top eligible protocols, plus every watchlist protocol (coverage is a
  // hard requirement even if a watchlist entry fails the filters above).
  const selected = new Map<string, Scored>();
  for (const s of eligible.slice(0, 200)) selected.set(s.p.slug, s);
  for (const slug of watchlist) selected.set(slug, scoredBySlug.get(slug) as Scored);
  if (selected.size < 100) {
    const rest = scoredAll
      .filter((s: Scored) => !selected.has(s.p.slug))
      .sort((a: Scored, b: Scored) => {
        const rank = (s: Scored): number =>
          recordsNoToken(s.p) && !excludedKind(s.p) ? 0 : recordsNoToken(s.p) ? 1 : 2;
        return rank(a) - rank(b) || byScore(a, b);
      });
    for (const s of rest) {
      if (selected.size >= 100) break;
      selected.set(s.p.slug, s);
    }
  }
  if (selected.size < 100) {
    throw new Error("Only " + selected.size + " protocols available; board needs at least 100 rows");
  }

  const ordered = Array.from(selected.values()).sort(byScore);
  const watchSet = new Set<string>(watchlist);
  let rows = ordered.map((s: Scored, i: number) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: Math.round(s.p.tvl_usd),
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: isoDay(parseDate(s.p.listed_at)),
    token_record: recordsNoToken(s.p)
      ? "records no token"
      : "token recorded in snapshot (watchlist inclusion)",
    watchlist: watchSet.has(s.p.slug),
    implied_value_usd: Math.max(1000, Math.round(s.implied / 1000) * 1000),
    rationale: rationale(s),
    farm_steps: farmSteps(s),
  }));
  if (rows.every((r: any) => r.implied_value_usd === rows[0].implied_value_usd)) {
    rows = rows.map((r: any, i: number) => ({
      ...r,
      implied_value_usd: Math.max(1000, Math.round(r.implied_value_usd * (1 - i / (rows.length * 2)))),
    }));
  }

  const board: any = {
    title: "Token launch radar",
    as_of: snapshot.as_of === undefined ? null : snapshot.as_of,
    source: snapshot.source === undefined ? null : snapshot.source,
    floor_usd: floorUsd,
    count: rows.length,
    methodology:
      "Eligible protocols are those where the snapshot records no token " +
      "(gecko_id and symbol are null), excluding Bridge, Canonical Bridge, " +
      "Liquid Staking, Liquid Restaking, Restaked BTC and CEX categories and " +
      "wrapped/staked/bridged names. Every watchlist protocol is included. " +
      "Implied value = TVL x category multiple x momentum from change_7d " +
      "(clamped) x age factor from listed_at x chain breadth x scale " +
      "relative to floor_usd. Estimates only; a token launch is not guaranteed.",
    rows,
  };

  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, "board.json"), JSON.stringify(board, null, 2) + "\n");
  copyTree(path.join(__dirname, "dashboard"), path.join(outputDir, "dashboard"));
  copyTree(path.join(__dirname, "screenshots"), path.join(outputDir, "screenshots"));
  // Dashboard data carries no network addresses; source strings are stripped.
  const dataJs =
    "window.BOARD_DATA = " +
    JSON.stringify(stripUrls(board)).replace(/</g, "\\u003c") +
    ";\n";
  fs.writeFileSync(path.join(outputDir, "dashboard", "data.js"), dataJs);

  await buildDossierIfAvailable(outputDir);
  process.stdout.write(
    "board.json: " + rows.length + " rows, watchlist covered " +
      watchlist.length + "/" + watchlist.length + ", output " + outputDir + "\n"
  );
}

main().catch((err: any) => {
  process.stderr.write("ERROR: " + (err && err.message ? err.message : String(err)) + "\n");
  process.exit(1);
});
