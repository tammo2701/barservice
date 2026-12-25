// Seite: Admin (Getränke, User, Tische) – mit korrekter Fehlerbehandlung
import { select, insert, update, remove, rpc } from "../supabase.js";
import { ROLE_LABELS } from "../config.js";
import { compareTableNames, escapeHtml, formatErrorMessage, formatShortDate } from "../utils.js";
import { openConfirmDialog } from "../ui.js";

export function renderAdminPage(container, ctx) {
  const isAdmin = ctx.profile?.role === "admin";
  let activeTab = "drinks";
  let errorMsg = null;
  let loading = true;

  let drinks = [];
  let drinkForm = { id: null, name: "", category: "", active: true };
  let deletingCategory = null;

  let tables = [];
  let tableForm = { id: null, name: "", active: true };

  let users = [];

  const loadTab = async () => {
    loading = true;
    errorMsg = null;
    draw();

    if (activeTab === "drinks") {
      const { data, error } = await select("drinks", { order: "category.asc,name.asc" });
      if (error) errorMsg = formatErrorMessage(error.message, "Getränke konnten nicht geladen werden.");
      else drinks = data ?? [];
    } else if (activeTab === "tables") {
      const { data, error } = await select("tables");
      if (error) errorMsg = formatErrorMessage(error.message, "Tische konnten nicht geladen werden.");
      else tables = (data ?? []).sort((a, b) => compareTableNames(a.name, b.name));
    } else if (activeTab === "users") {
      const { data, error } = await select("profiles", { order: "created_at.desc" });
      if (error) errorMsg = formatErrorMessage(error.message, "Benutzer konnten nicht geladen werden.");
      else users = data ?? [];
    }
    loading = false;
    draw();
  };

  const drawDrinksTab = () => {
    const categories = Array.from(new Set(drinks.map((d) => d.category))).sort();
    return `
      <form class="panel" data-drink-form>
        <h2 class="panel-title">${drinkForm.id ? "Getränk bearbeiten" : "Neues Getränk"}</h2>
        <div class="form-grid">
          <label class="field">Name
            <input type="text" name="name" value="${escapeHtml(drinkForm.name)}" placeholder="z. B. Hugo" required />
          </label>
          <label class="field">Kategorie
            <input type="text" name="category" list="cat-list" value="${escapeHtml(
              drinkForm.category
            )}" placeholder="z. B. Cocktails" required />
            <datalist id="cat-list">
              ${categories.map((c) => `<option value="${escapeHtml(c)}"></option>`).join("")}
            </datalist>
          </label>
          <label class="checkbox-row">
            <input type="checkbox" name="active" ${drinkForm.active ? "checked" : ""} />
            Aktiv (im Kellner-Picker sichtbar)
          </label>
        </div>
        <div class="form-actions">
          <button type="submit" class="btn btn-primary">${drinkForm.id ? "Speichern" : "Hinzufügen"}</button>
          ${
            drinkForm.id
              ? `<button type="button" class="btn btn-ghost" data-cancel-drink>Abbrechen</button>`
              : ""
          }
        </div>
      </form>

      ${
        loading
          ? `<div class="page-loading">Lädt Getränke …</div>`
          : categories
              .map(
                (cat) => `
            <section style="display:flex;flex-direction:column;gap:8px">
              <div class="section-head">
                <h3 class="section-title">${escapeHtml(cat)}</h3>
                <button type="button" class="btn btn-ghost btn-sm" data-ask-del-cat="${escapeHtml(
                  cat
                )}">Kategorie löschen</button>
              </div>
              ${
                deletingCategory === cat
                  ? `
                <div class="category-delete-box">
                  <p style="margin:0">Kategorie „${escapeHtml(
                    cat
                  )}“ und alle Getränke darin wirklich löschen?</p>
                  <div class="form-actions">
                    <button type="button" class="btn btn-danger btn-sm" data-del-cat-all="${escapeHtml(
                      cat
                    )}">Komplett (inkl. Historie)</button>
                    <button type="button" class="btn btn-ghost btn-sm" data-del-cat-only="${escapeHtml(
                      cat
                    )}">Nur Getränke (Historie bleibt)</button>
                    <button type="button" class="btn btn-ghost btn-sm" data-cancel-del-cat>Abbrechen</button>
                  </div>
                </div>
              `
                  : ""
              }
              ${drinks
                .filter((d) => d.category === cat)
                .map(
                  (d) => `
                <div class="admin-row">
                  <div class="admin-row-info">
                    <strong class="${d.active ? "" : "inactive"}">${escapeHtml(d.name)}</strong>
                    ${!d.active ? `<span class="badge">inaktiv</span>` : ""}
                  </div>
                  <div class="admin-row-actions">
                    <button type="button" class="btn btn-ghost btn-sm" data-toggle-drink="${escapeHtml(
                      d.id
                    )}">${d.active ? "Deaktivieren" : "Aktivieren"}</button>
                    <button type="button" class="btn btn-ghost btn-sm" data-edit-drink="${escapeHtml(
                      d.id
                    )}">Bearbeiten</button>
                    <button type="button" class="btn btn-danger btn-sm" data-del-drink="${escapeHtml(
                      d.id
                    )}">Löschen</button>
                  </div>
                </div>
              `
                )
                .join("")}
            </section>
          `
              )
              .join("")
      }
    `;
  };

  const drawTablesTab = () => `
    <form class="panel" data-table-form>
      <h2 class="panel-title">${tableForm.id ? "Tisch bearbeiten" : "Neuer Tisch"}</h2>
      <div class="form-grid">
        <label class="field">Name
          <input type="text" name="name" value="${escapeHtml(tableForm.name)}" placeholder="z. B. Tisch 13" required />
        </label>
        <label class="checkbox-row">
          <input type="checkbox" name="active" ${tableForm.active ? "checked" : ""} />
          Aktiv (im Kellner-Picker sichtbar)
        </label>
      </div>
      <div class="form-actions">
        <button type="submit" class="btn btn-primary">${tableForm.id ? "Speichern" : "Hinzufügen"}</button>
        ${
          tableForm.id
            ? `<button type="button" class="btn btn-ghost" data-cancel-table>Abbrechen</button>`
            : ""
        }
      </div>
    </form>

    ${
      loading
        ? `<div class="page-loading">Lädt Tische …</div>`
        : tables
            .map((t) => {
              const fixed = t.name === "Kein Tisch";
              return `
                <div class="admin-row">
                  <div class="admin-row-info">
                    <strong class="${t.active ? "" : "inactive"}">${escapeHtml(t.name)}</strong>
                    ${fixed ? `<span class="badge">fest</span>` : ""}
                    ${!t.active ? `<span class="badge">inaktiv</span>` : ""}
                  </div>
                  <div class="admin-row-actions">
                    <button type="button" class="btn btn-ghost btn-sm" data-toggle-table="${escapeHtml(
                      t.id
                    )}" ${fixed ? "disabled" : ""}>${t.active ? "Deaktivieren" : "Aktivieren"}</button>
                    <button type="button" class="btn btn-ghost btn-sm" data-edit-table="${escapeHtml(
                      t.id
                    )}" ${fixed ? "disabled" : ""}>Bearbeiten</button>
                  </div>
                </div>
              `;
            })
            .join("")
    }
  `;

  const drawUsersTab = () =>
    loading
      ? `<div class="page-loading">Lädt Benutzer …</div>`
      : `
    <div class="table-scroll">
      <table class="user-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>E-Mail</th>
            <th>Rolle</th>
            <th>Startseite</th>
            <th>Erstellt</th>
          </tr>
        </thead>
        <tbody>
          ${users
            .map(
              (u) => `
            <tr>
              <td>${escapeHtml(u.name ?? "–")}</td>
              <td>${escapeHtml(u.email ?? "–")}</td>
              <td>
                <select data-user-role="${escapeHtml(u.id)}">
                  ${Object.keys(ROLE_LABELS)
                    .map(
                      (r) =>
                        `<option value="${r}" ${u.role === r ? "selected" : ""}>${escapeHtml(
                          ROLE_LABELS[r]
                        )}</option>`
                    )
                    .join("")}
                </select>
              </td>
              <td>
                <select data-user-view="${escapeHtml(u.id)}">
                  <option value="kellner" ${u.default_view === "kellner" ? "selected" : ""}>Kellner</option>
                  <option value="barkeeper" ${u.default_view === "barkeeper" ? "selected" : ""}>Barkeeper</option>
                </select>
              </td>
              <td>${escapeHtml(formatShortDate(u.created_at))}</td>
            </tr>
          `
            )
            .join("")}
        </tbody>
      </table>
    </div>
  `;

  const draw = () => {
    const content =
      activeTab === "drinks"
        ? drawDrinksTab()
        : activeTab === "users"
        ? drawUsersTab()
        : drawTablesTab();

    container.innerHTML = `
      <div class="page">
        <h1 class="page-title">${isAdmin ? "Admin" : "Getränke"}</h1>
        <div class="admin-tabs">
          <button type="button" class="admin-tab ${activeTab === "drinks" ? "active" : ""}" data-tab="drinks">Getränke</button>
          ${
            isAdmin
              ? `<button type="button" class="admin-tab ${activeTab === "users" ? "active" : ""}" data-tab="users">User</button>
                 <button type="button" class="admin-tab ${activeTab === "tables" ? "active" : ""}" data-tab="tables">Tische</button>`
              : ""
          }
        </div>
        ${errorMsg ? `<div class="alert-error">${escapeHtml(errorMsg)}</div>` : ""}
        ${content}
      </div>
    `;

    container.querySelectorAll("[data-tab]").forEach((btn) =>
      btn.addEventListener("click", () => {
        activeTab = btn.dataset.tab;
        loadTab();
      })
    );

    // Getränke-Events
    const drinkFormEl = container.querySelector("[data-drink-form]");
    if (drinkFormEl) {
      drinkFormEl.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData(drinkFormEl);
        const payload = {
          name: String(fd.get("name") ?? "").trim(),
          category: String(fd.get("category") ?? "").trim(),
          active: Boolean(fd.get("active")),
        };
        if (!payload.name || !payload.category) {
          errorMsg = "Bitte Name und Kategorie angeben.";
          draw();
          return;
        }
        const res = drinkForm.id
          ? await update("drinks", { id: `eq.${drinkForm.id}` }, payload)
          : await insert("drinks", payload);
        if (res.error) {
          errorMsg = res.error.message;
          draw();
          return;
        }
        drinkForm = { id: null, name: "", category: "", active: true };
        loadTab();
      });
    }

    const cancelDrink = container.querySelector("[data-cancel-drink]");
    if (cancelDrink) {
      cancelDrink.addEventListener("click", () => {
        drinkForm = { id: null, name: "", category: "", active: true };
        draw();
      });
    }

    container.querySelectorAll("[data-edit-drink]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const d = drinks.find((item) => item.id === btn.dataset.editDrink);
        if (!d) return;
        drinkForm = { id: d.id, name: d.name, category: d.category, active: d.active };
        window.scrollTo({ top: 0, behavior: "smooth" });
        draw();
      })
    );

    container.querySelectorAll("[data-toggle-drink]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const d = drinks.find((item) => item.id === btn.dataset.toggleDrink);
        if (!d) return;
        await update("drinks", { id: `eq.${d.id}` }, { active: !d.active });
        loadTab();
      })
    );

    container.querySelectorAll("[data-del-drink]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const d = drinks.find((item) => item.id === btn.dataset.delDrink);
        if (!d) return;
        const ok = await openConfirmDialog({
          title: `„${d.name}“ löschen?`,
          message: "Das Getränk wird gelöscht. Bereits getätigte Bestellungen behalten den Namen.",
          confirmLabel: "Löschen",
        });
        if (!ok) return;
        const { error } = await remove("drinks", { id: `eq.${d.id}` });
        if (error) {
          errorMsg =
            error.code === "23503"
              ? "Dieses Getränk wurde bereits bestellt und kann nicht gelöscht werden. Deaktiviere es stattdessen."
              : error.message;
          draw();
          return;
        }
        loadTab();
      })
    );

    container.querySelectorAll("[data-ask-del-cat]").forEach((btn) =>
      btn.addEventListener("click", () => {
        deletingCategory = btn.dataset.askDelCat;
        draw();
      })
    );
    const cancelCat = container.querySelector("[data-cancel-del-cat]");
    if (cancelCat) {
      cancelCat.addEventListener("click", () => {
        deletingCategory = null;
        draw();
      });
    }
    container.querySelectorAll("[data-del-cat-only]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const { error } = await remove("drinks", { category: `eq.${btn.dataset.delCatOnly}` });
        if (error) {
          errorMsg =
            error.code === "23503"
              ? "Bestellte Getränke dieser Kategorie können nicht gelöscht werden. Nutze „Komplett (inkl. Historie)“."
              : error.message;
          draw();
          return;
        }
        deletingCategory = null;
        loadTab();
      })
    );
    container.querySelectorAll("[data-del-cat-all]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const { error } = await rpc("delete_category", { p_category: btn.dataset.delCatAll });
        if (error) {
          errorMsg = error.message;
          draw();
          return;
        }
        deletingCategory = null;
        loadTab();
      })
    );

    // Tische-Events
    const tableFormEl = container.querySelector("[data-table-form]");
    if (tableFormEl) {
      tableFormEl.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData(tableFormEl);
        const payload = {
          name: String(fd.get("name") ?? "").trim(),
          active: Boolean(fd.get("active")),
        };
        if (!payload.name) {
          errorMsg = "Bitte einen Namen angeben.";
          draw();
          return;
        }
        const res = tableForm.id
          ? await update("tables", { id: `eq.${tableForm.id}` }, payload)
          : await insert("tables", payload);
        if (res.error) {
          errorMsg = res.error.message;
          draw();
          return;
        }
        tableForm = { id: null, name: "", active: true };
        loadTab();
      });
    }

    const cancelTable = container.querySelector("[data-cancel-table]");
    if (cancelTable) {
      cancelTable.addEventListener("click", () => {
        tableForm = { id: null, name: "", active: true };
        draw();
      });
    }

    container.querySelectorAll("[data-edit-table]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const t = tables.find((item) => item.id === btn.dataset.editTable);
        if (!t) return;
        tableForm = { id: t.id, name: t.name, active: t.active };
        window.scrollTo({ top: 0, behavior: "smooth" });
        draw();
      })
    );

    container.querySelectorAll("[data-toggle-table]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const t = tables.find((item) => item.id === btn.dataset.toggleTable);
        if (!t) return;
        await update("tables", { id: `eq.${t.id}` }, { active: !t.active });
        loadTab();
      })
    );

    // User-Events
    container.querySelectorAll("[data-user-role]").forEach((sel) =>
      sel.addEventListener("change", async () => {
        const userId = sel.dataset.userRole;
        const newRole = sel.value;
        const user = users.find((u) => u.id === userId);
        if (!user || user.role === newRole) return;

        if (userId === ctx.profile?.id && newRole !== "admin") {
          const ok = await openConfirmDialog({
            title: "Admin-Rechte entziehen?",
            message: "Du entziehst dir selbst die Admin-Rechte. Fortfahren?",
            confirmLabel: "Entziehen",
            cancelLabel: "Abbrechen",
            variant: "danger",
          });
          if (!ok) {
            sel.value = user.role;
            return;
          }
        }
        const { error } = await update("profiles", { id: `eq.${userId}` }, { role: newRole });
        if (error) errorMsg = error.message;
        loadTab();
      })
    );

    container.querySelectorAll("[data-user-view]").forEach((sel) =>
      sel.addEventListener("change", async () => {
        const { error } = await update(
          "profiles",
          { id: `eq.${sel.dataset.userView}` },
          { default_view: sel.value }
        );
        if (error) errorMsg = error.message;
        loadTab();
      })
    );
  };

  loadTab();
}
