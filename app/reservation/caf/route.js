import { randomBytes } from "node:crypto";

export function GET() {
  const nonce = randomBytes(18).toString("base64");
  return new Response(`<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Mes informations CAF · ColoCrew</title>
  <style nonce="${nonce}">
    * { box-sizing: border-box; }
    body { margin: 0; background: #f7f3fa; color: #24173d; font: 1rem/1.55 system-ui, sans-serif; }
    main { width: min(34rem, calc(100% - 2rem)); margin: clamp(1.5rem, 8vh, 5rem) auto; padding: clamp(1rem, 5vw, 2rem); background: white; border: 1px solid #e6ddeb; border-radius: 1rem; }
    h1 { font-size: clamp(1.5rem, 5vw, 1.875rem); line-height: 1.2; margin: .25rem 0 1rem; }
    p { margin: 0 0 1rem; }
    form { display: grid; gap: 1rem; }
    [hidden] { display: none; }
    label { display: grid; gap: .25rem; font-weight: 650; }
    input { width: 100%; padding: .7rem; border: 1px solid #aa9bbd; border-radius: .5rem; font: inherit; }
    button { justify-self: start; padding: .7rem 1rem; border: 0; border-radius: 2rem; background: #a82d61; color: white; font: inherit; font-weight: 700; cursor: pointer; }
    button:disabled { opacity: .6; }
    #error { color: #9f2345; }
    .brand { margin: 0 0 .25rem; color: #96315e; font-weight: 800; }
  </style>
</head>
<body>
  <main>
    <p class="brand">ColoCrew</p>
    <h1>Mes informations CAF</h1>
    <p id="status" role="status">Chargement…</p>
    <p id="error" role="alert" hidden></p>
    <form hidden>
      <p>Renseignez les informations manquantes pour permettre à ColoCrew de vérifier vos droits.</p>
      <label id="qf-label">Quotient familial (€)
        <input id="qf" inputmode="decimal" maxlength="9">
      </label>
      <label id="number-label">Numéro d’allocataire CAF
        <input id="number" inputmode="numeric" maxlength="10">
      </label>
      <button type="submit">Transmettre à ColoCrew</button>
    </form>
  </main>
  <script type="module" nonce="${nonce}">
    const token = location.hash.slice(1);
    const form = document.querySelector("form");
    const button = form.querySelector("button");
    const statusMessage = document.getElementById("status");
    const error = document.getElementById("error");
    const qf = document.getElementById("qf");
    const number = document.getElementById("number");

    function show(result, keepForm = false) {
      statusMessage.hidden = !result.complete;
      statusMessage.textContent = result.complete
        ? "Merci ! Vos informations sont à jour dans votre dossier. L’équipe ColoCrew vérifiera si une aide peut s’appliquer." : "";
      error.hidden = !result.error;
      error.textContent = result.error || "";
      if (result.fields) {
        qf.required = Boolean(result.fields.qf);
        number.required = Boolean(result.fields.number);
        document.getElementById("qf-label").hidden = !qf.required;
        document.getElementById("number-label").hidden = !number.required;
      }
      form.hidden = !result.fields && !(keepForm || result.transient);
      if (result.complete) form.reset();
    }

    async function request(data) {
      const response = await fetch("/api/reservation-caf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, ...data }),
      });
      return { ...await response.json(), transient: response.status >= 500 };
    }

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      button.disabled = true;
      button.textContent = "Transmission…";
      try {
        const result = await request({ submit: true, qf: qf.value, number: number.value });
        show(result);
      } catch {
        show({ error: "Envoi interrompu. Réessayez dans quelques instants." }, true);
      } finally {
        button.disabled = false;
        button.textContent = "Transmettre à ColoCrew";
      }
    });

    request({}).then(show).catch(() => show({ error: "Le formulaire est temporairement indisponible." }));
  </script>
</body>
</html>`, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`,
    },
  });
}
