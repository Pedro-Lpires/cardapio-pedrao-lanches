// Conferências públicas: não usa a ação salvar, credenciais, WhatsApp ou pagamentos reais.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
const origem = "https://cardapio-pedrao-lanches.vercel.app";
const resultados = [];
async function solicitar(caminho, dados) {
  const r = await fetch(origem + caminho, {
    signal: AbortSignal.timeout(30000),
    ...(dados
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(dados),
        }
      : {}),
  });
  const texto = await r.text();
  let body;
  try {
    body = JSON.parse(texto);
  } catch {
    body = null;
  }
  return { status: r.status, body, texto };
}
for (const [tipo, quantidade, esperado] of [
  ["industrial", 1, 18],
  ["artesanal", 1, 25],
  ["artesanal", 2, 50],
]) {
  const r = await solicitar("/api/pedido-publico", {
    acao: "conferir",
    pedido: {
      tipo: "Retirada",
      nome: "TESTE CODEX",
      telefone: "11900000000",
      pagamento: "Pix",
      itens: [{ nome: "Baguncinha", tipo, quantidade, preco: 0.01, subtotal: 0.01 }],
    },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(
    r.body.pedido.valorTotal,
    esperado,
    "O servidor deve reconstruir o preço do catálogo",
  );
  resultados.push({
    teste: `Baguncinha ${tipo} x${quantidade}, preço adulterado no navegador`,
    status: r.status,
    total: esperado,
  });
}
const privado = await solicitar("/api/pedido-publico", { acao: "perfil" });
assert.equal(privado.status, 401);
resultados.push({ teste: "Perfil privado sem login", status: privado.status });
const mesa = await solicitar("/api/mesa-publica", { acao: "estado", mesa: 20 });
assert.equal(mesa.status, 200);
assert.equal(mesa.body.mesa.numero, 20);
resultados.push({ teste: "Consultar mesa 20 sem criar visita ou comanda", status: mesa.status });
const online = await solicitar("/api/pagamentos-online");
resultados.push({
  teste: "Disponibilidade de pagamentos online publicados",
  status: online.status,
  disponivel: online.body?.disponivel === true,
});
const versoes = [];
for (const arquivo of [
  "js/script.js",
  "js/cupons-rank.js",
  "js/atendente.js",
  "js/loja-publica-ui.js",
]) {
  const remoto = await solicitar("/" + arquivo);
  assert.equal(remoto.status, 200);
  const normalizar = (s) => s.replace(/\r\n/g, "\n");
  const hash = (s) => createHash("sha256").update(normalizar(s)).digest("hex");
  versoes.push({
    arquivo,
    igualAoLocal: hash(remoto.texto) === hash(fs.readFileSync(arquivo, "utf8")),
  });
}
const relatorio = {
  conferidoEmUTC: new Date().toISOString(),
  origem,
  resultados,
  versoes,
  limites:
    "Somente cotações e consultas públicas. Nenhum pedido, visita, recebimento ou cancelamento real criado. As APIs podem atualizar contadores internos de proteção. Não mede leituras faturadas por pedido.",
};
fs.writeFileSync(
  "tests/resultados-producao-publica.json",
  JSON.stringify(relatorio, null, 2) + "\n",
);
console.log(JSON.stringify(relatorio, null, 2));
