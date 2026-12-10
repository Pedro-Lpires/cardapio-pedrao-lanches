// Comparação de arquivos públicos; não cria visitas, pedidos ou pagamentos.
import fs from "node:fs";
import { createHash } from "node:crypto";
const origem = "https://cardapio-pedrao-lanches.vercel.app";
const arquivos = [
  "autoatendimento.html",
  "painel-atendente.html",
  "cozinha.html",
  "js/autoatendimento.js",
  "js/mesa-protegida-ui.js",
  "js/mesas-limpeza.js",
  "js/operacao.js",
];
const hash = (s) => createHash("sha256").update(s.replace(/\r\n/g, "\n")).digest("hex");
const versoes = [];
for (const arquivo of arquivos) {
  const r = await fetch(origem + "/" + arquivo, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw Error(`Falha ${r.status} ao consultar ${arquivo}`);
  versoes.push({
    arquivo,
    status: r.status,
    igualAoLocal: hash(await r.text()) === hash(fs.readFileSync(arquivo, "utf8")),
  });
}
const resultado = {
  conferidoEmUTC: new Date().toISOString(),
  origem,
  versoes,
  limites: "Arquivos estáticos públicos; não comprova gravação ou permissões do Firebase.",
};
fs.writeFileSync(
  "tests/versoes-autoatendimento-publicado.json",
  JSON.stringify(resultado, null, 2) + "\n",
);
console.log(JSON.stringify(resultado, null, 2));
