import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const destino = fs.mkdtempSync(path.join(os.tmpdir(), "pedrao-pagbank-sandbox-"));
const api = path.join(destino, "api");
fs.mkdirSync(api);
fs.cpSync(path.join(raiz, "api/_lib"), path.join(api, "_lib"), { recursive: true });
fs.cpSync(path.join(raiz, "js"), path.join(destino, "js"), { recursive: true });
fs.copyFileSync(
  path.join(raiz, "scripts/webhook-pagbank-sandbox.cjs"),
  path.join(api, "pagbank-notificacao.js"),
);
for (const nome of ["package.json", "package-lock.json"]) {
  fs.copyFileSync(path.join(raiz, nome), path.join(destino, nome));
}
fs.mkdirSync(path.join(destino, "public"));
fs.writeFileSync(path.join(destino, "public/robots.txt"), "User-agent: *\nDisallow: /\n");
fs.writeFileSync(
  path.join(destino, "vercel.json"),
  JSON.stringify(
    {
      framework: null,
      buildCommand: "",
      outputDirectory: "public",
      installCommand: "npm ci --omit=optional",
      functions: { "api/pagbank-notificacao.js": { maxDuration: 50 } },
    },
    null,
    2,
  ) + "\n",
);
console.info(destino);
