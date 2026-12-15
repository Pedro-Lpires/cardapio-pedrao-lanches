const assert = require("node:assert/strict");
const {
  montarPedidosHistoricoFinanceiroUI,
  calcularCalorEntregasUI,
} = require("../js/financeiro-pedidos-ui.js");
const { limitesPeriodoFinanceiro } = require("../js/financeiro-calculos.js");
const periodo = limitesPeriodoFinanceiro("2026-11-20");
const em = Date.parse("2026-11-20T20:00:00-04:00");
const pedidos = [
  {
    id: "entrega",
    dataMs: em,
    tipo: "Entrega",
    origem: "site_delivery",
    itens: [{ nome: "Baguncinha", quantidade: 2 }],
  },
  { id: "retirada", dataMs: em, tipo: "Retirada", origem: "atendente", atendenteNome: "Marco" },
  { id: "site-mesa", dataMs: em, tipo: "Local", origem: "site_delivery", comandaId: "mesa-site" },
  { id: "auto", dataMs: em, origem: "autoatendimento", comandaId: "auto" },
  {
    id: "madrugada",
    dataMs: Date.parse("2026-11-21T06:00:00-04:00"),
    tipo: "Retirada",
    origem: "site_delivery",
  },
  { id: "outro", dataMs: periodo.fim, tipo: "Entrega" },
  { id: "cancelado", dataMs: em, cancelado: true },
];
const comandas = [
  { id: "mesa-site", pedidoOrigemId: "site-mesa", criadoEm: em + 2000, mesa: 2, cliente: "Ana" },
  { id: "auto", criadoEmMs: em, origem: "autoatendimento", mesa: 3 },
  { id: "manual", criadoEm: em, mesa: 4, atendenteNome: "Marco" },
];
const historico = montarPedidosHistoricoFinanceiroUI(pedidos, comandas, periodo);
assert.equal(historico.registros.length, 7);
assert.ok(!historico.registros.some((r) => ["site-mesa", "outro"].includes(r.id)));
assert.equal(historico.registros.filter((r) => r.id === "auto").length, 1);
assert.equal(historico.registros.find((r) => r.id === "mesa-site").canalHistorico, "Site delivery");
assert.equal(historico.registros.find((r) => r.id === "auto").canalHistorico, "Autoatendimento");
assert.equal(historico.registros.find((r) => r.id === "manual").canalHistorico, "Atendimento");
assert.equal(historico.registros.find((r) => r.id === "retirada").atendenteNome, "Marco");
assert.ok(historico.registros.find((r) => r.id === "cancelado").cancelado);
const entrega = {
  tipo: "Entrega",
  canalHistorico: "Site delivery",
  localizacao: "https://loja.exemplo/localizacao.html?p=-15.553,-56.056",
  distanciaKm: 2.5,
};
const mapa = calcularCalorEntregasUI([
  entrega,
  { ...entrega, distanciaKm: 4 },
  { ...entrega, cancelado: true },
  { ...entrega, pagamentoAntecipado: true },
  { ...entrega, tipo: "Retirada" },
  { ...entrega, canalHistorico: "Atendimento" },
  { ...entrega, localizacao: "" },
]);
assert.deepEqual(mapa, {
  celulas: [{ x: 0, y: 0, total: 2 }],
  faixas: [1, 1, 0],
  total: 2,
  semGps: 1,
});
assert.ok(
  montarPedidosHistoricoFinanceiroUI(
    pedidos,
    comandas,
    limitesPeriodoFinanceiro("2026-11-20", "semana"),
  ).registros.length >= 7,
);
console.log(
  "PASS: histórico antigo por período, madrugada até 10h, origens, atendente, cancelamentos e vínculos sem duplicação.",
);
