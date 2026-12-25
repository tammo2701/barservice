// Allgemeine Hilfsfunktionen (XSS-sicheres Escaping, Datum, Sortierung, Audio)

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatErrorMessage(message, fallback) {
  const text = (message ?? "").trim();
  if (!text) return fallback;
  if (/jwt|not authenticated|nicht angemeldet/i.test(text)) return "Bitte erneut anmelden.";
  if (/ungültiger event-code/i.test(text)) return "Dieser Event-Code ist ungültig.";
  if (/event-code ungültig|widerrufen/i.test(text)) {
    return "Dieser Event-Code ist ungültig oder wurde zurückgezogen.";
  }
  if (/ungültiger tv-code|abgelaufen/i.test(text)) {
    return "Dieser TV-Code ist ungültig oder wurde zurückgezogen.";
  }
  if (/tv-zugang/i.test(text)) return "Der TV-Zugang für dieses Event ist deaktiviert.";
  if (/kein zugriff/i.test(text)) return "Kein Zugriff auf dieses Event.";
  if (/kein event-kontext/i.test(text)) return "Bitte zuerst ein Event auswählen.";
  if (/keine berechtigung/i.test(text)) return "Keine Berechtigung für diese Aktion.";
  if (/ungültiger statusübergang/i.test(text)) return "Dieser Statuswechsel ist nicht erlaubt.";
  if (/Failed to fetch|NetworkError|fetch/i.test(text)) {
    return "Keine Verbindung. Prüfe dein Netz und versuche es erneut.";
  }
  return text;
}

export function startOfDay(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function parseDateOnly(dateStr) {
  return new Date(`${dateStr}T00:00:00`);
}

export function formatEventDate(
  dateStr,
  options = { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" }
) {
  return parseDateOnly(dateStr).toLocaleDateString("de-DE", options);
}

export function formatShortDate(isoString) {
  return new Date(isoString).toLocaleDateString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function isPastDate(dateStr, reference = new Date()) {
  return parseDateOnly(dateStr).getTime() < startOfDay(reference).getTime();
}

export function getTodayIsoDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatRelativeAge(isoString) {
  const minutes = Math.max(1, Math.floor((Date.now() - new Date(isoString).getTime()) / 60000));
  if (minutes < 60) return `vor ${minutes} Min.`;
  return `vor ${Math.floor(minutes / 60)} Std. ${minutes % 60} Min.`;
}

export function formatEventName(name) {
  const trimmed = (name ?? "").trim();
  if (!trimmed || ["-", "–", "—"].includes(trimmed)) return "Unbenanntes Event";
  return trimmed;
}

const TABLE_SPLIT_RE = /^(.*?)(\d+)(.*)$/;

function tableSortKey(name) {
  const trimmed = name.trim();
  const match = trimmed.match(TABLE_SPLIT_RE);
  if (match) {
    return [`${match[1].toLowerCase()}${match[3].toLowerCase()}`, Number(match[2]), trimmed];
  }
  return [trimmed.toLowerCase(), Infinity, trimmed];
}

export function compareTableNames(a, b) {
  const ka = tableSortKey(a);
  const kb = tableSortKey(b);
  if (ka[0] !== kb[0]) return ka[0] < kb[0] ? -1 : 1;
  if (ka[1] !== kb[1]) return ka[1] < kb[1] ? -1 : 1;
  return ka[2].localeCompare(kb[2], "de");
}

export function generateId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function getHomePathForRole(profile, eventRole) {
  const view = eventRole ?? profile?.default_view;
  return view === "barkeeper" ? "/dashboard" : "/kellner";
}

export function buildOrderUrl(qrToken) {
  return `${window.location.origin}/order/${qrToken}`;
}

export function playNotificationSound() {
  try {
    const AudioCtx = window.AudioContext ?? window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.4);
    osc.onended = () => ctx.close().catch(() => {});
  } catch {
    // Audio optional
  }
}

export function showBrowserNotification(title, body) {
  if ("Notification" in window && Notification.permission === "granted") {
    try {
      new Notification(title, { body, tag: `barservice-${title}` });
    } catch {
      // Benachrichtigung optional
    }
  }
}

export function mergeOrder(list, updated) {
  const idx = list.findIndex((item) => item.id === updated.id);
  if (idx === -1) return [updated, ...list];
  const copy = list.slice();
  copy[idx] = updated;
  return copy;
}

export function removeOrderById(list, id) {
  return list.filter((item) => item.id !== id);
}
