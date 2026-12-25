// Seite: Bar-Service Board (mit Auto-Refresh alle 5s & Admin-Reset)
import { rpc } from "../supabase.js";
import { BOARD_STATUSES, STATUS_LABELS, getNextStatus } from "../config.js";
import { escapeHtml, formatErrorMessage } from "../utils.js";
import { openConfirmDialog, renderOrderCardHtml } from "../ui.js";

export function renderBarPage(container, ctx) {
  const event = ctx.currentEvent;
  if (!event) {
    ctx.navigate("/select-event", { replace: true });
    return;
  }

  const isAdmin = ctx.profile?.role === "admin";
  const effectiveRole = isAdmin ? "admin" : ctx.eventRole;

  let orders = [];
  let loading = true;
  let errorMsg = null;
  let actionError = null;
  let resetMsg = null;
  let offline = !navigator.onLine;
  let knownIds = new Set();
  let newIds = new Set();
  let mounted = true;

  const loadOrders = async (isInitial = false) => {
    const { data, error } = await rpc("get_event_board", { p_event_id: event.id });
    if (!mounted) return;
    if (error) {
      errorMsg = formatErrorMessage(error.message, "Bestellungen konnten nicht geladen werden.");
    } else {
      const next = (data?.orders ?? []).map((o) => ({ ...o, items: o.items ?? [] }));
      if (!isInitial) {
        next.forEach((o) => {
          if (!knownIds.has(o.id)) {
            newIds.add(o.id);
            setTimeout(() => {
              newIds.delete(o.id);
            }, 6000);
          }
        });
      }
      knownIds = new Set(next.map((o) => o.id));
      orders = next;
      errorMsg = null;
    }
    loading = false;
    draw();
  };

  const onOffline = () => {
    offline = true;
    draw();
  };
  const onOnline = () => {
    offline = false;
    loadOrders();
  };

  window.addEventListener("offline", onOffline);
  window.addEventListener("online", onOnline);
  const timer = window.setInterval(() => loadOrders(false), 5000);

  const draw = () => {
    if (!mounted) return;
    if (loading) {
      container.innerHTML = `<div class="page-loading">Lädt Bar-Service …</div>`;
      return;
    }

    const activeOrders = orders.filter((o) => o.status !== "serviert");
    const servedOrders = orders.filter((o) => o.status === "serviert");

    container.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <h1 class="page-title">Bar-Service</h1>
            <p class="page-subtitle">${escapeHtml(event.name)}</p>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-refresh>Aktualisieren</button>
        </div>

        ${offline ? `<div class="alert-error">Keine Verbindung – Anzeige kann veraltet sein.</div>` : ""}
        ${errorMsg ? `<div class="alert-error">${escapeHtml(errorMsg)}</div>` : ""}
        ${actionError ? `<div class="alert-error">${escapeHtml(actionError)}</div>` : ""}
        ${resetMsg ? `<div class="alert-info">${escapeHtml(resetMsg)}</div>` : ""}

        ${
          isAdmin
            ? `
          <div class="reset-bar">
            <div>
              <strong>Bestellungen zurücksetzen</strong>
              <div class="panel-hint">Nur dieses Event, nur für Admins.</div>
            </div>
            <div class="reset-bar-actions">
              <button type="button" class="btn btn-ghost btn-sm" data-clear-active>Nur offene löschen</button>
              <button type="button" class="btn btn-danger btn-sm" data-clear-all>Alle löschen</button>
            </div>
          </div>
        `
            : ""
        }

        <div class="board">
          ${BOARD_STATUSES.map((status) => {
            const list = activeOrders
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
                    : list
                        .map((o) =>
                          renderOrderCardHtml(o, {
                            highlight: newIds.has(o.id),
                            nextStatus: getNextStatus(o.status, effectiveRole),
                            showNotify:
                              o.status === "fertig" && (isAdmin || effectiveRole === "barkeeper"),
                          })
                        )
                        .join("")
                }
              </section>
            `;
          }).join("")}
        </div>

        ${
          servedOrders.length > 0
            ? `
          <details class="collapsible">
            <summary>Ausgeliefert (${servedOrders.length})</summary>
            <div class="board" style="grid-template-columns:1fr;margin-top:12px">
              <section class="board-column">
                ${servedOrders.map((o) => renderOrderCardHtml(o)).join("")}
              </section>
            </div>
          </details>
        `
            : ""
        }
      </div>
    `;

    container.querySelector("[data-refresh]").addEventListener("click", () => loadOrders(false));

    container.querySelectorAll("[data-advance]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        btn.textContent = "Speichert …";
        actionError = null;
        const { error } = await rpc("set_order_status", {
          p_order_id: btn.dataset.advance,
          p_to_status: btn.dataset.next,
        });
        if (error) actionError = formatErrorMessage(error.message, "Status konnte nicht geändert werden.");
        await loadOrders(false);
      })
    );

    container.querySelectorAll("[data-notify]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        btn.textContent = "Benachrichtigt …";
        actionError = null;
        const { error } = await rpc("notify_event_waiters", {
          p_event_id: event.id,
          p_order_id: btn.dataset.notify,
        });
        if (error) {
          actionError = formatErrorMessage(
            error.message,
            "Kellner konnten nicht benachrichtigt werden."
          );
          draw();
          return;
        }
        btn.textContent = "Benachrichtigt";
      })
    );

    const clearOrders = async (activeOnly) => {
      const ok = await openConfirmDialog({
        title: activeOnly
          ? "Nur offene Bestellungen löschen?"
          : "ALLE Bestellungen dieses Events löschen?",
        message: activeOnly
          ? "Löscht offen, in Zubereitung und fertig – nur für dieses Event."
          : "Löscht alle Bestellungen dieses Events inklusive Ausgeliefert. Nicht rückgängig.",
        confirmLabel: "Löschen",
        cancelLabel: "Abbrechen",
        variant: "danger",
      });
      if (!ok) return;

      resetMsg = null;
      const { data, error } = await rpc("clear_orders", {
        p_active_only: activeOnly,
        p_event_id: event.id,
      });
      resetMsg = error
        ? `Fehler: ${formatErrorMessage(error.message, error.message)}`
        : `${data} Bestellung(en) gelöscht.`;
      await loadOrders(false);
    };

    const activeBtn = container.querySelector("[data-clear-active]");
    const allBtn = container.querySelector("[data-clear-all]");
    if (activeBtn) activeBtn.addEventListener("click", () => clearOrders(true));
    if (allBtn) allBtn.addEventListener("click", () => clearOrders(false));
  };

  draw();
  loadOrders(true);

  return () => {
    mounted = false;
    window.clearInterval(timer);
    window.removeEventListener("offline", onOffline);
    window.removeEventListener("online", onOnline);
  };
}
