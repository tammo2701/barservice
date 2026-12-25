// Seite: Event-Details (Join-/TV-Codes, QR-Self-Service, Event-Getränkekarte)
import { select, rpc } from "../supabase.js";
import {
  buildOrderUrl,
  escapeHtml,
  formatErrorMessage,
  formatEventDate,
  formatEventName,
} from "../utils.js";
import { openConfirmDialog, openEventModal } from "../ui.js";

export function renderEventDetailPage(container, ctx, params) {
  const eventId = params?.id;
  let event = null;
  let allDrinks = [];
  let assignedMap = new Map(); // drink_id -> { enabled, price }
  let loading = true;
  let errorMsg = null;
  let infoMsg = null;
  let savingDrinks = false;

  const load = async () => {
    loading = true;
    errorMsg = null;
    draw();

    const [evRes, drinksRes, evDrinksRes] = await Promise.all([
      select("events", { filters: { id: `eq.${eventId}` }, single: true }),
      select("drinks", { order: "category.asc,name.asc" }),
      select("event_drinks", { filters: { event_id: `eq.${eventId}` } }),
    ]);

    if (evRes.error || !evRes.data) {
      errorMsg = formatErrorMessage(evRes.error?.message, "Event wurde nicht gefunden.");
      loading = false;
      draw();
      return;
    }

    event = evRes.data;
    allDrinks = drinksRes.data ?? [];
    assignedMap = new Map();
    (evDrinksRes.data ?? []).forEach((row) => {
      assignedMap.set(row.drink_id, {
        enabled: true,
        price: row.price != null ? String(row.price) : "",
      });
    });

    loading = false;
    draw();
  };

  const copyText = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      infoMsg = `${label} kopiert.`;
    } catch {
      infoMsg = `${label}: ${text}`;
    }
    draw();
  };

  const draw = () => {
    if (loading) {
      container.innerHTML = `<div class="page-loading">Lädt Event …</div>`;
      return;
    }

    if (!event) {
      container.innerHTML = `
        <div class="page">
          <div class="alert-error">${escapeHtml(errorMsg ?? "Event nicht gefunden.")}</div>
          <a href="/events" class="btn btn-ghost" data-nav>Zurück zu Events</a>
        </div>
      `;
      return;
    }

    const orderUrl = event.qr_token ? buildOrderUrl(event.qr_token) : "";
    const qrImgUrl = orderUrl
      ? `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(orderUrl)}`
      : "";
    const categories = Array.from(new Set(allDrinks.map((d) => d.category)));

    container.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <a href="/events" class="btn btn-ghost btn-sm" data-nav style="margin-bottom:10px">← Alle Events</a>
            <h1 class="page-title">${escapeHtml(formatEventName(event.name))}</h1>
            <p class="page-subtitle">
              ${escapeHtml(formatEventDate(event.event_date))}
              ${event.description ? ` · ${escapeHtml(event.description)}` : ""}
            </p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-ghost btn-sm" data-edit-event>Bearbeiten</button>
            <button type="button" class="btn btn-primary btn-sm" data-open-role="kellner">Als Kellner öffnen</button>
            <button type="button" class="btn btn-ghost btn-sm" data-open-role="barkeeper">Als Bar öffnen</button>
          </div>
        </div>

        ${errorMsg ? `<div class="alert-error" role="alert">${escapeHtml(errorMsg)}</div>` : ""}
        ${infoMsg ? `<div class="alert-info" role="status">${escapeHtml(infoMsg)}</div>` : ""}

        <div class="event-detail-grid">
          <section class="panel">
            <h2 class="panel-title">Zugangscodes</h2>
            <p class="panel-hint">Teile den Event-Code mit Kellnern und der Bar.</p>

            <div class="code-row" style="margin-top:12px">
              <div>
                <div class="panel-hint">Event-Code</div>
                <div class="code-value">${escapeHtml(event.join_code ?? "–")}</div>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                ${
                  event.join_code
                    ? `<button type="button" class="btn btn-ghost btn-sm" data-copy="${escapeHtml(
                        event.join_code
                      )}" data-copy-label="Event-Code">Kopieren</button>`
                    : ""
                }
                <button type="button" class="btn btn-danger btn-sm" data-rotate-code="join">Neu erzeugen</button>
              </div>
            </div>

            ${
              event.tv_code
                ? `<div class="code-row" style="margin-top:10px">
                    <div>
                      <div class="panel-hint">TV / Beamer-Code</div>
                      <div class="code-value">${escapeHtml(event.tv_code)}</div>
                    </div>
                    <div style="display:flex;gap:8px;flex-wrap:wrap">
                      <button type="button" class="btn btn-ghost btn-sm" data-copy="${escapeHtml(
                        event.tv_code
                      )}" data-copy-label="TV-Code">Kopieren</button>
                      <button type="button" class="btn btn-danger btn-sm" data-rotate-code="tv">Neu erzeugen</button>
                    </div>
                  </div>`
                : `<p class="panel-hint" style="margin-top:12px">Kein separater TV-Code hinterlegt.</p>`
            }
          </section>

          <section class="panel">
            <h2 class="panel-title">Self-Service (QR-Code)</h2>
            <p class="panel-hint">
              ${
                event.self_service_enabled
                  ? "Gäste können über diesen Link selbst bestellen."
                  : "Self-Service ist aktuell deaktiviert. Aktiviere es über „Bearbeiten“."
              }
            </p>
            ${
              event.qr_token
                ? `<div class="qr-preview" style="margin-top:12px">
                    <img
                      class="qr-image"
                      src="${escapeHtml(qrImgUrl)}"
                      alt="QR-Code für Self-Service"
                      width="180"
                      height="180"
                      onerror="this.style.display='none'"
                    />
                    <a href="${escapeHtml(orderUrl)}" target="_blank" rel="noopener noreferrer" class="qr-url">
                      ${escapeHtml(orderUrl)}
                    </a>
                    <div style="display:flex;gap:8px;flex-wrap:wrap">
                      <button type="button" class="btn btn-ghost btn-sm" data-copy="${escapeHtml(
                        orderUrl
                      )}" data-copy-label="Bestell-Link">Link kopieren</button>
                      <a href="/order/${escapeHtml(event.qr_token)}" class="btn btn-ghost btn-sm" data-nav>
                        Vorschau öffnen
                      </a>
                    </div>
                  </div>`
                : `<div class="empty-state" style="margin-top:12px">Kein QR-Token vorhanden.</div>`
            }
          </section>
        </div>

        <section class="panel">
          <div class="section-head">
            <div>
              <h2 class="panel-title">Getränkekarte für dieses Event</h2>
              <p class="panel-hint">Wähle aus, welche Getränke verfügbar sind und optional den Preis in Euro.</p>
            </div>
            <button type="button" class="btn btn-primary btn-sm" data-save-drinks ${
              savingDrinks ? "disabled" : ""
            }>${savingDrinks ? "Speichert …" : "Auswahl speichern"}</button>
          </div>

          ${
            allDrinks.length === 0
              ? `<div class="empty-state" style="margin-top:12px">Noch keine Getränke angelegt. Lege zuerst Getränke im Admin-Bereich an.</div>`
              : `<div style="display:flex;flex-direction:column;gap:14px;margin-top:14px">
                  ${categories
                    .map(
                      (cat) => `
                    <div>
                      <h3 class="section-title" style="margin-bottom:8px">${escapeHtml(cat)}</h3>
                      <div style="display:flex;flex-direction:column;gap:8px">
                        ${allDrinks
                          .filter((d) => d.category === cat)
                          .map((d) => {
                            const entry = assignedMap.get(d.id);
                            const enabled = Boolean(entry?.enabled);
                            const priceVal = entry?.price ?? "";
                            return `
                              <div class="catalog-row ${enabled ? "active" : ""}">
                                <label class="checkbox-row">
                                  <input type="checkbox" data-drink-check="${escapeHtml(d.id)}" ${
                              enabled ? "checked" : ""
                            } />
                                  <span>${escapeHtml(d.name)}</span>
                                  ${!d.active ? `<span class="badge">inaktiv</span>` : ""}
                                </label>
                                <div class="catalog-controls">
                                  <label class="price-input">
                                    <span>€</span>
                                    <input
                                      type="number"
                                      step="0.10"
                                      min="0"
                                      placeholder="0,00"
                                      data-drink-price="${escapeHtml(d.id)}"
                                      value="${escapeHtml(priceVal)}"
                                      ${enabled ? "" : "disabled"}
                                    />
                                  </label>
                                </div>
                              </div>
                            `;
                          })
                          .join("")}
                      </div>
                    </div>
                  `
                    )
                    .join("")}
                </div>`
          }
        </section>
      </div>
    `;

    container.querySelector("[data-edit-event]").addEventListener("click", () => {
      openEventModal({
        existingEvent: event,
        onSubmit: async (payload) => {
          const { error } = await rpc("update_event", {
            p_event_id: event.id,
            p_name: payload.name,
            p_event_date: payload.event_date,
            p_description: payload.description,
            p_self_service_enabled: payload.self_service_enabled,
          });
          if (error) return formatErrorMessage(error.message, "Konnte nicht gespeichert werden.");
          infoMsg = "Event aktualisiert.";
          await ctx.refreshEvents();
          await load();
          return null;
        },
      });
    });

    container.querySelectorAll("[data-open-role]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        try {
          await ctx.selectEvent(event.id, btn.dataset.openRole);
          ctx.navigate(btn.dataset.openRole === "barkeeper" ? "/dashboard" : "/kellner");
        } catch (err) {
          errorMsg = err.message;
          draw();
        }
      })
    );

    container.querySelectorAll("[data-copy]").forEach((btn) =>
      btn.addEventListener("click", () => copyText(btn.dataset.copy, btn.dataset.copyLabel))
    );

    container.querySelectorAll("[data-rotate-code]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const kind = btn.dataset.rotateCode;
        const ok = await openConfirmDialog({
          title: kind === "tv" ? "Neuen TV-Code erzeugen?" : "Neuen Event-Code erzeugen?",
          message:
            "Der bisherige Code wird sofort ungültig. Bereits geöffnete Geräte brauchen ggf. den neuen Code.",
          confirmLabel: "Neu erzeugen",
          variant: "danger",
        });
        if (!ok) return;

        const { error } = await rpc("rotate_event_code", {
          p_event_id: event.id,
          p_kind: kind,
        });
        if (error) {
          errorMsg = formatErrorMessage(error.message, "Code konnte nicht erneuert werden.");
          draw();
          return;
        }
        infoMsg = kind === "tv" ? "Neuer TV-Code erzeugt." : "Neuer Event-Code erzeugt.";
        await load();
      })
    );

    container.querySelectorAll("[data-drink-check]").forEach((checkbox) =>
      checkbox.addEventListener("change", () => {
        const id = checkbox.dataset.drinkCheck;
        if (checkbox.checked) {
          assignedMap.set(id, { enabled: true, price: assignedMap.get(id)?.price ?? "" });
        } else {
          assignedMap.delete(id);
        }
        draw();
      })
    );

    container.querySelectorAll("[data-drink-price]").forEach((input) =>
      input.addEventListener("input", () => {
        const id = input.dataset.drinkPrice;
        const existing = assignedMap.get(id);
        if (existing) {
          existing.price = input.value;
        }
      })
    );

    container.querySelector("[data-save-drinks]").addEventListener("click", async () => {
      savingDrinks = true;
      errorMsg = null;
      infoMsg = null;
      draw();

      const items = [];
      assignedMap.forEach((val, drinkId) => {
        if (!val.enabled) return;
        const parsed = val.price.trim() === "" ? null : Number(val.price.replace(",", "."));
        items.push({
          drink_id: drinkId,
          price: Number.isFinite(parsed) && parsed >= 0 ? parsed : null,
        });
      });

      const { error } = await rpc("set_event_drinks", {
        p_event_id: event.id,
        p_drinks: items,
      });

      savingDrinks = false;
      if (error) {
        errorMsg = formatErrorMessage(error.message, "Getränkekarte konnte nicht gespeichert werden.");
      } else {
        infoMsg = "Getränkekarte gespeichert.";
      }
      draw();
    });
  };

  load();
}
