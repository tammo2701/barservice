// Login- & Registrierungsseite (ohne hardcodierten Registrierungscode)
import { auth } from "../supabase.js";
import { escapeHtml } from "../utils.js";

export function renderLoginPage(container, ctx) {
  let mode = "login";
  let errorMsg = ctx.profileError ?? null;
  let infoMsg = null;
  let busy = false;

  const draw = () => {
    const isLogin = mode === "login";
    container.innerHTML = `
      <div class="auth-page">
        <form class="auth-card" data-auth-form>
          <h1>Barservice</h1>
          <p class="auth-subtitle">${
            isLogin
              ? "Melde dich an, um einem Event beizutreten."
              : "Erstelle ein Konto – benötigt wird der Registrierungscode."
          }</p>
          ${
            !isLogin
              ? `
            <label class="field">Name
              <input type="text" name="name" placeholder="Dein Name" autocomplete="name" />
            </label>
            <label class="field">Registrierungscode
              <input type="password" name="signup_code" placeholder="Code eingeben" required autocomplete="off" />
            </label>
          `
              : ""
          }
          <label class="field">E-Mail
            <input type="email" name="email" placeholder="name@bar.de" required autocomplete="email" />
          </label>
          <label class="field">Passwort
            <input type="password" name="password" placeholder="••••••••" required minlength="6" autocomplete="${
              isLogin ? "current-password" : "new-password"
            }" />
          </label>
          ${errorMsg ? `<div class="alert-error" role="alert">${escapeHtml(errorMsg)}</div>` : ""}
          ${infoMsg ? `<div class="alert-info" role="status">${escapeHtml(infoMsg)}</div>` : ""}
          <button type="submit" class="btn btn-primary" ${busy ? "disabled" : ""}>
            ${busy ? "Bitte warten …" : isLogin ? "Anmelden" : "Registrieren"}
          </button>
          <button type="button" class="btn btn-ghost" data-toggle-mode>
            ${isLogin ? "Noch kein Konto? Registrieren" : "Schon ein Konto? Anmelden"}
          </button>
          <a href="/tv" class="btn btn-ghost" data-nav>TV / Beamer</a>
        </form>
      </div>
    `;

    container.querySelector("[data-toggle-mode]").addEventListener("click", () => {
      mode = mode === "login" ? "signup" : "login";
      errorMsg = null;
      infoMsg = null;
      draw();
    });

    container.querySelector("[data-auth-form]").addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      const email = String(form.get("email") ?? "").trim();
      const password = String(form.get("password") ?? "");
      errorMsg = null;
      infoMsg = null;
      busy = true;
      draw();

      if (mode === "login") {
        const { error } = await auth.signInWithPassword(email, password);
        busy = false;
        if (error) {
          errorMsg = error.message;
          draw();
          return;
        }
        ctx.navigate("/select-event", { replace: true });
      } else {
        const name = String(form.get("name") ?? "").trim();
        const signupCode = String(form.get("signup_code") ?? "").trim();
        // Der Code wird serverseitig in Supabase geprüft (siehe supabase/security_check.sql)
        const { data, error } = await auth.signUp(email, password, {
          name,
          signup_code: signupCode,
        });
        busy = false;
        if (error) {
          errorMsg = error.message;
          draw();
          return;
        }
        if (!data.session) {
          infoMsg =
            "Registrierung abgeschlossen. Bitte bestätige deine E-Mail (siehe Postfach), dann kannst du dich anmelden.";
          draw();
          return;
        }
        ctx.navigate("/select-event", { replace: true });
      }
    });
  };

  draw();
}
