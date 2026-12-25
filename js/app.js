// Hauptdatei & SPA-Router für Barservice (natives ES-Modul, ohne Build-Schritt)
import { auth, rpc, select, update } from "./supabase.js";
import { STORAGE_KEYS } from "./config.js";
import {
  escapeHtml,
  formatErrorMessage,
  playNotificationSound,
  showBrowserNotification,
} from "./utils.js";
import { renderLoginPage } from "./pages/login.js";
import { renderSelectEventPage } from "./pages/select-event.js";
import { renderWaiterPage } from "./pages/waiter.js";
import { renderBarPage } from "./pages/bar.js";
import { renderAdminPage } from "./pages/admin.js";
import { renderEventsPage } from "./pages/events.js";
import { renderEventDetailPage } from "./pages/event-detail.js";
import { renderSelfServicePage } from "./pages/selfservice.js";
import { renderTvLoginPage, renderTvDisplayPage } from "./pages/tv.js";

const rootEl = document.getElementById("root");

const state = {
  session: auth.getSession(),
  profile: null,
  profileError: null,
  events: [],
  eventsError: null,
  currentEvent: null,
  eventRole: null,
  initializing: true,
  notifications: [],
};

let pageCleanup = null;
let notifyTimer = null;
let seenNotifyIds = new Set();

function readStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // optional
  }
}

function navigate(path, { replace = false } = {}) {
  const target = path.startsWith("/") ? path : `/${path}`;
  if (replace) window.history.replaceState({}, "", target);
  else if (window.location.pathname !== target) window.history.pushState({}, "", target);
  renderCurrentRoute();
}

function parseRoute(pathname) {
  const clean = pathname.replace(/\/+$/, "") || "/";
  if (clean === "/") return { name: "root", params: {} };
  if (clean === "/login") return { name: "login", params: {} };
  if (clean === "/select-event") return { name: "select-event", params: {} };
  if (clean === "/kellner") return { name: "kellner", params: {} };
  if (clean === "/dashboard") return { name: "dashboard", params: {} };
  if (clean === "/admin") return { name: "admin", params: {} };
  if (clean === "/events") return { name: "events", params: {} };
  if (clean === "/tv") return { name: "tv", params: {} };
  if (clean === "/tv/display") return { name: "tv-display", params: {} };

  const eventMatch = clean.match(/^\/events\/([^/]+)$/);
  if (eventMatch) return { name: "event-detail", params: { id: decodeURIComponent(eventMatch[1]) } };

  const orderMatch = clean.match(/^\/order\/([^/]+)$/);
  if (orderMatch) return { name: "order", params: { token: decodeURIComponent(orderMatch[1]) } };

  return { name: "not-found", params: {} };
}

async function loadProfileAndEvents() {
  state.profileError = null;
  state.eventsError = null;

  if (!state.session) {
    state.profile = null;
    state.events = [];
    state.currentEvent = null;
    state.eventRole = null;
    return;
  }

  // Profil synchronisieren (RPC legt fehlende Profile an)
  const rec = await rpc("reconcile_profiles");
  if (rec.error) {
    // Fallback auf direkten Select für den Fall, dass RPC nur Admins erlaubt ist
    const userId = state.session.user?.id;
    if (userId) {
      const prof = await select("profiles", {
        filters: { id: `eq.${userId}` },
        single: true,
      });
      if (prof.error) {
        state.profileError = formatErrorMessage(
          prof.error.message,
          "Profil konnte nicht geladen werden."
        );
      } else {
        state.profile = prof.data;
      }
    }
  } else if (Array.isArray(rec.data)) {
    const userId = state.session.user?.id;
    state.profile = rec.data.find((p) => p.id === userId) ?? rec.data[0] ?? null;
  } else if (rec.data) {
    state.profile = rec.data;
  }

  if (!state.profile && state.session.user?.id) {
    const prof = await select("profiles", {
      filters: { id: `eq.${state.session.user.id}` },
      single: true,
    });
    if (!prof.error && prof.data) state.profile = prof.data;
  }

  await refreshEvents();
}

