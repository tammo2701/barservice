// Öffentliche Seite: Self-Service Bestellung per QR-Code (/order/:qr_token)
import { rpc, select } from "../supabase.js";
import { compareTableNames, escapeHtml, formatErrorMessage } from "../utils.js";

function formatPrice(value) {
  if (value == null || Number.isNaN(Number(value)) || Number(value) <= 0) return "";
  return `${Number(value).toFixed(2).replace(".", ",")} €`;
}

export function renderSelfServicePage(container, ctx, params) {
  const qrToken = params?.token ?? "";
  let loading = true;
  let errorMsg = null;
  let eventInfo = null;
  let drinks = [];
  let tables = [];
  let selectedTableId = "";
  let customerName = "";
  let cart = new Map(); // drink_id -> qty
  let sending = false;
  let doneSummary = null;

  const pickDefaultTable = () => {
    const noTable = tables.find((t) => t.name === "Kein Tisch");
    selectedTableId = noTable?.id ?? tables[0]?.id ?? "";
  };

  const load = async () => {
    loading = true;
    errorMsg = null;
    draw();

    const { data, error } = await rpc("get_event_catalog_public", { p_qr_token: qrToken });
    if (error || !data) {
      errorMsg = formatErrorMessage(
        error?.message,
        "Dieser Bestell-Link ist ungültig oder abgelaufen."
      );
      loading = false;
      draw();
      return;
    }

    eventInfo = data.event ?? { name: "Event" };
    drinks = (data.drinks ?? []).map((d) => ({
      id: d.drink_id,
      name: d.name,
      category: d.category || "Sonstiges",
      price: d.price,
    }));

    // Tische bevorzugt aus dem Public-RPC übernehmen; falls leer, Fallback-Abfrage
    let loadedTables = Array.isArray(data.tables) ? data.tables : [];
    if (loadedTables.length === 0) {
      const tblRes = await select("tables", { filters: { active: "eq.true" } });
      if (!tblRes.error && Array.isArray(tblRes.data)) {
        loadedTables = tblRes.data;
      }
    }

    tables = loadedTables.sort((a, b) => compareTableNames(a.name, b.name));
    pickDefaultTable();
    loading = false;
    draw();
  };

  const getCartItems = () =>
    drinks
      .filter((d) => (cart.get(d.id) ?? 0) > 0)
      .map((d) => ({ ...d, qty: cart.get(d.id) }));

  const getTotalQty = () => {
    let sum = 0;
    cart.forEach((qty) => (sum += qty));
    return sum;
  };

  const getTotalPrice = () =>
    getCartItems().reduce((sum, item) => {
      const p = Number(item.price);
      return sum + (Number.isFinite(p) && p > 0 ? p * item.qty : 0);
    }, 0);

  const getSelectedTableName = () =>
    tables.find((t) => t.id === selectedTableId)?.name ?? "Self-Service";

  const draw = () => {
    if (loading) {
      container.innerHTML = `<div class="page-loading">Lädt Speisekarte …</div>`;
      return;
    }

    if (doneSummary) {
      container.innerHTML = `
        <div class="self-page self-page-centered">
          <div class="done-card self-done">
            <h1 class="self-title">Bestellung erhalten!</h1>
            <p class="page-subtitle">
              Danke${doneSummary.customerName ? `, ${escapeHtml(doneSummary.customerName)}` : ""}!
              Deine Bestellung für <strong>${escapeHtml(doneSummary.tableName)}</strong> wird zubereitet.
            </p>
            <ul class="done-items">
              ${doneSummary.items
                .map(
                  (item) =>
                    `<li>
                      <span>${escapeHtml(item.qty)}× ${escapeHtml(item.name)}</span>
                      ${
                        formatPrice(item.price)
                          ? `<span>${escapeHtml(formatPrice(Number(item.price) * item.qty))}</span>`
                          : ""
                      }
                    </li>`
                )
                .join("")}
            </ul>
            ${
              doneSummary.total > 0
                ? `<div class="done-total">Gesamt: ${escapeHtml(formatPrice(doneSummary.total))}</div>`
                : ""
            }
            <button type="button" class="btn btn-primary btn-block" data-new-order>
              Noch etwas bestellen
            </button>
          </div>
        </div>
      `;

      container.querySelector("[data-new-order]").addEventListener("click", () => {
        cart = new Map();
        doneSummary = null;
        errorMsg = null;
        pickDefaultTable();
        draw();
      });
      return;
    }

    if (!eventInfo) {
      container.innerHTML = `
        <div class="self-page self-page-centered">
          <div class="alert-error">${escapeHtml(errorMsg ?? "Bestell-Link ungültig.")}</div>
        </div>
      `;
      return;
    }

    const categories = Array.from(new Set(drinks.map((d) => d.category)));
    const totalQty = getTotalQty();
    const totalPrice = getTotalPrice();
    const noTable = tables.find((t) => t.name === "Kein Tisch") ?? null;
    const regularTables = tables.filter((t) => t !== noTable);

    container.innerHTML = `
      <div class="self-page">
        <header class="self-header">
          <h1 class="self-title">${escapeHtml(eventInfo.name ?? "Barservice")}</h1>
          <p class="self-subtitle">Wähle deinen Tisch und deine Getränke.</p>
        </header>

        ${errorMsg ? `<div class="alert-error" role="alert">${escapeHtml(errorMsg)}</div>` : ""}

        <section class="panel self-setup" aria-label="Bestellangaben">
          <div class="self-field-group">
            <div class="self-label-row">
              <span class="self-label">Wo sitzt du?</span>
              ${
                tables.length > 0
                  ? `<span class="badge">${escapeHtml(getSelectedTableName())}</span>`
                  : ""
              }
            </div>
            ${
              tables.length > 0
                ? `<div class="self-table-grid" role="radiogroup" aria-label="Tisch wählen">
                    ${regularTables
                      .map(
                        (t) =>
                          `<button
                            type="button"
                            class="self-table-chip ${t.id === selectedTableId ? "selected" : ""}"
                            data-pick-table="${escapeHtml(t.id)}"
                            aria-pressed="${t.id === selectedTableId ? "true" : "false"}"
                          >${escapeHtml(t.name)}</button>`
                      )
                      .join("")}
                    ${
                      noTable
                        ? `<button
                            type="button"
                            class="self-table-chip ${noTable.id === selectedTableId ? "selected" : ""}"
                            data-pick-table="${escapeHtml(noTable.id)}"
                            aria-pressed="${noTable.id === selectedTableId ? "true" : "false"}"
                          >Kein Tisch</button>`
                        : ""
                    }
                  </div>`
                : `<p class="panel-hint">Aktuell sind keine öffentlichen Tische verfügbar.</p>`
            }
          </div>

          <label class="field">Dein Name (optional)
            <input
              type="text"
              data-customer-name
              value="${escapeHtml(customerName)}"
              placeholder="z. B. Alex"
              autocomplete="name"
            />
          </label>
        </section>

        ${
          drinks.length === 0
            ? `<div class="empty-state">Für dieses Event sind aktuell keine Getränke freigegeben.</div>`
            : categories
                .map(
                  (cat) => `
              <section class="drink-category self-category">
                <h2 class="section-title">${escapeHtml(cat)}</h2>
                <div class="self-drink-grid">
                  ${drinks
                    .filter((d) => d.category === cat)
                    .map((d) => {
                      const qty = cart.get(d.id) ?? 0;
                      const priceStr = formatPrice(d.price);
                      // Keine verschachtelten <button>-Elemente: Container ist div[role="button"]
                      return `
                        <div
                          class="self-drink-card ${qty > 0 ? "in-cart" : ""}"
                          role="button"
                          tabindex="0"
                          data-add-drink="${escapeHtml(d.id)}"
                        >
                          <div class="self-drink-info">
                            <span class="drink-name">${escapeHtml(d.name)}</span>
                            ${priceStr ? `<span class="drink-price">${escapeHtml(priceStr)}</span>` : ""}
                          </div>
                          <div class="qty-controls self-qty-controls" data-stop>
                            ${
                              qty > 0
                                ? `<button type="button" class="btn self-qty-btn" data-dec-drink="${escapeHtml(
                                    d.id
                                  )}" aria-label="Weniger">−</button>
                                   <span class="qty-value">${qty}</span>`
                                : ""
                            }
                            <button type="button" class="btn btn-accent self-qty-btn" data-inc-drink="${escapeHtml(
                              d.id
                            )}" aria-label="Mehr">+</button>
                          </div>
                        </div>
                      `;
                    })
                    .join("")}
                </div>
              </section>
            `
                )
                .join("")
        }
      </div>

      <footer class="self-footer">
        <div class="self-footer-inner">
          <button type="button" class="btn btn-primary btn-lg btn-block" data-submit-order ${
            sending || totalQty === 0 ? "disabled" : ""
          }>
            ${
              sending
                ? "Wird gesendet …"
                : totalQty === 0
                ? "Getränke wählen"
                : `Bestellen (${totalQty})${totalPrice > 0 ? ` · ${formatPrice(totalPrice)}` : ""}`
            }
          </button>
        </div>
      </footer>
    `;

    container.querySelectorAll("[data-pick-table]").forEach((btn) =>
      btn.addEventListener("click", () => {
        selectedTableId = btn.dataset.pickTable;
        draw();
      })
    );

    const nameInput = container.querySelector("[data-customer-name]");
    if (nameInput) {
      nameInput.addEventListener("input", () => {
        customerName = nameInput.value;
      });
    }

    const changeQty = (drinkId, delta) => {
      const next = (cart.get(drinkId) ?? 0) + delta;
      if (next <= 0) cart.delete(drinkId);
      else cart.set(drinkId, next);
      draw();
    };

    container.querySelectorAll("[data-add-drink]").forEach((row) => {
      row.addEventListener("click", (e) => {
        if (e.target.closest("[data-stop]")) return;
        changeQty(row.dataset.addDrink, 1);
      });
      row.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          changeQty(row.dataset.addDrink, 1);
        }
      });
    });

    container.querySelectorAll("[data-inc-drink]").forEach((btn) =>
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        changeQty(btn.dataset.incDrink, 1);
      })
    );

    container.querySelectorAll("[data-dec-drink]").forEach((btn) =>
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        changeQty(btn.dataset.decDrink, -1);
      })
    );

    container.querySelector("[data-submit-order]").addEventListener("click", async () => {
      const items = getCartItems();
      if (items.length === 0) return;

      sending = true;
      errorMsg = null;
      draw();

      const { error } = await rpc("create_self_service_order", {
        p_qr_token: qrToken,
        p_table_id: selectedTableId || null,
        p_items: items.map((item) => ({
          drink_id: item.id,
          quantity: item.qty,
          customer_name: customerName.trim() || null,
        })),
      });

      sending = false;
      if (error) {
        errorMsg = formatErrorMessage(error.message, "Bestellung konnte nicht gesendet werden.");
        draw();
        return;
      }

      doneSummary = {
        tableName: getSelectedTableName(),
        customerName: customerName.trim(),
        items,
        total: getTotalPrice(),
      };
      draw();
    });
  };

  load();
}
