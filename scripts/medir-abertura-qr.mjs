// Mede somente consultas públicas; não abre visita, comanda ou pagamento.
import fs from "node:fs";
const origem = "https://cardapio-pedrao-lanches.vercel.app";
const medidas = [];
for (const [etapa, caminho, dados] of [
  ["Disponibilidade do envio", "/api/pedido-publico"],
  ["Estado da mesa - primeira consulta", "/api/mesa-publica", { acao: "estado", mesa: 20 }],
  ["Estado da mesa - repetição 1", "/api/mesa-publica", { acao: "estado", mesa: 20 }],
  ["Estado da mesa - repetição 2", "/api/mesa-publica", { acao: "estado", mesa: 20 }],
  ["Disponibilidade da conta", "/api/acesso-cliente"],
]) {
  const inicio = performance.now();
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
  await r.arrayBuffer();
  medidas.push({ etapa, status: r.status, milissegundos: Math.round(performance.now() - inicio) });
}
const resultado = {
  conferidoEmUTC: new Date().toISOString(),
  medidas,
  limites:
    "Tempo da API visto deste computador nesta amostra; não inclui imagens, scripts, autenticação do navegador ou rede do celular. A consulta estado pode atualizar contadores de proteção.",
};
fs.writeFileSync("tests/tempos-abertura-qr.json", JSON.stringify(resultado, null, 2) + "\n");
console.log(JSON.stringify(resultado, null, 2));
