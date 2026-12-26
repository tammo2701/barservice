// Seite: Events verwalten (Anlegen, Bearbeiten, Archivieren, Detailansicht)
import { select, rpc } from "../supabase.js";
import { escapeHtml, formatEventDate, formatEventName, formatErrorMessage, isPastDate } from "../utils.js";
import { openConfirmDialog, openEventModal } from "../ui.js";

export function renderEventsPage(container, ctx) {
  let events = [];
  let loading = true;
  let errorMsg = null;
  let showArchived = false;

  const load = async () => {
    loading = true;
    errorMsg = null;
    draw();

    const { data, error } = await select("events", {
      order: "event_date.desc,created_at.desc",
    });

    if (error) {
      errorMsg = formatErrorMessage(error.message, "Events konnten nicht geladen werden.");
    } else {
      events = data ?? [];
    }
    loading = false;
    draw();
  };

  const draw = () => {
    const visible = events.filter((ev) => (showArchived ? ev.archived : !ev.archived));
    const archivedCount = events.filter((ev) => ev.archived).length;

    container.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <h1 class="page-title">Events</h1>
            <p class="page-subtitle">Verwalte Events, Getränke, Codes und Self-Service.</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-ghost btn-sm" data-toggle-archived>
              ${showArchived ? "Aktive anzeigen" : `Archiv (${archivedCount})`}
            </button>
            <button type="button" class="btn btn-primary btn-sm" data-new-event>Neues Event</button>
          </div>
        </div>

        ${errorMsg ? `<div class="alert-error" role="alert">${escapeHtml(errorMsg)}</div>` : ""}

        ${
          loading
            ? `<div class="page-loading">Lädt Events …</div>`
            : visible.length === 0
            ? `<div class="empty-state">${
                showArchived
                  ? "Keine archivierten Events."
                  : "Noch keine aktiven Events. Lege oben ein neues Event an."
              }</div>`
            : `<div class="event-card-grid">
                ${visible
                  .map((ev) => {
                    const past = !ev.archived && isPastDate(ev.event_date);
                    return `
                      <article class="event-card">
                        <div class="event-card-head">
                          <div>
                            <h2 class="event-card-title">${escapeHtml(formatEventName(ev.name))}</h2>
                            <p class="event-card-date">${escapeHtml(formatEventDate(ev.event_date))}</p>
                          </div>
                          <div class="event-card-badges">
                            ${ev.archived ? `<span class="badge">Archiviert</span>` : ""}
                            ${past ? `<span class="badge">Vergangen</span>` : ""}
                            ${
                              ev.self_service_enabled
                                ? `<span class="badge badge-success">QR aktiv</span>`
                                : ""
                            }
                          </div>
                        </div>
                        ${
                          ev.description
                            ? `<p class="event-card-desc">${escapeHtml(ev.description)}</p>`
                            : ""
                        }
                        <div class="event-card-actions">
                          <a href="/events/${escapeHtml(ev.id)}" class="btn btn-primary btn-sm" data-nav>
                            Verwalten
                          </a>
                          ${
                            !ev.archived
                              ? `<button type="button" class="btn btn-ghost btn-sm" data-open-id="${escapeHtml(
                                  ev.id
                                )}" data-role="barkeeper">Bar öffnen</button>`
                              : ""
                          }
                          <div class="event-card-secondary">
                            <button type="button" class="btn btn-ghost btn-sm" data-edit-id="${escapeHtml(
                              ev.id
                            )}">Bearbeiten</button>
                            <button type="button" class="btn ${
                              ev.archived ? "btn-ghost" : "btn-danger"
                            } btn-sm" data-archive-id="${escapeHtml(ev.id)}" data-archived="${
                      ev.archived ? "true" : "false"
                    }">
                              ${ev.archived ? "Wiederherstellen" : "Archivieren"}
                            </button>
                            ${
                              ev.archived
                                ? `<button type="button" class="btn btn-danger btn-sm" data-delete-id="${escapeHtml(
                                    ev.id
                                  )}">Endgültig löschen</button>`
                                : ""
                            }
                          </div>
                        </div>
                      </article>
                    `;
                  })
                  .join("")}
              </div>`
        }
      </div>
    `;

    container.querySelector("[data-toggle-archived]").addEventListener("click", () => {
      showArchived = !showArchived;
      draw();
    });

    container.querySelector("[data-new-event]").addEventListener("click", () => {
      openEventModal({
        onSubmit: async (payload) => {
          const { data, error } = await rpc("create_event", {
            p_name: payload.name,
            p_event_date: payload.event_date,
            p_description: payload.description,
            p_self_service_enabled: payload.self_service_enabled,
          });
          if (error) {
            return formatErrorMessage(error.message, "Event konnte nicht erstellt werden.");
          }
          await ctx.refreshEvents();
          const newId = data?.id ?? (Array.isArray(data) ? data[0]?.id : null);
          if (newId) {
            ctx.navigate(`/events/${newId}`);
            return null;
          }
          await load();
          return null;
        },
      });
    });

    container.querySelectorAll("[data-edit-id]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const ev = events.find((item) => item.id === btn.dataset.editId);
        if (!ev) return;
        openEventModal({
          existingEvent: ev,
          onSubmit: async (payload) => {
            const { error } = await rpc("update_event", {
              p_event_id: ev.id,
              p_name: payload.name,
              p_event_date: payload.event_date,
              p_description: payload.description,
              p_self_service_enabled: payload.self_service_enabled,
            });
            if (error) {
              return formatErrorMessage(error.message, "Event konnte nicht gespeichert werden.");
            }
            await ctx.refreshEvents();
            await load();
            return null;
          },
        });
      })
    );

    container.querySelectorAll("[data-archive-id]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const id = btn.dataset.archiveId;
        const currentlyArchived = btn.dataset.archived === "true";
        const ev = events.find((item) => item.id === id);
        if (!ev) return;

        const ok = await openConfirmDialog({
          title: currentlyArchived
            ? `„${formatEventName(ev.name)}“ wiederherstellen?`
            : `„${formatEventName(ev.name)}“ archivieren?`,
          message: currentlyArchived
            ? "Das Event erscheint wieder in der normalen Übersicht."
            : "Archivierte Events werden ausgeblendet, Bestellungen bleiben erhalten.",
          confirmLabel: currentlyArchived ? "Wiederherstellen" : "Archivieren",
          variant: currentlyArchived ? "primary" : "danger",
        });
        if (!ok) return;

        const { error } = await rpc("archive_event", {
          p_event_id: id,
          p_archived: !currentlyArchived,
        });
        if (error) {
          errorMsg = formatErrorMessage(error.message, "Aktion fehlgeschlagen.");
          draw();
          return;
        }
        await ctx.refreshEvents();
        await load();
      })
    );

    container.querySelectorAll("[data-delete-id]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const id = btn.dataset.deleteId;
        const ev = events.find((item) => item.id === id);
        if (!ev) return;

        const ok = await openConfirmDialog({
          title: `„${formatEventName(ev.name)}“ endgültig löschen?`,
          message:
            "Dieses archivierte Event sowie alle zugehörigen Bestellungen, Benachrichtigungen und Getränke-Zuordnungen werden unwiderruflich gelöscht.",
          confirmLabel: "Endgültig löschen",
          variant: "danger",
        });
        if (!ok) return;

        const { error } = await rpc("delete_archived_event", {
          p_event_id: id,
        });
        if (error) {
          errorMsg = formatErrorMessage(error.message, "Event konnte nicht gelöscht werden.");
          draw();
          return;
        }
        await ctx.refreshEvents();
        await load();
      })
    );

    container.querySelectorAll("[data-open-id]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        try {
          await ctx.selectEvent(btn.dataset.openId, btn.dataset.role);
          ctx.navigate(btn.dataset.role === "barkeeper" ? "/dashboard" : "/kellner");
        } catch (err) {
          errorMsg = err.message;
          draw();
        }
      })
    );
  };

  load();
}