async function refreshEvents() {
  if (!state.session) {
    state.events = [];
    state.currentEvent = null;
    state.eventRole = null;
    return;
  }

  const { data, error } = await rpc("list_my_events");
  if (error) {
    state.eventsError = formatErrorMessage(error.message, "Events konnten nicht geladen werden.");
    return;
  }

  state.events = Array.isArray(data) ? data : data?.events ?? [];
  state.eventsError = null;

  const savedEventId = readStorage(STORAGE_KEYS.eventId);
  const savedRole = readStorage(STORAGE_KEYS.eventRole);
  const found = savedEventId ? state.events.find((ev) => ev.id === savedEventId) : null;

  if (found) {
    state.currentEvent = found;
    state.eventRole = savedRole || found.my_role || state.profile?.default_view || "kellner";
  } else if (state.currentEvent) {
    const updated = state.events.find((ev) => ev.id === state.currentEvent.id);
    if (updated) {
      state.currentEvent = updated;
    } else {
      state.currentEvent = null;
      state.eventRole = null;
      writeStorage(STORAGE_KEYS.eventId, null);
      writeStorage(STORAGE_KEYS.eventRole, null);
    }
  }
}

async function selectEvent(eventId, role) {
  const target = state.events.find((ev) => ev.id === eventId);
  const chosenRole = role === "barkeeper" ? "barkeeper" : "kellner";

  const { error } = await rpc("set_event_role", {
    p_event_id: eventId,
    p_role: chosenRole,
  });
  if (error) {
    throw new Error(formatErrorMessage(error.message, "Event konnte nicht geöffnet werden."));
  }

  state.currentEvent = target ?? { id: eventId, name: "Event" };
  state.eventRole = chosenRole;
  writeStorage(STORAGE_KEYS.eventId, eventId);
  writeStorage(STORAGE_KEYS.eventRole, chosenRole);
  startNotificationPolling();
}

async function joinEventByCode(code) {
  const { data, error } = await rpc("join_event", { p_join_code: code });
  if (error) {
    throw new Error(formatErrorMessage(error.message, "Beitritt fehlgeschlagen."));
  }

  await refreshEvents();
  const joinedId = data?.event_id ?? data?.id ?? (Array.isArray(data) ? data[0]?.event_id : null);
  const role = data?.role ?? state.profile?.default_view ?? "kellner";
  if (joinedId) {
    await selectEvent(joinedId, role);
  }
  return { eventId: joinedId, role };
}

async function signOut() {
  stopNotificationPolling();
  await auth.signOut();
  state.session = null;
  state.profile = null;
  state.events = [];
  state.currentEvent = null;
  state.eventRole = null;
  state.notifications = [];
  writeStorage(STORAGE_KEYS.eventId, null);
  writeStorage(STORAGE_KEYS.eventRole, null);
  navigate("/login", { replace: true });
}

function renderNotifications() {
  let stack = document.querySelector(".notify-stack");
  if (state.notifications.length === 0) {
    if (stack) stack.remove();
    return;
  }
  if (!stack) {
    stack = document.createElement("div");
    stack.className = "notify-stack";
    document.body.appendChild(stack);
  }

  stack.innerHTML = state.notifications
    .map(
      (n) => `
      <div class="notify-card" role="status">
        <div>
          <div class="notify-title">${escapeHtml(n.title || "Abholung bereit")}</div>
          <div class="notify-text">${escapeHtml(n.message || "Eine Bestellung ist fertig.")}</div>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-dismiss-notify="${escapeHtml(
          n.id
        )}">OK</button>
      </div>
    `
    )
    .join("");

  stack.querySelectorAll("[data-dismiss-notify]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const id = btn.dataset.dismissNotify;
      state.notifications = state.notifications.filter((n) => n.id !== id);
      renderNotifications();
      await update("event_notifications", { id: `eq.${id}` }, { read_at: new Date().toISOString() });
    })
  );
}

