const fs = require("node:fs");
const path = require("node:path");

if (process.env.VERCEL_ENV === "preview") {
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const apiKey = process.env.FIREBASE_WEB_API_KEY?.trim();
  const appId = process.env.FIREBASE_WEB_APP_ID?.trim();
  const app = /^1:(\d+):web:[a-f\d]+$/.exec(appId || "");
  if (
    !/^[a-z][a-z\d-]{4,28}[a-z\d]$/.test(projectId || "") ||
    projectId === "pedrao-lanches" ||
    !apiKey ||
    !app
  )
    throw new Error("Configure o aplicativo Web de um projeto Firebase de teste na Preview.");

  const config = JSON.stringify({
    apiKey,
    authDomain: `${projectId}.firebaseapp.com`,
    projectId,
    messagingSenderId: app[1],
    appId,
  }).replace(/</g, "\\u003c");
  const tag = `<script>globalThis.firebaseConfigPreview = ${config};</script>`;
  const paginas = [
    "admin.html",
    "atendente.html",
    "autoatendimento.html",
    "cozinha.html",
    "financeiro.html",
    "index.html",
    "painel-atendente.html",
  ];
  for (const pagina of paginas) {
    const arquivo = path.join(__dirname, "../..", pagina);
    const html = fs.readFileSync(arquivo, "utf8");
    if (!/<head>/i.test(html)) throw new Error(`Cabeçalho HTML não encontrado em ${pagina}.`);
    fs.writeFileSync(
      arquivo,
      html.replace(/<head>/i, (head) => `${head}\n    ${tag}`),
    );
  }
}
