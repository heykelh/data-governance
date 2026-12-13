import { NextRequest, NextResponse } from "next/server";
import { CATEGORIES } from "@/data/cluster";

const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|vercel|curl|wget|python|go-http|facebookexternalhit|whatsapp|telegram/i;

// Limiteur simple en mémoire (protège contre un flood de notifications)
const stamps: number[] = [];
function allowed() {
  const now = Date.now();
  while (stamps.length && now - stamps[0] > 3_600_000) stamps.shift();
  if (stamps.length >= 120) return false;
  stamps.push(now);
  return true;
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

  let body: { title?: unknown; cat?: unknown; device?: unknown; lang?: unknown };
  try {
    body = JSON.parse(await req.text());
  } catch {
    return new NextResponse(null, { status: 400 });
  }

  // Le contenu de la notification vient de cluster.ts, jamais du client
  const cat = CATEGORIES.find((c) => c.id === body.cat);
  const proj = cat?.projects.find((p) => p.title === body.title);
  if (!cat || !proj) return new NextResponse(null, { status: 400 });

  let target = `${proj.href} (page du site)`;
  if (!proj.internal) {
    try {
      target = new URL(proj.href).host;
    } catch {
      target = proj.href;
    }
  }

  const code = (req.headers.get("x-vercel-ip-country") ?? "").toUpperCase();
  const city = decode(req.headers.get("x-vercel-ip-city"));
  const region = decode(req.headers.get("x-vercel-ip-country-region"));
  const country = code ? countryName(code) : "Inconnu";
  const place = city ? `${city}, ${country}` : country;
  const device = str(body.device, 10);
  const lang = str(body.lang, 10);

  const lines = [
    `👆 A ouvert « ${proj.title} »`,
    `🗂 Domaine : ${cat.label}`,
    `🔗 ${target}`,
    `📍 ${flag(code)} ${place}${region && city ? ` (${region})` : ""}`,
    `📱 ${device || "?"}${lang ? ` · ${lang}` : ""}`,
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
        title: `Clic ${flag(code)} ${city || country} : ${proj.title}`,
        message: lines.join("\n"),
        tags: ["point_up"],
        priority: 4,
      }),
    });
  } catch {
    /* on ne bloque jamais le visiteur */
  }

  return empty();
}