async function pollNotifications() {
  if (!state.session || !state.currentEvent) return;
  const { data, error } = await select("event_notifications", {
    filters: {
      event_id: `eq.${state.currentEvent.id}`,
      read_at: "is.null",
    },
    order: "created_at.desc",
    limit: 5,
  });
  if (error || !Array.isArray(data)) return;

  let hasNew = false;
  data.forEach((n) => {
    if (!seenNotifyIds.has(n.id)) {
      seenNotifyIds.add(n.id);
      hasNew = true;
      showBrowserNotification(n.title || "Abholung bereit", n.message || "Bestellung ist fertig.");
    }
  });
  if (hasNew) playNotificationSound();

  state.notifications = data;
  renderNotifications();
}

function startNotificationPolling() {
  stopNotificationPolling();
  if (!state.session || !state.currentEvent) return;
  pollNotifications();
  notifyTimer = window.setInterval(pollNotifications, 8000);
}

function stopNotificationPolling() {
  if (notifyTimer) {
    window.clearInterval(notifyTimer);
    notifyTimer = null;
  }
}

function buildContext() {
  return {
    get session() {
      return state.session;
    },
    get profile() {
      return state.profile;
    },
    get profileError() {
      return state.profileError;
    },
    get events() {
      return state.events;
    },
    get eventsError() {
      return state.eventsError;
    },
    get currentEvent() {
      return state.currentEvent;
    },
    get eventRole() {
      return state.eventRole;
    },
    navigate,
    refreshEvents,
    selectEvent,
    joinEventByCode,
    signOut,
  };
}

function renderShell(routeName) {
  const isAdmin = state.profile?.role === "admin";
  const isEditor = state.profile?.role === "drinks_editor";
  const hasEvent = Boolean(state.currentEvent);
  const displayName = state.profile?.name || state.session?.user?.email || "";

  const links = [];
  if (hasEvent) {
    links.push({ href: "/kellner", label: "Kellner", active: routeName === "kellner" });
    links.push({ href: "/dashboard", label: "Bar", active: routeName === "dashboard" });
  } else {
    links.push({
      href: "/select-event",
      label: "Event wählen",
      active: routeName === "select-event",
    });
  }
  if (isAdmin) {
    links.push({
      href: "/events",
      label: "Events",
      active: routeName === "events" || routeName === "event-detail",
    });
  }
  if (isAdmin || isEditor) {
    links.push({
      href: "/admin",
      label: isAdmin ? "Admin" : "Getränke",
      active: routeName === "admin",
    });
  }

  rootEl.innerHTML = `
    <div class="app-shell">
      <header class="topbar">
        <a href="/select-event" class="topbar-brand" data-nav>Barservice</a>
        <nav class="topbar-nav" aria-label="Hauptnavigation">
          ${links
            .map(
              (link) =>
                `<a href="${link.href}" class="nav-link ${link.active ? "active" : ""}" data-nav>${escapeHtml(
                  link.label
                )}</a>`
            )
            .join("")}
        </nav>
        <div class="topbar-right">
          ${displayName ? `<span class="topbar-user">${escapeHtml(displayName)}</span>` : ""}
          <button type="button" class="btn btn-ghost btn-sm" data-topbar-signout>Abmelden</button>
        </div>
      </header>
      ${
        hasEvent
          ? `<div class="mobile-event-bar">
              <span>${escapeHtml(state.currentEvent.name)}</span>
              <a href="/select-event" class="btn btn-ghost btn-sm" data-nav>Event wechseln</a>
            </div>`
          : ""
      }
      <main class="app-main" id="app-main"></main>
    </div>
  `;

  rootEl.querySelector("[data-topbar-signout]").addEventListener("click", () => signOut());
  return document.getElementById("app-main");
}

