// Öffentliche Seite: Self-Service Bestellung per QR-Code (/order/:qr_token)
import { rpc } from "../supabase.js";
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
      errorMsg = formatErrorMessage(error?.message, "Dieser Bestell-Link ist ungültig oder abgelaufen.");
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
    tables = (data.tables ?? []).sort((a, b) => compareTableNames(a.name, b.name));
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

  const draw = () => {
    if (loading) {
      container.innerHTML = `<div class="page-loading">Lädt Speisekarte …</div>`;
      return;
    }

    if (doneSummary) {
      container.innerHTML = `
        <div class="page" style="max-width:560px">
          <div class="done-card">
            <h1 class="page-title">Bestellung erhalten!</h1>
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
            <button type="button" class="btn btn-primary" data-new-order>Noch etwas bestellen</button>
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
        <div class="page" style="max-width:560px">
          <div class="alert-error">${escapeHtml(errorMsg ?? "Bestell-Link ungültig.")}</div>
        </div>
      `;
      return;
    }

    const categories = Array.from(new Set(drinks.map((d) => d.category)));
    const totalQty = getTotalQty();
    const totalPrice = getTotalPrice();

    container.innerHTML = `
      <div class="page" style="max-width:720px;padding-bottom:96px">
        <div class="page-head">
          <div>
            <h1 class="page-title">${escapeHtml(eventInfo.name ?? "Barservice")}</h1>
            <p class="page-subtitle">Wähle deine Getränke und sende die Bestellung direkt an die Bar.</p>
          </div>
        </div>

        ${errorMsg ? `<div class="alert-error" role="alert">${escapeHtml(errorMsg)}</div>` : ""}

        <div class="panel">
          <div class="form-grid">
            ${
              tables.length > 0
                ? `<label class="field">Tisch
                    <select data-table-select>
                      ${tables
                        .map(
                          (t) =>
                            `<option value="${escapeHtml(t.id)}" ${
                              t.id === selectedTableId ? "selected" : ""
                            }>${escapeHtml(t.name)}</option>`
                        )
                        .join("")}
                    </select>
                  </label>`
                : ""
            }
            <label class="field">Dein Name (optional)
              <input type="text" data-customer-name value="${escapeHtml(
                customerName
              )}" placeholder="z. B. Alex" autocomplete="name" />
            </label>
          </div>
        </div>

        ${
          drinks.length === 0
            ? `<div class="empty-state">Für dieses Event sind aktuell keine Getränke freigegeben.</div>`
            : categories
                .map(
                  (cat) => `
              <section class="drink-category">
                <h2 class="section-title">${escapeHtml(cat)}</h2>
                <div class="drink-list">
                  ${drinks
                    .filter((d) => d.category === cat)
                    .map((d) => {
                      const qty = cart.get(d.id) ?? 0;
                      const priceStr = formatPrice(d.price);
                      // Keine verschachtelten <button>-Elemente: Container ist div[role="button"]
                      return `
                        <div class="drink-row" role="button" tabindex="0" data-add-drink="${escapeHtml(
                          d.id
                        )}">
                          <div>
                            <span class="drink-name">${escapeHtml(d.name)}</span>
                            ${priceStr ? `<div class="drink-price">${escapeHtml(priceStr)}</div>` : ""}
                          </div>
                          <div class="qty-controls" data-stop>
                            ${
                              qty > 0
                                ? `<button type="button" class="btn btn-sm" data-dec-drink="${escapeHtml(
                                    d.id
                                  )}" aria-label="Weniger">−</button>
                                   <span class="qty-value">${qty}</span>`
                                : ""
                            }
                            <button type="button" class="btn btn-accent btn-sm" data-inc-drink="${escapeHtml(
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

        <div class="sticky-footer">
          <button type="button" class="btn btn-primary btn-lg" data-submit-order ${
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
      </div>
    `;

    const tableSelect = container.querySelector("[data-table-select]");
    if (tableSelect) {
      tableSelect.addEventListener("change", () => {
        selectedTableId = tableSelect.value;
      });
    }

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

      const table = tables.find((t) => t.id === selectedTableId);
      doneSummary = {
        tableName: table?.name ?? "Self-Service",
        customerName: customerName.trim(),
        items,
        total: getTotalPrice(),
      };
      draw();
    });
  };

  load();
}
