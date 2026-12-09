"use client";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

type PageStat = { path: string; seconds: number };
const MIN_SECONDS = 3;

function add(list: PageStat[], path: string, sec: number) {
  if (sec <= 0) return;
  const found = list.find((p) => p.path === path);
  if (found) found.seconds += sec;
  else list.push({ path, seconds: sec });
}

export function Tracker() {
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  const pages = useRef<PageStat[]>([]);
  const tick = useRef<number | null>(null);
  const enabled = useRef(false);
  const refHost = useRef("");

  useEffect(() => {
    // Tes propres visites : ouvre une fois ton site avec ?ignore=1 sur chaque appareil
    try {
      const q = new URLSearchParams(window.location.search);
      if (q.get("ignore") === "1") localStorage.setItem("hh-ignore", "1");
      if (q.get("ignore") === "0") localStorage.removeItem("hh-ignore");
      if (localStorage.getItem("hh-ignore") === "1") return;
    } catch {
      /* ignore */
    }

    // On respecte Do Not Track et Global Privacy Control
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (nav.doNotTrack === "1" || nav.globalPrivacyControl) return;
    if (["localhost", "127.0.0.1"].includes(window.location.hostname)) return;

    enabled.current = true;
    try {
      const h = document.referrer ? new URL(document.referrer).hostname : "";
      refHost.current = h && h !== window.location.hostname ? h : "";
    } catch {
      /* ignore */
    }
    tick.current = document.visibilityState === "visible" ? Date.now() : null;

    const flush = () => {
      const now = Date.now();
      if (tick.current !== null) {
        add(pages.current, pathRef.current, (now - tick.current) / 1000);
        tick.current = now;
      }
      const total = pages.current.reduce((s, p) => s + p.seconds, 0);
      if (total < MIN_SECONDS) return;

      const payload = {
        pages: pages.current.map((p) => ({ path: p.path, seconds: Math.round(p.seconds) })),
        ref: refHost.current,
        device: window.innerWidth < 768 ? "mobile" : "desktop",
        lang: navigator.language,
      };
      navigator.sendBeacon("/api/visit", new Blob([JSON.stringify(payload)], { type: "application/json" }));
      pages.current = [];
      refHost.current = "";
    };

    const onVis = () => {
      if (document.visibilityState === "hidden") {
        flush();
        tick.current = null;
      } else {
        tick.current = Date.now();
      }
    };

    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", flush);
    };
  }, []);

  // Changement de page : on arrête le chrono de la page précédente
  useEffect(() => {
    if (!enabled.current) {
      pathRef.current = pathname;
      return;
    }
    if (pathRef.current !== pathname) {
      if (tick.current !== null) {
        const now = Date.now();
        add(pages.current, pathRef.current, (now - tick.current) / 1000);
        tick.current = now;
      }
      pathRef.current = pathname;
    }
  }, [pathname]);

  return null;
}
