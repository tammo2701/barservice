// Öffentliche Seiten: TV / Beamer Code-Eingabe (/tv) & Live-Anzeige (/tv/display)
import { rpc } from "../supabase.js";
import { BOARD_STATUSES, STATUS_LABELS, STORAGE_KEYS } from "../config.js";
import { escapeHtml, formatErrorMessage } from "../utils.js";
import { renderOrderCardHtml } from "../ui.js";

function readTvSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.tvSession);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveTvSession(session) {
  try {
    if (session) localStorage.setItem(STORAGE_KEYS.tvSession, JSON.stringify(session));
    else localStorage.removeItem(STORAGE_KEYS.tvSession);
  } catch {
    // optional
  }
}

export function renderTvLoginPage(container, ctx) {
  let errorMsg = null;
  let busy = false;

  const existing = readTvSession();
  if (existing?.tv_token || existing?.event_id) {
    ctx.navigate("/tv/display", { replace: true });
    return;
  }

  const draw = () => {
    container.innerHTML = `
      <div class="auth-page">
        <form class="auth-card" data-tv-form>
          <h1>TV / Beamer</h1>
          <p class="auth-subtitle">Gib den TV-Code des Events ein, um die Live-Bestellübersicht anzuzeigen.</p>
          <label class="field">TV-Code
            <input type="text" name="tv_code" placeholder="z. B. A1B2C3" required autocomplete="off" spellcheck="false" />
          </label>
          ${errorMsg ? `<div class="alert-error" role="alert">${escapeHtml(errorMsg)}</div>` : ""}
          <button type="submit" class="btn btn-primary" ${busy ? "disabled" : ""}>
            ${busy ? "Verbinde …" : "Anzeige starten"}
          </button>
          <a href="/login" class="btn btn-ghost" data-nav>Zur Anmeldung</a>
        </form>
      </div>
    `;

    container.querySelector("[data-tv-form]").addEventListener("submit", async (e) => {
      e.preventDefault();
      const code = e.currentTarget.querySelector('input[name="tv_code"]').value.trim().toUpperCase();
      if (!code) return;
      busy = true;
      errorMsg = null;
      draw();

      const { data, error } = await rpc("redeem_tv_code", { p_tv_code: code });
      busy = false;
      if (error || !data) {
        errorMsg = formatErrorMessage(error?.message, "Ungültiger TV-Code.");
        draw();
        return;
      }

      saveTvSession({ ...data, tv_code: code });
      ctx.navigate("/tv/display", { replace: true });
    });
  };

  draw();
}

export function renderTvDisplayPage(container, ctx) {
  const session = readTvSession();
  if (!session) {
    ctx.navigate("/tv", { replace: true });
    return;
  }

  let orders = [];
  let eventName = session.event_name ?? "Barservice";
  let loading = true;
  let errorMsg = null;
  let mounted = true;

  const loadBoard = async () => {
    const params = session.tv_token
      ? { p_tv_token: session.tv_token }
      : { p_tv_code: session.tv_code };
    const { data, error } = await rpc("get_tv_board", params);
    if (!mounted) return;
    if (error) {
      errorMsg = formatErrorMessage(error.message, "Anzeige konnte nicht aktualisiert werden.");
    } else {
      eventName = data?.event_name ?? eventName;
      orders = (data?.orders ?? []).filter((o) => o.status !== "serviert");
      errorMsg = null;
    }
    loading = false;
    draw();
  };

  const timer = window.setInterval(loadBoard, 5000);

  const draw = () => {
    if (!mounted) return;
    container.innerHTML = `
      <div class="tv-screen">
        <header class="tv-head">
          <div>
            <span class="badge badge-accent">Live-Anzeige</span>
            <h1>${escapeHtml(eventName)}</h1>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-ghost btn-sm" data-fullscreen>Vollbild</button>
            <button type="button" class="btn btn-ghost btn-sm" data-disconnect>Beenden</button>
          </div>
        </header>

        ${errorMsg ? `<div class="alert-error">${escapeHtml(errorMsg)}</div>` : ""}

        ${
          loading
            ? `<div class="page-loading">Lädt Bestellungen …</div>`
            : `<div class="board">
                ${BOARD_STATUSES.map((status) => {
                  const list = orders
                    .filter((o) => o.status === status)
                    .sort((a, b) => a.created_at.localeCompare(b.created_at));
                  return `
                    <section class="board-column column-${escapeHtml(status)}">
                      <h2 class="board-column-title">
                        <span>${escapeHtml(STATUS_LABELS[status])}</span>
                        <span class="board-count">${list.length}</span>
                      </h2>
                      ${
                        list.length === 0
                          ? `<p class="board-empty">Keine Bestellungen</p>`
                          : list.map((o) => renderOrderCardHtml(o)).join("")
                      }
                    </section>
                  `;
                }).join("")}
              </div>`
        }
      </div>
    `;

    container.querySelector("[data-fullscreen]").addEventListener("click", () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    });

    container.querySelector("[data-disconnect]").addEventListener("click", () => {
      saveTvSession(null);
      ctx.navigate("/tv", { replace: true });
    });
  };

  draw();
  loadBoard();

  return () => {
    mounted = false;
    window.clearInterval(timer);
  };
}
