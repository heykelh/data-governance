const last = new Map<string, number>();

export function trackingAllowed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (localStorage.getItem("hh-ignore") === "1") return false;
  } catch {
    /* ignore */
  }
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (nav.doNotTrack === "1" || nav.globalPrivacyControl) return false;
  if (["localhost", "127.0.0.1"].includes(window.location.hostname)) return false;
  return true;
}

export function trackClick(title: string, cat: string) {
  if (!trackingAllowed()) return;

  const now = Date.now();
  if (now - (last.get(title) ?? 0) < 5000) return;
  last.set(title, now);

  const payload = {
    title,
    cat,
    device: window.innerWidth < 768 ? "mobile" : "desktop",
    lang: navigator.language,
  };

  try {
    navigator.sendBeacon("/api/click", new Blob([JSON.stringify(payload)], { type: "application/json" }));
  } catch {
    /* on ne bloque jamais le visiteur */
  }
}
