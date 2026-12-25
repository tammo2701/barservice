// Leichtgewichtiger, lesbarer Supabase-Client ohne Build-Schritt / npm.
// Unterstützt Auth (SignIn, SignUp, SignOut, Token-Refresh), REST-Queries,
// RPC-Aufrufe und Live-Polling für Realtime-Ansichten.
import { SUPABASE_URL, SUPABASE_ANON_KEY, STORAGE_KEYS } from "./config.js";

function readStoredSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.authSession);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function saveSession(session) {
  try {
    if (session) localStorage.setItem(STORAGE_KEYS.authSession, JSON.stringify(session));
    else localStorage.removeItem(STORAGE_KEYS.authSession);
  } catch {
    // localStorage optional
  }
}

let currentSession = readStoredSession();
const authListeners = new Set();

function notifyAuth(event, session) {
  authListeners.forEach((fn) => {
    try {
      fn(event, session);
    } catch {
      // Listener-Fehler isolieren
    }
  });
}

async function ensureFreshToken() {
  if (!currentSession) return null;
  const expiresAtMs = (currentSession.expires_at ?? 0) * 1000;
  if (expiresAtMs && Date.now() < expiresAtMs - 30_000) {
    return currentSession.access_token;
  }
  if (!currentSession.refresh_token) return currentSession.access_token;

  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ refresh_token: currentSession.refresh_token }),
    });
    if (!res.ok) {
      currentSession = null;
      saveSession(null);
      notifyAuth("SIGNED_OUT", null);
      return null;
    }
    const data = await res.json();
    currentSession = {
      ...data,
      expires_at: data.expires_at ?? Math.floor(Date.now() / 1000) + (data.expires_in ?? 3600),
    };
    saveSession(currentSession);
    notifyAuth("TOKEN_REFRESHED", currentSession);
    return currentSession.access_token;
  } catch {
    return currentSession.access_token;
  }
}

async function buildHeaders(extra = {}) {
  const token = await ensureFreshToken();
  return {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${token ?? SUPABASE_ANON_KEY}`,
    "Content-Type": "application/json",
    ...extra,
  };
}

async function parseResponse(res) {
  const text = await res.text();
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }
  if (!res.ok) {
    const message =
      (payload && (payload.message || payload.error_description || payload.msg || payload.error)) ||
      `HTTP ${res.status}`;
    const code = payload && payload.code ? payload.code : undefined;
    return { data: null, error: { message: String(message), code, status: res.status } };
  }
  return { data: payload, error: null };
}

export const auth = {
  getSession() {
    return currentSession;
  },

  onAuthStateChange(listener) {
    authListeners.add(listener);
    return () => authListeners.delete(listener);
  },

  async signInWithPassword(email, password) {
    try {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: {
          apikey: SUPABASE_ANON_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email, password }),
      });
      const result = await parseResponse(res);
      if (result.error) return result;
      currentSession = {
        ...result.data,
        expires_at:
          result.data.expires_at ?? Math.floor(Date.now() / 1000) + (result.data.expires_in ?? 3600),
      };
      saveSession(currentSession);
      notifyAuth("SIGNED_IN", currentSession);
      return { data: { session: currentSession, user: currentSession.user }, error: null };
    } catch (err) {
      return { data: null, error: { message: err?.message ?? "Netzwerkfehler" } };
    }
  },

  async signUp(email, password, metadata = {}) {
    try {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
        method: "POST",
        headers: {
          apikey: SUPABASE_ANON_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email, password, data: metadata }),
      });
      const result = await parseResponse(res);
      if (result.error) return result;
      const session = result.data?.access_token
        ? {
            ...result.data,
            expires_at:
              result.data.expires_at ??
              Math.floor(Date.now() / 1000) + (result.data.expires_in ?? 3600),
          }
        : null;
      if (session) {
        currentSession = session;
        saveSession(session);
        notifyAuth("SIGNED_IN", session);
      }
      return { data: { session, user: result.data?.user ?? result.data }, error: null };
    } catch (err) {
      return { data: null, error: { message: err?.message ?? "Netzwerkfehler" } };
    }
  },

  async signOut() {
    try {
      const headers = await buildHeaders();
      await fetch(`${SUPABASE_URL}/auth/v1/logout`, { method: "POST", headers });
    } catch {
      // Abmeldung lokal immer abschließen
    }
    currentSession = null;
    saveSession(null);
    notifyAuth("SIGNED_OUT", null);
  },
};

export async function rpc(fnName, params = {}) {
  try {
    const headers = await buildHeaders();
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${encodeURIComponent(fnName)}`, {
      method: "POST",
      headers,
      body: JSON.stringify(params),
    });
    return await parseResponse(res);
  } catch (err) {
    return { data: null, error: { message: err?.message ?? "Netzwerkfehler" } };
  }
}

export async function select(table, query = {}) {
  try {
    const params = new URLSearchParams();
    params.set("select", query.columns ?? "*");
    for (const [key, value] of Object.entries(query.filters ?? {})) {
      params.set(key, value);
    }
    if (query.order) params.set("order", query.order);
    if (query.limit != null) params.set("limit", String(query.limit));

    const extra = {};
    if (query.single) extra.Accept = "application/vnd.pgrst.object+json";

    const headers = await buildHeaders(extra);
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${encodeURIComponent(table)}?${params}`, {
      method: "GET",
      headers,
    });
    return await parseResponse(res);
  } catch (err) {
    return { data: null, error: { message: err?.message ?? "Netzwerkfehler" } };
  }
}

export async function insert(table, body) {
  try {
    const headers = await buildHeaders({ Prefer: "return=representation" });
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${encodeURIComponent(table)}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    return await parseResponse(res);
  } catch (err) {
    return { data: null, error: { message: err?.message ?? "Netzwerkfehler" } };
  }
}

export async function update(table, filters, body) {
  try {
    const params = new URLSearchParams(filters);
    const headers = await buildHeaders({ Prefer: "return=representation" });
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${encodeURIComponent(table)}?${params}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify(body),
    });
    return await parseResponse(res);
  } catch (err) {
    return { data: null, error: { message: err?.message ?? "Netzwerkfehler" } };
  }
}

export async function remove(table, filters) {
  try {
    const params = new URLSearchParams(filters);
    const headers = await buildHeaders({ Prefer: "return=minimal" });
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${encodeURIComponent(table)}?${params}`, {
      method: "DELETE",
      headers,
    });
    return await parseResponse(res);
  } catch (err) {
    return { data: null, error: { message: err?.message ?? "Netzwerkfehler" } };
  }
}
