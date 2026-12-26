// Seite: Event wählen (klare Trennung zwischen „Kellner“ und „Bar“)
import { escapeHtml, formatEventDate } from "../utils.js";

export function renderSelectEventPage(container, ctx) {
  let joinError = null;
  let joining = false;
  let openingId = null;

  const draw = () => {
    const events = ctx.events ?? [];
    const error = joinError || ctx.eventsError;

    container.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <h1 class="page-title">Event wählen</h1>
            <p class="page-subtitle">Wähle ein Event und öffne es direkt als Kellner oder an der Bar.</p>
          </div>
          <button type="button" class="btn btn-ghost select-event-signout" data-signout>Abmelden</button>
        </div>

        ${error ? `<div class="alert-error" role="alert">${escapeHtml(error)}</div>` : ""}

        <form class="join-event-form" data-join-form>
          <label class="field">Event-Code
            <input type="text" name="join_code" placeholder="z. B. K7M2PQ" autocomplete="off" spellcheck="false" />
          </label>
          <button type="submit" class="btn btn-primary" ${joining ? "disabled" : ""}>
            ${joining ? "Tritt bei …" : "Beitreten"}
          </button>
        </form>

        <div class="section-head">
          <h2 class="section-title">Deine Events</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-refresh>Aktualisieren</button>
        </div>

        ${
          events.length === 0
            ? `<div class="empty-state">Keine Events. Tritt mit einem Code bei oder lass ein Event von einem Admin anlegen.</div>`
            : `<div class="event-card-grid">
                ${events
                  .map(
                    (ev) => `
                  <article class="event-card">
                    <div>
                      <h3 class="event-card-title">${escapeHtml(ev.name)}</h3>
                      <p class="event-card-date">${escapeHtml(formatEventDate(ev.event_date))}</p>
                      ${
                        ev.description
                          ? `<p class="event-card-desc" style="margin-top:6px">${escapeHtml(
                              ev.description
                            )}</p>`
                          : ""
                      }
                    </div>
                    <div class="event-role-actions">
                      <button type="button" class="btn btn-primary btn-sm" data-open-id="${escapeHtml(
                        ev.id
                      )}" data-role="kellner" ${openingId === ev.id ? "disabled" : ""}>
                        ${openingId === ev.id ? "Öffnet …" : "Kellner"}
                      </button>
                      <button type="button" class="btn btn-ghost btn-sm" data-open-id="${escapeHtml(
                        ev.id
                      )}" data-role="barkeeper" ${openingId === ev.id ? "disabled" : ""}>
                        ${openingId === ev.id ? "Öffnet …" : "Bar"}
                      </button>
                    </div>
                  </article>
                `
                  )
                  .join("")}
              </div>`
        }
      </div>
    `;

    container.querySelector("[data-signout]").addEventListener("click", () => ctx.signOut());
    container.querySelector("[data-refresh]").addEventListener("click", async () => {
      await ctx.refreshEvents();
      draw();
    });

    container.querySelector("[data-join-form]").addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = e.currentTarget.querySelector('input[name="join_code"]');
      const code = input.value.trim().toUpperCase();
      if (!code) return;
      joinError = null;
      joining = true;
      draw();

      try {
        const { role } = await ctx.joinEventByCode(code);
        ctx.navigate(role === "barkeeper" ? "/dashboard" : "/kellner", { replace: true });
      } catch (err) {
        joinError = err.message;
        joining = false;
        draw();
      }
    });

    container.querySelectorAll("[data-open-id]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const eventId = btn.dataset.openId;
        const role = btn.dataset.role;
        joinError = null;
        openingId = eventId;
        draw();

        // Beim Betreten als Kellner direkt im Klick-Event nach Benachrichtigungszugriff fragen
        if (role === "kellner" && "Notification" in window && Notification.permission === "default") {
          try {
            await Notification.requestPermission();
          } catch {
            // optional – Banner auf der Kellner-Seite bleibt als Fallback
          }
        }

        try {
          await ctx.selectEvent(eventId, role);
          ctx.navigate(role === "barkeeper" ? "/dashboard" : "/kellner", { replace: true });
        } catch (err) {
          joinError = err.message;
          openingId = null;
          draw();
        }
      });
    });
  };

  draw();
}
