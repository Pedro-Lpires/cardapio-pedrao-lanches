const assert = require("node:assert/strict");
const fs = require("node:fs"),
  vm = require("node:vm");
const { criarBancoMedido } = require("./banco-medido.cjs");
const {
  diasIndiceFinanceiroUI,
  comIndiceFinanceiroUI,
  consultarPeriodoIndiceFinanceiroUI,
} = require("../js/financeiro-indice.js");
const { limitesPeriodoFinanceiro } = require("../js/financeiro-calculos.js");
const em = (s) => Date.parse(s + "-04:00");
(async () => {
  assert.deepEqual(diasIndiceFinanceiroUI({ dataMs: em("2026-11-25T09:59:59") }), ["2026-11-24"]);
  assert.deepEqual(diasIndiceFinanceiroUI({ dataMs: em("2026-11-25T10:00:00") }), ["2026-11-25"]);
  assert.deepEqual(
    diasIndiceFinanceiroUI({
      diasConsultaFinanceiro: ["2026-11-20"],
      criadoEm: "2026-11-21T20:00:00Z",
      pagamentos: [{ pagoEm: em("2026-11-25T11:00:00") }],
      recebimentosPedido: [{ criadoEmMs: em("2026-11-26T06:00:00") }],
    }),
    ["2026-11-20", "2026-11-21", "2026-11-25"],
  );
  assert.deepEqual(diasIndiceFinanceiroUI({ criadoEm: null, data: "inválida" }), []);
  // Começo sem migração dos testes antigos: as vendas novas continuam consultáveis
  // quando já tiver passado um mês, inclusive com a conta encerrada.
  const inicioReal = criarBancoMedido({
    "config/indiceFinanceiro": { versao: 1, pronto: true },
    "pedidos/teste-anterior": { dataMs: em("2026-12-05T19:00:00"), valorTotal: 999 },
    "pedidos/venda-nova": comIndiceFinanceiroUI({
      dataMs: em("2026-12-05T20:00:00"),
      valorTotal: 40,
      pagamentos: [{ forma: "Pix", valorPago: 40, pagoEm: em("2026-12-05T20:01:00") }],
    }),
    "comandas/mesa-encerrada": comIndiceFinanceiroUI({
      criadoEmMs: em("2026-12-06T03:00:00"),
      fechadoEm: em("2026-12-06T04:00:00"),
      status: "fechada",
      valorTotal: 28,
    }),
  });
  const relogioOriginal = Date.now;
  let historicoNovo;
  try {
    Date.now = () => em("2027-01-05T12:00:00");
    historicoNovo = await consultarPeriodoIndiceFinanceiroUI(
      inicioReal,
      limitesPeriodoFinanceiro("2026-12-05"),
    );
  } finally {
    Date.now = relogioOriginal;
  }
  assert.deepEqual(
    historicoNovo[0].docs.map((d) => d.id),
    ["venda-nova"],
  );
  assert.equal(historicoNovo[0].docs[0].data().pagamentos[0].valorPago, 40);
  assert.deepEqual(
    historicoNovo[1].docs.map((d) => d.id),
    ["mesa-encerrada"],
  );
  assert.equal(inicioReal.medidas.leiturasMinimas, 3);
  assert.equal(inicioReal.medidas.gravacoes, 0);
  const antigo = {
    criadoEm: em("2026-11-20T20:00:00"),
    pagamentos: [{ valorPago: 10, pagoEm: em("2026-11-25T11:00:00") }],
    pedidoOrigemId: "origem",
    valorTotal: 30,
  };
  const registros = {
    "config/indiceFinanceiro": { versao: 1, pronto: true },
    "comandas/parcial": comIndiceFinanceiroUI(antigo),
    "pedidos/origem": comIndiceFinanceiroUI({ dataMs: em("2026-11-20T20:00:00"), tipo: "Local" }),
    "pedidos/anonimo": comIndiceFinanceiroUI({
      dataMs: em("2026-11-25T11:00:00"),
      vinculadoComanda: true,
    }),
  };
  for (let i = 0; i < 1000; i++)
    registros["pedidos/antigo-" + i] = comIndiceFinanceiroUI({ dataMs: em("2026-01-01T18:00:00") });
  const db = criarBancoMedido(registros);
  let [pedidos, comandas] = await consultarPeriodoIndiceFinanceiroUI(
    db,
    limitesPeriodoFinanceiro("2026-11-25"),
  );
  assert.equal(
    pedidos.docs.length,
    2,
    "Pagamento tardio carrega só a origem exata, além do pedido do dia",
  );
  assert.equal(comandas.docs.length, 1);
  assert.equal(db.medidas.leiturasMinimas, 4);
  assert.deepEqual(db.dados.get("comandas/parcial").pagamentos, antigo.pagamentos);
  db.zerar();
  [pedidos, comandas] = await consultarPeriodoIndiceFinanceiroUI(
    db,
    limitesPeriodoFinanceiro("2026-11-25", "mes"),
  );
  assert.equal(pedidos.docs.length, 2);
  assert.equal(db.medidas.gravacoes, 0);
  db.dados.set("pedidos/varios-dias", { diasConsultaFinanceiro: ["2026-01-01", "2026-12-31"] });
  [pedidos] = await consultarPeriodoIndiceFinanceiroUI(
    db,
    limitesPeriodoFinanceiro("2026-11-25", "ano"),
  );
  assert.equal(
    pedidos.docs.filter((d) => d.id === "varios-dias").length,
    1,
    "Lotes de 30 dias não duplicam vendas",
  );
  db.dados.delete("config/indiceFinanceiro");
  db.zerar();
  await assert.rejects(
    () => consultarPeriodoIndiceFinanceiroUI(db, limitesPeriodoFinanceiro("2026-11-25")),
    (e) => e.preparacaoFinanceiro === true,
  );
  assert.equal(
    db.medidas.leiturasMinimas,
    1,
    "Sem índice não recorre à leitura de todo o histórico",
  );
  const campos = ["Cliente Fictício", "00000000000"];
  const ctx = vm.createContext({
    db,
    solicitarEntradaOperacao: async () => campos.shift(),
    avisoOperacao() {},
  });
  vm.runInContext(fs.readFileSync("js/financeiro-indice.js", "utf8"), ctx);
  const fonte = fs.readFileSync("js/operacao.js", "utf8");
  vm.runInContext(
    fonte.slice(
      fonte.indexOf("function patchIndiceFinanceiroOperacao("),
      fonte.indexOf("const escaparOperacao"),
    ),
    ctx,
  );
  vm.runInContext(
    fonte.slice(
      fonte.indexOf("async function solicitarDocumentoClienteOperacao("),
      fonte.indexOf("// A cozinha acompanha apenas"),
    ),
    ctx,
  );
  await ctx.solicitarDocumentoClienteOperacao("pedidos", "origem");
  const fiscal = db.dados.get("pedidos/origem");
  assert.ok(fiscal.diasConsultaFinanceiro.includes("2026-11-20"));
  assert.equal(fiscal.solicitacaoFiscal.status, "pendente");
  assert.ok(
    fiscal.diasConsultaFinanceiro.includes(
      diasIndiceFinanceiroUI({ dataMs: fiscal.solicitacaoFiscal.solicitadaEm })[0],
    ),
  );
  // O atalho visual substitui novaComandaMesa; também precisa indexar a abertura.
  const manual = criarBancoMedido({
    "mesas/m1": { numero: 1, ocupada: false },
    "config/indiceFinanceiro": { versao: 1, pronto: true },
  });
  manual.batch = () => {
    const escritas = [];
    return {
      set: (r, d) => escritas.push(() => r.set(d)),
      update: (r, d) => escritas.push(() => r.update(d)),
      commit: async () => {
        for (const f of escritas) await f();
      },
    };
  };
  let aberta = "";
  const manualCtx = vm.createContext({
    db: manual,
    window: {},
    localStorage: { getItem: (k) => (k === "atendenteId" ? "pedro" : "Pedro") },
    dialogoOperacao: async () => "Cliente manual",
    lerMesaAtendenteUI: (id) => manual.collection("mesas").doc(id).get(),
    iniciarCarregamentoUI: () => () => {},
    abrirComandaVisual: async (id) => {
      aberta = id;
    },
    avisoOperacao: (s) => assert.fail(s),
  });
  vm.runInContext(fs.readFileSync("js/financeiro-indice.js", "utf8"), manualCtx);
  vm.runInContext(
    fonte.slice(
      fonte.indexOf("function patchIndiceFinanceiroOperacao("),
      fonte.indexOf("const escaparOperacao"),
    ),
    manualCtx,
  );
  const interfaceFonte = fs.readFileSync("js/app-ui.js", "utf8"),
    inicioManual = interfaceFonte.indexOf("const novasComandasEmAndamento");
  vm.runInContext(
    interfaceFonte.slice(inicioManual, interfaceFonte.indexOf("\n  };", inicioManual) + 6),
    manualCtx,
  );
  await Promise.all([
    manualCtx.window.novaComandaMesa("m1"),
    manualCtx.window.novaComandaMesa("m1"),
  ]);
  assert.equal(
    [...manual.dados.keys()].filter((caminho) => caminho.startsWith("comandas/")).length,
    1,
  );
  const criada = manual.dados.get("comandas/" + aberta);
  assert.equal(criada.atendenteNome, "Pedro");
  assert.equal(criada.valorTotal, 0);
  assert.ok(criada.diasConsultaFinanceiro.length === 1);
  const [, novasComandas] = await consultarPeriodoIndiceFinanceiroUI(
    manual,
    limitesPeriodoFinanceiro(criada.diasConsultaFinanceiro[0]),
  );
  assert.equal(
    novasComandas.docs.length,
    1,
    "Comanda manual ainda sem pagamento aparece no período",
  );
  console.log(
    "PASS: índice financeiro preserva virada das 10h, recebimentos em outras datas, anônimos, origem e deduplicação; mil vendas antigas não entram na consulta diária.",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
