const fs = require("node:fs");
const path = require("node:path");

const raiz = path.join(__dirname, "../..");
const saida = path.join(raiz, "public");
const paginasFirebase = new Set([
  "admin.html",
  "atendente.html",
  "autoatendimento.html",
  "cozinha.html",
  "financeiro.html",
  "index.html",
  "painel-atendente.html",
  "recuperar-acesso.html",
]);

function tagFirebasePreview() {
  if (process.env.VERCEL_ENV !== "preview") return "";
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
  return `<script>globalThis.firebaseConfigPreview = ${config};</script>`;
}

const tag = tagFirebasePreview();
fs.mkdirSync(saida, { recursive: true });
for (const pasta of ["css", "fonts", "images", "js"])
  fs.cpSync(path.join(raiz, pasta), path.join(saida, pasta), { recursive: true });
for (const recurso of ["robots.txt", "sitemap.xml"])
  fs.copyFileSync(path.join(raiz, recurso), path.join(saida, recurso));
for (const arquivo of fs.readdirSync(raiz).filter((nome) => nome.endsWith(".html"))) {
  const origem = path.join(raiz, arquivo);
  const destino = path.join(saida, arquivo);
  if (tag && paginasFirebase.has(arquivo)) {
    const html = fs.readFileSync(origem, "utf8");
    if (!/<head>/i.test(html)) throw new Error(`Cabeçalho HTML não encontrado em ${arquivo}.`);
    fs.writeFileSync(
      destino,
      html.replace(/<head>/i, (head) => `${head}\n    ${tag}`),
    );
  } else fs.copyFileSync(origem, destino);
}
