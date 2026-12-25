// Wiederverwendbare UI-Elemente (Bestätigungsdialog, Bestellkarte, Event-Modal)
import { escapeHtml, formatRelativeAge, getTodayIsoDate } from "./utils.js";
import { STATUS_LABELS } from "./config.js";

export function openConfirmDialog({
  title,
  message,
  confirmLabel = "Bestätigen",
  cancelLabel = "Abbrechen",
  variant = "danger",
}) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");

    const confirmClass = variant === "danger" ? "btn btn-danger" : "btn btn-primary";
    overlay.innerHTML = `
      <div class="modal-content">
        <div class="modal-header">
          <h2 class="modal-title">${escapeHtml(title)}</h2>
        </div>
        <p style="margin:0;color:var(--text);line-height:1.5">${escapeHtml(message)}</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" data-cancel>${escapeHtml(cancelLabel)}</button>
          <button type="button" class="${confirmClass}" data-confirm>${escapeHtml(confirmLabel)}</button>
        </div>
      </div>
    `;

    const close = (result) => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      overlay.remove();
      resolve(result);
    };

    const onKey = (e) => {
      if (e.key === "Escape") close(false);
    };

    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) close(false);
    });
    overlay.querySelector("[data-cancel]").addEventListener("click", () => close(false));
    overlay.querySelector("[data-confirm]").addEventListener("click", () => close(true));

    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    document.body.appendChild(overlay);
    overlay.querySelector("[data-cancel]").focus();
  });
}

export function openEventModal({ existingEvent = null, onSubmit }) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");

  const isEdit = Boolean(existingEvent);
  const nameVal = existingEvent?.name ?? "";
  const dateVal = existingEvent?.event_date ?? getTodayIsoDate();
  const descVal = existingEvent?.description ?? "";
  const selfServiceVal = Boolean(existingEvent?.self_service_enabled);

  overlay.innerHTML = `
    <div class="modal-content">
      <div class="modal-header">
        <h2 class="modal-title">${isEdit ? "Event bearbeiten" : "Neues Event"}</h2>
        <button type="button" class="btn btn-ghost btn-sm" data-close>Schließen</button>
      </div>
      <div class="alert-error" data-error style="display:none"></div>
      <form data-form style="display:flex;flex-direction:column;gap:14px">
        <label class="field">Event-Name *
          <input type="text" name="name" value="${escapeHtml(nameVal)}" placeholder="z. B. Sommerfest 2026" required autocomplete="off" />
        </label>
        <label class="field">Datum
          <input type="date" name="event_date" value="${escapeHtml(dateVal)}" required />
        </label>
        <label class="field">Beschreibung (optional)
          <input type="text" name="description" value="${escapeHtml(descVal)}" placeholder="Kurze Beschreibung des Events" />
        </label>
        <label class="checkbox-row">
          <input type="checkbox" name="self_service_enabled" ${selfServiceVal ? "checked" : ""} />
          Self-Service per QR-Code aktivieren
        </label>
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" data-close>Abbrechen</button>
          <button type="submit" class="btn btn-primary" data-submit>${isEdit ? "Speichern" : "Erstellen"}</button>
        </div>
      </form>
    </div>
  `;

  const close = () => {
    document.removeEventListener("keydown", onKey);
    document.body.style.overflow = "";
    overlay.remove();
  };

  const onKey = (e) => {
    if (e.key === "Escape") close();
  };

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  overlay.querySelectorAll("[data-close]").forEach((btn) => btn.addEventListener("click", close));

  const form = overlay.querySelector("[data-form]");
  const errorBox = overlay.querySelector("[data-error]");
  const submitBtn = overlay.querySelector("[data-submit]");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const formData = new FormData(form);
    const name = String(formData.get("name") ?? "").trim();
    if (!name) {
      errorBox.textContent = "Event-Name ist erforderlich.";
      errorBox.style.display = "block";
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "Speichert …";
    errorBox.style.display = "none";

    const err = await onSubmit({
      name,
      event_date: String(formData.get("event_date") ?? getTodayIsoDate()),
      description: String(formData.get("description") ?? "").trim() || null,
      self_service_enabled: Boolean(formData.get("self_service_enabled")),
    });

    if (err) {
      errorBox.textContent = err;
      errorBox.style.display = "block";
      submitBtn.disabled = false;
      submitBtn.textContent = isEdit ? "Speichern" : "Erstellen";
      return;
    }
    close();
  });

  document.addEventListener("keydown", onKey);
  document.body.style.overflow = "hidden";
  document.body.appendChild(overlay);
  form.querySelector('input[name="name"]').focus();
}

export function renderOrderCardHtml(order, { highlight = false, nextStatus = null, showNotify = false } = {}) {
  const items = (order.items ?? [])
    .map(
      (item) =>
        `<li>${item.customer_name ? `${escapeHtml(item.customer_name)}: ` : ""}${escapeHtml(
          item.quantity
        )}× ${escapeHtml(item.drink_name)}</li>`
    )
    .join("");

  const qrBadge =
    order.order_source === "self_service"
      ? `<div><span class="badge badge-accent">QR-Bestellung</span></div>`
      : "";

  const actionBtn = nextStatus
    ? `<button type="button" class="btn btn-primary btn-block" data-advance="${escapeHtml(
        order.id
      )}" data-next="${escapeHtml(nextStatus)}">${escapeHtml(STATUS_LABELS[nextStatus])}</button>`
    : "";

  const notifyBtn = showNotify
    ? `<button type="button" class="btn btn-ghost btn-block" data-notify="${escapeHtml(
        order.id
      )}">Kellner zur Abholung benachrichtigen</button>`
    : "";

  return `
    <article class="order-card ${highlight ? "order-card-new" : ""}">
      <div class="order-card-head">
        <span class="order-card-table">${escapeHtml(order.table_name)}</span>
        <span class="order-card-time">${escapeHtml(formatRelativeAge(order.created_at))}</span>
      </div>
      ${qrBadge}
      <ul class="order-card-items">${items}</ul>
      ${actionBtn}
      ${notifyBtn}
    </article>
  `;
}