function renderCurrentRoute() {
  if (typeof pageCleanup === "function") {
    pageCleanup();
    pageCleanup = null;
  }

  if (state.initializing) {
    rootEl.innerHTML = `<div class="page-loading">Startet Barservice …</div>`;
    return;
  }

  const route = parseRoute(window.location.pathname);
  const ctx = buildContext();

  // Öffentliche Routen ohne Login-Zwang
  if (route.name === "order") {
    rootEl.innerHTML = `<main id="app-main"></main>`;
    pageCleanup = renderSelfServicePage(document.getElementById("app-main"), ctx, route.params) ?? null;
    return;
  }
  if (route.name === "tv") {
    rootEl.innerHTML = `<main id="app-main"></main>`;
    pageCleanup = renderTvLoginPage(document.getElementById("app-main"), ctx) ?? null;
    return;
  }
  if (route.name === "tv-display") {
    rootEl.innerHTML = `<main id="app-main"></main>`;
    pageCleanup = renderTvDisplayPage(document.getElementById("app-main"), ctx) ?? null;
    return;
  }

  // Auth-Guard für interne Seiten
  if (!state.session) {
    if (route.name !== "login") {
      window.history.replaceState({}, "", "/login");
    }
    rootEl.innerHTML = `<main id="app-main"></main>`;
    pageCleanup = renderLoginPage(document.getElementById("app-main"), ctx) ?? null;
    return;
  }

  if (route.name === "login" || route.name === "root") {
    const dest = state.currentEvent
      ? state.eventRole === "barkeeper"
        ? "/dashboard"
        : "/kellner"
      : "/select-event";
    window.history.replaceState({}, "", dest);
    renderCurrentRoute();
    return;
  }

  const isAdmin = state.profile?.role === "admin";
  const isEditor = state.profile?.role === "drinks_editor";

  if ((route.name === "events" || route.name === "event-detail") && !isAdmin) {
    window.history.replaceState({}, "", "/select-event");
    renderCurrentRoute();
    return;
  }

  if (route.name === "admin" && !isAdmin && !isEditor) {
    window.history.replaceState({}, "", "/select-event");
    renderCurrentRoute();
    return;
  }

  if ((route.name === "kellner" || route.name === "dashboard") && !state.currentEvent) {
    window.history.replaceState({}, "", "/select-event");
    renderCurrentRoute();
    return;
  }

  const mainEl = renderShell(route.name);

  switch (route.name) {
    case "select-event":
      pageCleanup = renderSelectEventPage(mainEl, ctx) ?? null;
      break;
    case "kellner":
      pageCleanup = renderWaiterPage(mainEl, ctx) ?? null;
      break;
    case "dashboard":
      pageCleanup = renderBarPage(mainEl, ctx) ?? null;
      break;
    case "admin":
      pageCleanup = renderAdminPage(mainEl, ctx) ?? null;
      break;
    case "events":
      pageCleanup = renderEventsPage(mainEl, ctx) ?? null;
      break;
    case "event-detail":
      pageCleanup = renderEventDetailPage(mainEl, ctx, route.params) ?? null;
      break;
    default:
      mainEl.innerHTML = `
        <div class="page">
          <h1 class="page-title">Seite nicht gefunden</h1>
          <p class="page-subtitle">Dieser Pfad existiert nicht.</p>
          <a href="/select-event" class="btn btn-primary" data-nav>Zur Übersicht</a>
        </div>
      `;
  }
}

// Delegierte SPA-Navigation für alle [data-nav] Links
document.addEventListener("click", (e) => {
  const link = e.target.closest("a[data-nav]");
  if (!link) return;
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  const href = link.getAttribute("href");
  if (!href || !href.startsWith("/")) return;
  e.preventDefault();
  navigate(href);
});

window.addEventListener("popstate", () => renderCurrentRoute());

auth.onAuthStateChange(async (event, session) => {
  state.session = session;
  if (event === "SIGNED_IN") {
    state.initializing = true;
    renderCurrentRoute();
    await loadProfileAndEvents();
    state.initializing = false;
    startNotificationPolling();
    renderCurrentRoute();
  } else if (event === "SIGNED_OUT") {
    stopNotificationPolling();
    state.profile = null;
    state.events = [];
    state.currentEvent = null;
    state.eventRole = null;
    renderCurrentRoute();
  }
});

(async () => {
  if (state.session) {
    await loadProfileAndEvents();
    startNotificationPolling();
  }
  state.initializing = false;
  renderCurrentRoute();
})();
