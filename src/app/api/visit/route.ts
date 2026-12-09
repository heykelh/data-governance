import { NextRequest, NextResponse } from "next/server";

const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|vercel|curl|wget|python|go-http|facebookexternalhit|whatsapp|telegram/i;

const LABELS: Record<string, string> = {
  "/": "Accueil",
  "/a-propos": "À propos",
  "/projets": "Projets",
  "/case-studies": "Case Studies",
  "/ressources": "Ressources",
  "/contact": "Contact",
  "/rgpd": "Module RGPD",
  "/audit-maturite": "Module Audit maturité",
  "/eu-ai-act": "Module EU AI Act",
  "/solvency-ii": "Module Solvency II",
  "/data-mesh": "Module Data Mesh",
};

type Page = { path: string; seconds: number };

// Limiteur simple en mémoire (protège contre un flood de notifications)
const stamps: number[] = [];
function allowed() {
  const now = Date.now();
  while (stamps.length && now - stamps[0] > 3_600_000) stamps.shift();
  if (stamps.length >= 60) return false;
  stamps.push(now);
  return true;
}

function fmt(s: number) {
  const t = Math.round(s);
  if (t < 60) return `${t} s`;
  return `${Math.floor(t / 60)} min ${String(t % 60).padStart(2, "0")} s`;
}

function flag(code: string) {
  if (!/^[A-Z]{2}$/.test(code)) return "🌍";
  return String.fromCodePoint(...[...code].map((c) => 127397 + c.charCodeAt(0)));
}

function countryName(code: string) {
  try {
    return new Intl.DisplayNames(["fr"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function decode(v: string | null) {
  if (!v) return "";
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

function cleanPages(input: unknown): Page[] {
  if (!Array.isArray(input)) return [];
  const out: Page[] = [];
  for (const item of input.slice(0, 20)) {
    if (!item || typeof item !== "object") continue;
    const { path, seconds } = item as { path?: unknown; seconds?: unknown };
    if (typeof path !== "string" || !path.startsWith("/")) continue;
    const s = Number(seconds);
    if (!Number.isFinite(s)) continue;
    out.push({ path: path.split("?")[0].slice(0, 60), seconds: Math.min(Math.max(s, 0), 3600) });
  }
  return out;
}

export async function POST(req: NextRequest) {
  const topic = process.env.NTFY_TOPIC;
  const empty = () => new NextResponse(null, { status: 204 });
  if (!topic) return empty();

  const ua = req.headers.get("user-agent") ?? "";
  if (!ua || BOT.test(ua)) return empty();

  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (origin && host) {
    try {
      if (new URL(origin).host !== host) return new NextResponse(null, { status: 403 });
    } catch {
      return new NextResponse(null, { status: 403 });
    }
  }

  if (!allowed()) return new NextResponse(null, { status: 429 });

  let body: { pages?: unknown; ref?: unknown; device?: unknown; lang?: unknown };
  try {
    body = JSON.parse(await req.text());
  } catch {
    return new NextResponse(null, { status: 400 });
  }

  const pages = cleanPages(body.pages);
  if (!pages.length) return empty();
  const total = pages.reduce((s, p) => s + p.seconds, 0);

  const code = (req.headers.get("x-vercel-ip-country") ?? "").toUpperCase();
  const city = decode(req.headers.get("x-vercel-ip-city"));
  const region = decode(req.headers.get("x-vercel-ip-country-region"));
  const country = code ? countryName(code) : "Inconnu";
  const place = city ? `${city}, ${country}` : country;

  const ref = str(body.ref, 60);
  const device = str(body.device, 10);
  const lang = str(body.lang, 10);

  const lines = [
    `📍 ${flag(code)} ${place}${region && city ? ` (${region})` : ""}`,
    `📱 ${device || "?"}${lang ? ` · ${lang}` : ""}`,
    ref ? `🔗 depuis ${ref}` : "🔗 accès direct",
    "",
    "Pages vues :",
    ...pages.map((p) => `• ${LABELS[p.path] ?? p.path} : ${fmt(p.seconds)}`),
  ];

  const base = process.env.NTFY_URL ?? "https://ntfy.sh";
  try {
    await fetch(base, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(process.env.NTFY_TOKEN ? { Authorization: `Bearer ${process.env.NTFY_TOKEN}` } : {}),
      },
      body: JSON.stringify({
        topic,
        title: `Visite ${flag(code)} ${city || country} · ${fmt(total)}`,
        message: lines.join("\n"),
        tags: ["eyes"],
        priority: 3,
      }),
    });
  } catch {
    /* on ne bloque jamais le visiteur */
  }

  return empty();
}
