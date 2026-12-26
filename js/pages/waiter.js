// Seite: Kellner-Bestellaufnahme
import { select, rpc } from "../supabase.js";
import { compareTableNames, escapeHtml, formatErrorMessage, generateId } from "../utils.js";
import { openConfirmDialog } from "../ui.js";

export function renderWaiterPage(container, ctx) {
  const event = ctx.currentEvent;
  if (!event) {
    ctx.navigate("/select-event", { replace: true });
    return;
  }

  let tables = [];
  let drinks = [];
  let loading = true;
  let step = "table"; // "table" | "order" | "done"
  let selectedTable = null;
  let lines = [];
  let activeDrink = null;
  let personInput = "";
  let sending = false;
  let errorMsg = null;
  let doneSummary = null;
  let notifyBannerDismissed = false;

  const getNotifyBannerHtml = () => {
    if (notifyBannerDismissed || !("Notification" in window)) return "";
    if (Notification.permission === "granted") return "";
    if (Notification.permission === "denied") {
      return `
        <div class="notify-permission-banner" role="status">
          <p>Benachrichtigungen sind im Browser blockiert. Erlaube sie in den Website-Einstellungen, damit du Abholungen sofort mitbekommst.</p>
          <div class="notify-permission-actions">
            <button type="button" class="btn btn-ghost btn-sm" data-dismiss-notify-banner>Schließen</button>
          </div>
        </div>
      `;
    }
    return `
      <div class="notify-permission-banner" role="region" aria-label="Benachrichtigungen aktivieren">
        <p><strong>Benachrichtigungen erlauben</strong> – damit du sofort mitbekommst, wenn eine Bestellung an der Bar fertig ist.</p>
        <div class="notify-permission-actions">
          <button type="button" class="btn btn-primary btn-sm" data-enable-notify>Erlauben</button>
          <button type="button" class="btn btn-ghost btn-sm" data-dismiss-notify-banner>Später</button>
        </div>
      </div>
    `;
  };

  const bindNotifyBanner = () => {
    const enableBtn = container.querySelector("[data-enable-notify]");
    if (enableBtn) {
      enableBtn.addEventListener("click", async () => {
        try {
          await Notification.requestPermission();
        } catch {
          // optional
        }
        draw();
      });
    }
    const dismissBtn = container.querySelector("[data-dismiss-notify-banner]");
    if (dismissBtn) {
      dismissBtn.addEventListener("click", () => {
        notifyBannerDismissed = true;
        draw();
      });
    }
  };

  const load = async () => {
    const [tablesRes, catalogRes] = await Promise.all([
      select("tables", { filters: { active: "eq.true" } }),
      rpc("get_event_catalog", { p_event_id: event.id }),
    ]);

    if (tablesRes.error) console.error("Tische laden fehlgeschlagen:", tablesRes.error.message);
    if (catalogRes.error) console.error("Katalog laden fehlgeschlagen:", catalogRes.error.message);

    tables = (tablesRes.data ?? []).sort((a, b) => compareTableNames(a.name, b.name));
    drinks = (catalogRes.data?.drinks ?? []).map((d) => ({
      id: d.drink_id,
      name: d.name,
      category: d.category || "Sonstiges",
    }));
    loading = false;
    draw();
  };

  const getPersons = () => Array.from(new Set(lines.map((l) => l.person)));
  const getTotalQty = () => lines.reduce((sum, l) => sum + l.qty, 0);

  const addDrinkForPerson = (personRaw) => {
    const person = personRaw.trim();
    if (!activeDrink || !person) return;
    const existing = lines.find(
      (l) => l.drinkId === activeDrink.id && l.person.toLowerCase() === person.toLowerCase()
    );
    if (existing) {
      existing.qty += 1;
    } else {
      lines.push({
        key: generateId(),
        drinkId: activeDrink.id,
        drinkName: activeDrink.name,
        person,
        qty: 1,
      });
    }
    activeDrink = null;
    personInput = "";
    draw();
  };

  const draw = () => {
    if (loading) {
      container.innerHTML = `<div class="page-loading">Lädt Tische & Getränke …</div>`;
      return;
    }

    if (step === "done" && doneSummary) {
      container.innerHTML = `
        <div class="page">
          <div class="done-card">
            <h1 class="page-title">Bestellung gesendet</h1>
            <p class="page-subtitle">Bestellung für <strong>${escapeHtml(
              doneSummary.tableName
            )}</strong> ist beim Barkeeper gelandet.</p>
            <ul class="done-items">
              ${doneSummary.items
                .map(
                  (item) =>
                    `<li><span>${escapeHtml(item.person)}: ${escapeHtml(
                      item.quantity
                    )}× ${escapeHtml(item.drinkName)}</span></li>`
                )
                .join("")}
            </ul>
            <button type="button" class="btn btn-primary" data-new-order>Neue Bestellung</button>
          </div>
        </div>
      `;
      container.querySelector("[data-new-order]").addEventListener("click", () => {
        lines = [];
        selectedTable = null;
        activeDrink = null;
        personInput = "";
        doneSummary = null;
        errorMsg = null;
        step = "table";
        draw();
      });
      return;
    }

    if (step === "order") {
      const categories = Array.from(new Set(drinks.map((d) => d.category)));
      const persons = getPersons();
      const totalQty = getTotalQty();

      container.innerHTML = `
        <div class="page">
          <div class="order-header">
            <button type="button" class="btn btn-ghost" data-back-tables>Tische</button>
            <h1>${escapeHtml(selectedTable?.name ?? "")}</h1>
            <span class="badge">${totalQty} Getränke</span>
          </div>

          ${
            activeDrink
              ? `
            <div class="assign-panel">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
                <div><strong>${escapeHtml(activeDrink.name)}</strong> <span style="color:var(--text-muted)">für wen?</span></div>
                <button type="button" class="btn btn-ghost btn-sm" data-cancel-drink>Schließen</button>
              </div>
              <input type="text" data-person-input value="${escapeHtml(
                personInput
              )}" placeholder="Name eingeben" list="person-suggestions" autocomplete="off" />
              <datalist id="person-suggestions">
                ${persons.map((p) => `<option value="${escapeHtml(p)}"></option>`).join("")}
              </datalist>
              <div class="form-actions">
                <button type="button" class="btn btn-ghost" data-cancel-drink>Abbrechen</button>
                <button type="button" class="btn btn-primary" data-add-person ${
                  !personInput.trim() ? "disabled" : ""
                }>Hinzufügen</button>
              </div>
              ${
                persons.length > 0
                  ? `<div class="assign-chips">
                      ${persons
                        .map(
                          (p) =>
                            `<button type="button" class="btn btn-ghost btn-sm" data-chip="${escapeHtml(
                              p
                            )}">${escapeHtml(p)}</button>`
                        )
                        .join("")}
                    </div>`
                  : ""
              }
            </div>
          `
              : ""
          }

          ${
            lines.length > 0
              ? `<ul class="order-lines">
                  ${lines
                    .map(
                      (line) => `
                    <li class="order-line">
                      <div class="order-line-info">
                        <span class="order-line-person">${escapeHtml(line.person)}</span>
                        <span class="order-line-drink">${escapeHtml(line.qty)}× ${escapeHtml(
                        line.drinkName
                      )}</span>
                      </div>
                      <div class="qty-controls">
                        <button type="button" class="btn btn-sm" data-qty-id="${escapeHtml(
                          line.key
                        )}" data-delta="-1" aria-label="Weniger">−</button>
                        <span class="qty-value">${escapeHtml(line.qty)}</span>
                        <button type="button" class="btn btn-accent btn-sm" data-qty-id="${escapeHtml(
                          line.key
                        )}" data-delta="1" aria-label="Mehr">+</button>
                        <button type="button" class="btn btn-danger btn-sm" data-remove="${escapeHtml(
                          line.key
                        )}">Entfernen</button>
                      </div>
                    </li>
                  `
                    )
                    .join("")}
                </ul>`
              : ""
          }

          ${categories
            .map(
              (cat) => `
            <section class="drink-category">
              <h2 class="section-title">${escapeHtml(cat)}</h2>
              <div class="drink-list">
                ${drinks
                  .filter((d) => d.category === cat)
                  .map(
                    (d) => `
                  <button type="button" class="drink-row" data-pick-drink="${escapeHtml(d.id)}">
                    <span class="drink-name">${escapeHtml(d.name)}</span>
                  </button>
                `
                  )
                  .join("")}
              </div>
            </section>
          `
            )
            .join("")}

          ${errorMsg ? `<div class="alert-error">${escapeHtml(errorMsg)}</div>` : ""}

          <div class="sticky-footer">
            <button type="button" class="btn btn-primary btn-lg" data-send-order ${
              sending || lines.length === 0 ? "disabled" : ""
            }>
              ${sending ? "Wird gesendet …" : `Bestellung senden (${totalQty})`}
            </button>
          </div>
        </div>
      `;

      container.querySelector("[data-back-tables]").addEventListener("click", async () => {
        if (lines.length > 0) {
          const ok = await openConfirmDialog({
            title: "Bestellung verwerfen?",
            message:
              "Du hast bereits Getränke hinzugefügt. Möchtest du die Bestellung wirklich abbrechen?",
            confirmLabel: "Verwerfen",
            cancelLabel: "Abbrechen",
            variant: "danger",
          });
          if (!ok) return;
        }
        step = "table";
        draw();
      });

      const input = container.querySelector("[data-person-input]");
      if (input) {
        input.focus();
        input.addEventListener("input", () => {
          personInput = input.value;
          const addBtn = container.querySelector("[data-add-person]");
          if (addBtn) addBtn.disabled = !personInput.trim();
        });
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            addDrinkForPerson(input.value);
          }
        });
      }

      container.querySelectorAll("[data-cancel-drink]").forEach((btn) =>
        btn.addEventListener("click", () => {
          activeDrink = null;
          personInput = "";
          draw();
        })
      );

      const addBtn = container.querySelector("[data-add-person]");
      if (addBtn) addBtn.addEventListener("click", () => addDrinkForPerson(personInput));

      container.querySelectorAll("[data-chip]").forEach((btn) =>
        btn.addEventListener("click", () => addDrinkForPerson(btn.dataset.chip))
      );

      container.querySelectorAll("[data-pick-drink]").forEach((btn) =>
        btn.addEventListener("click", () => {
          activeDrink = drinks.find((d) => d.id === btn.dataset.pickDrink) ?? null;
          personInput = "";
          draw();
        })
      );

      container.querySelectorAll("[data-qty-id]").forEach((btn) =>
        btn.addEventListener("click", () => {
          const key = btn.dataset.qtyId;
          const delta = Number(btn.dataset.delta);
          lines = lines
            .map((l) => (l.key === key ? { ...l, qty: l.qty + delta } : l))
            .filter((l) => l.qty > 0);
          draw();
        })
      );

      container.querySelectorAll("[data-remove]").forEach((btn) =>
        btn.addEventListener("click", () => {
          lines = lines.filter((l) => l.key !== btn.dataset.remove);
          draw();
        })
      );

      container.querySelector("[data-send-order]").addEventListener("click", async () => {
        if (!selectedTable || lines.length === 0) return;
        sending = true;
        errorMsg = null;
        draw();

        const { error } = await rpc("create_order", {
          p_event_id: event.id,
          p_table_id: selectedTable.id,
          p_items: lines.map((l) => ({
            drink_id: l.drinkId,
            quantity: l.qty,
            customer_name: l.person,
          })),
        });

        sending = false;
        if (error) {
          errorMsg = formatErrorMessage(error.message, "Bestellung konnte nicht gesendet werden.");
          draw();
          return;
        }

        doneSummary = {
          tableName: selectedTable.name,
          items: lines.map((l) => ({
            drinkName: l.drinkName,
            quantity: l.qty,
            person: l.person,
          })),
        };
        step = "done";
        draw();
      });
      return;
    }

    // Schritt 1: Tisch wählen
    const noTable = tables.find((t) => t.name === "Kein Tisch") ?? null;
    const regularTables = tables.filter((t) => t !== noTable);

    container.innerHTML = `
      <div class="page">
        ${getNotifyBannerHtml()}
        <h1 class="page-title">Für welchen Tisch?</h1>
        <div class="table-grid">
          ${regularTables
            .map(
              (t) =>
                `<button type="button" class="table-card" data-table-id="${escapeHtml(
                  t.id
                )}">${escapeHtml(t.name)}</button>`
            )
            .join("")}
          ${
            noTable
              ? `<button type="button" class="table-card" data-table-id="${escapeHtml(
                  noTable.id
                )}">Kein Tisch</button>`
              : ""
          }
        </div>
      </div>
    `;

    bindNotifyBanner();

    container.querySelectorAll("[data-table-id]").forEach((btn) =>
      btn.addEventListener("click", () => {
        selectedTable = tables.find((t) => t.id === btn.dataset.tableId) ?? null;
        lines = [];
        activeDrink = null;
        personInput = "";
        errorMsg = null;
        step = "order";
        draw();
      })
    );
  };

  draw();
  load();
}
