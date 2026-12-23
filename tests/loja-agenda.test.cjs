const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const clone = (v) => JSON.parse(JSON.stringify(v));
const { taxaEntregaRegraUI } = require("../js/regras-entrega.js");
const {
  estadoCanalLojaUI,
  noiteLojaUI,
  precosNoiteLojaUI,
  precificarProdutoLojaUI,
  cardapioNoiteLojaUI,
  turnosCardapioLojaUI,
  politicaEntregaLojaUI,
  tipoPedidoDisponivelLojaUI,
} = require("../js/loja-regras.js");
const turnoEspecial = {
  canais: { site: null },
  excecoes: {
    "2026-12-25": {
      feriado: true,
      herdarHorario: true,
      precos: {
        produtos: {
          centavos: 500,
          categoria: "lanches",
          itens: [{ id: "especial", centavos: 900 }],
        },
      },
    },
  },
  feriados: {
    horario: { ativo: true, abre: "18:00", fecha: "04:00" },
    precos: { produtos: { centavos: 100 }, entrega: { centavos: 200, faixas: { 2: 1000 } } },
  },
};
const noiteNatal = Date.parse("2026-12-25T20:00:00-04:00");
const madrugadaNatal = Date.parse("2026-12-26T03:59:00-04:00");
const fimNatal = Date.parse("2026-12-26T04:00:00-04:00");
assert.equal(noiteLojaUI(turnoEspecial, madrugadaNatal).dia, "2026-12-25");
assert.equal(estadoCanalLojaUI(turnoEspecial, "site", fimNatal).aberta, false);
const folga = { excecoes: { "2026-12-01": { ativo: false } } };
assert.equal(noiteLojaUI(folga, Date.parse("2026-12-01T00:30:00-04:00")).dia, "2026-11-30");
assert.equal(noiteLojaUI(folga, Date.parse("2026-12-01T18:30:00-04:00")), null);
assert.equal(noiteLojaUI(folga, Date.parse("2026-12-02T00:30:00-04:00")), null);
assert.equal(noiteLojaUI(folga, Date.parse("2026-12-02T18:30:00-04:00")).dia, "2026-12-02");
const pNatal = precosNoiteLojaUI(turnoEspecial, madrugadaNatal);
const produtoNatal = { id: "lanche", categoria: "lanches", preco: 25, precoIndustrial: 18 };
assert.deepEqual(precificarProdutoLojaUI(produtoNatal, pNatal.produtos), {
  ...produtoNatal,
  preco: 30,
  precoIndustrial: 23,
});
assert.equal(
  precificarProdutoLojaUI({ ...produtoNatal, id: "especial" }, pNatal.produtos).preco,
  34,
);
assert.deepEqual(precosNoiteLojaUI(turnoEspecial, fimNatal), {});
assert.equal(taxaEntregaRegraUI(2, noiteNatal, pNatal.entrega), 11);
assert.equal(taxaEntregaRegraUI(3, noiteNatal, pNatal.entrega), 10);
assert.equal(taxaEntregaRegraUI(2, madrugadaNatal, pNatal.entrega), 12);
assert.throws(() => taxaEntregaRegraUI(4.01, madrugadaNatal, pNatal.entrega), /horário/);
const entregaNatal = turnoEspecial.excecoes["2026-12-25"];
entregaNatal.cardapio = ["especial", "combo"];
entregaNatal.entrega = {
  ativa: true,
  limiteKm: 4,
  modo: "faixas",
  faixas: { 2: 1000, 3: 1500, 4: 2000 },
};
turnoEspecial.entregaPadrao = { dia: { faixas: { 2: 800 }, porKm: 200 }, fimSemana: 100 };
assert.deepEqual(cardapioNoiteLojaUI(turnoEspecial, madrugadaNatal), ["especial", "combo"]);
assert.equal(cardapioNoiteLojaUI(turnoEspecial, fimNatal), null);
assert(
  turnosCardapioLojaUI(turnoEspecial, noiteNatal - 8 * 3600000).some((t) =>
    t.cardapio?.includes("combo"),
  ),
);
for (const [km, esperado] of [
  [1, 10],
  [2.01, 15],
  [3.01, 20],
]) {
  assert.equal(
    taxaEntregaRegraUI(km, noiteNatal, politicaEntregaLojaUI(turnoEspecial, noiteNatal)),
    esperado,
  );
  assert.equal(
    taxaEntregaRegraUI(km, madrugadaNatal, politicaEntregaLojaUI(turnoEspecial, madrugadaNatal)),
    esperado,
  );
}
assert.throws(
  () =>
    taxaEntregaRegraUI(4.01, madrugadaNatal, politicaEntregaLojaUI(turnoEspecial, madrugadaNatal)),
  /até 4 km/,
);
entregaNatal.entrega = { ativa: false };
assert.equal(tipoPedidoDisponivelLojaUI(turnoEspecial, "Entrega", madrugadaNatal), false);
assert.equal(tipoPedidoDisponivelLojaUI(turnoEspecial, "Retirada", madrugadaNatal), true);
assert.equal(tipoPedidoDisponivelLojaUI(turnoEspecial, "Entrega", fimNatal), true);
entregaNatal.entrega = { ativa: true, modo: "acrescimo", centavos: 300 };
turnoEspecial.tiposPedido = { entrega: false };
assert.equal(tipoPedidoDisponivelLojaUI(turnoEspecial, "Entrega", madrugadaNatal), true);
assert.equal(tipoPedidoDisponivelLojaUI(turnoEspecial, "Entrega", fimNatal), false);
assert.equal(
  taxaEntregaRegraUI(1, noiteNatal, politicaEntregaLojaUI(turnoEspecial, noiteNatal)),
  12,
);
assert.equal(
  taxaEntregaRegraUI(1, madrugadaNatal, politicaEntregaLojaUI(turnoEspecial, madrugadaNatal)),
  13,
);
const diaNormal = Date.parse("2026-12-28T18:00:00-04:00");
assert.equal(taxaEntregaRegraUI(1, diaNormal, politicaEntregaLojaUI(turnoEspecial, diaNormal)), 8);
class Elemento {
  constructor() {
    this.children = [];
    this.value = "";
    this.checked = false;
    this.isConnected = true;
    this.classList = { add() {} };
  }
  append(...filhos) {
    this.children.push(...filhos);
  }
  replaceChildren() {
    this.children = [];
  }
  remove() {
    this.removido = true;
  }
  addEventListener() {}
  focus() {}
}
let box,
  janelas = 0,
  dados = { aberta: true, canais: { site: true, mesa: true } };
function criarBox() {
  janelas++;
  const b = new Elemento();
  const campos = new Map();
  const acoes = ["alternar", "site", "programado"].map((acao) =>
    Object.assign(new Elemento(), { dataset: { acao } }),
  );
  const janela = {
    fechou: false,
    close() {
      this.fechou = true;
    },
    querySelectorAll: () => [],
    addEventListener() {},
  };
  b.closest = () => janela;
  b.querySelector = (seletor) => {
    if (seletor === '[data-acao="alternar"]') return acoes[0].removido ? null : acoes[0];
    if (!campos.has(seletor)) campos.set(seletor, new Elemento());
    return campos.get(seletor);
  };
  b.querySelectorAll = (seletor) =>
    seletor === "[data-hora-agenda]"
      ? []
      : seletor === "[data-acao]" || seletor === "button"
        ? acoes
        : Array.from({ length: 7 }, () => ({
            querySelector: (s) =>
              s === "[data-ativo]"
                ? { checked: true }
                : { value: s === "[data-abre]" ? "18:00" : "01:00" },
          }));
  return b;
}
const ref = {
  get: async () => ({ data: () => clone(dados) }),
  set: async (p) => {
    dados = { ...dados, ...clone(p) };
  },
};
const ctx = vm.createContext({
  financeiroLiberado: false,
  document: { createElement: () => new Elemento() },
  telaSuporteAdmin: () => (box = criarBox()),
  janelaProducaoOperacao: () => (box = criarBox()),
  escaparOperacao: String,
  serializarOperacao: JSON.stringify,
  db: {
    collection: () => ({ doc: () => ref }),
    runTransaction: async (fn) =>
      fn({
        get: ref.get,
        set: async (r, p) => {
          dados = clone(p);
        },
      }),
  },
});
vm.runInContext(fs.readFileSync("js/loja-regras.js", "utf8"), ctx);
vm.runInContext(fs.readFileSync("js/loja-admin-ui.js", "utf8"), ctx);
function textos(el) {
  return [el.textContent || "", ...el.children.map(textos)].join(" ");
}
async function testar() {
  await ctx.abrirAgendaLojaFinanceiroUI();
  assert.equal(janelas, 0, "Agenda exige financeiro liberado");
  await ctx.abrirControleLojaUI();
  assert.equal(box.querySelector("form").removido, true, "ADM normal só mantém controle rápido");
  ctx.financeiroLiberado = true;
  await ctx.abrirAgendaLojaFinanceiroUI();
  assert.ok(!box.querySelector("form").removido);
  const agendaSemPadrao = box;
  assert.match(box.querySelector("[data-resumo-feriados]").textContent, /ainda não definido/);
  box.querySelector("[data-data]").value = "2026-12-26";
  box.querySelector("[data-nome]").value = "Feriado teste";
  box.querySelector("[data-feriado]").checked = true;
  box.querySelector("[data-feriado]").onchange();
  const herdar = box.querySelector("[data-herdar-horario]");
  herdar.checked = true;
  herdar.onchange();
  box.querySelector("[data-adicionar]").onclick();
  assert.match(box.querySelector("[data-status]").textContent, /Defina o horário padrão/);
  box.querySelector("[data-feriados-data]").onclick();
  assert.match(box.innerHTML, /Salvar horário padrão/);
  const formPadrao = box.querySelector("form");
  formPadrao.querySelector = (seletor) => ({
    value: seletor === "[data-inicio]" ? "20:00" : "04:00",
  });
  await formPadrao.onsubmit({ preventDefault() {} });
  assert.equal(box.closest("dialog").fechou, true);
  assert.deepEqual(dados.feriados.horario, { ativo: true, abre: "20:00", fecha: "04:00" });
  assert.equal(dados.excecoes, undefined, "Salvar padrão não adiciona a data que está em edição");
  assert.match(
    agendaSemPadrao.querySelector("[data-resumo-herdado]").textContent,
    /20:00 às 04:00 do dia seguinte/,
  );
  agendaSemPadrao.querySelector("[data-adicionar]").onclick();
  const editarPrecos = ctx.editarPrecosNoiteLojaUI;
  ctx.editarPrecosNoiteLojaUI = (_precos, salvar) => salvar({ entrega: { centavos: 200 } });
  await agendaSemPadrao.querySelector("[data-precos-feriados]").onclick();
  ctx.editarPrecosNoiteLojaUI = editarPrecos;
  assert.equal(dados.feriados.precos.entrega.centavos, 200);
  assert.equal(dados.feriados.horario.fecha, "04:00");
  assert.equal(dados.excecoes, undefined, "Salvar frete de feriado não publica datas em rascunho");
  await agendaSemPadrao.querySelector("form").onsubmit({ preventDefault() {} });
  assert.equal(dados.excecoes["2026-12-26"].herdarHorario, true);
  assert.equal(noiteLojaUI(dados, Date.parse("2026-12-27T03:59:00-04:00")).dia, "2026-12-26");
  dados = { ...dados, excecoes: undefined };
  await ctx.abrirAgendaLojaFinanceiroUI();
  assert.ok(
    box.innerHTML.indexOf("data-cardapio-data") < box.innerHTML.indexOf("data-precos-data"),
  );
  for (const [data, nome, fim] of [
    ["2026-12-25", "Natal", "04:00"],
    ["2026-12-31", "Ano-Novo", "06:00"],
  ]) {
    box.querySelector("[data-data]").value = data;
    box.querySelector("[data-nome]").value = nome;
    box.querySelector("fieldset:last-of-type [data-abre]").value = "18:00";
    box.querySelector("fieldset:last-of-type [data-fecha]").value = fim;
    if (nome === "Natal") {
      const feriado = box.querySelector("[data-feriado]");
      feriado.checked = true;
      feriado.onchange();
      assert.equal(box.querySelector("[data-herdar-horario]").checked, false);
      ctx.editarCardapioDataLojaUI = (_cardapio, aplicar) => aplicar(["especial", "combo"]);
      box.querySelector("[data-cardapio-data]").onclick();
      ctx.editarPrecosNoiteLojaUI = (_precos, salvar, somenteItens, cardapio) => {
        assert.equal(somenteItens, true);
        assert.deepEqual(cardapio, ["especial", "combo"]);
        salvar({ produtos: { itens: [{ id: "especial", centavos: 500 }] } });
      };
      box.querySelector("[data-precos-data]").onclick();
      ctx.editarPrecosNoiteLojaUI = editarPrecos;
    }
    box.querySelector("[data-adicionar]").onclick();
  }
  assert.match(textos(box.querySelector("[data-excecoes]")), /Natal/);
  assert.match(textos(box.querySelector("[data-excecoes]")), /Ano-Novo/);
  assert.match(textos(box.querySelector("[data-excecoes]")), /ainda não salva/);
  assert.equal(dados.excecoes, undefined);
  await box.querySelector("form").onsubmit({ preventDefault() {} });
  assert.equal(Object.keys(dados.excecoes).length, 2);
  assert.equal(dados.excecoes["2026-12-25"].fecha, "04:00");
  assert.equal(dados.excecoes["2026-12-25"].herdarHorario, undefined);
  assert.deepEqual(dados.excecoes["2026-12-25"].cardapio, ["especial", "combo"]);
  assert.equal(dados.excecoes["2026-12-25"].precos.produtos.itens[0].centavos, 500);
  assert.equal(noiteLojaUI(dados, madrugadaNatal).dia, "2026-12-25");
  assert.equal(dados.excecoes["2026-12-31"].fecha, "06:00");
  assert.match(textos(box.querySelector("[data-excecoes]")), /✓ Programada/);
  assert.match(textos(box.querySelector("[data-excecoes]")), /26\/12\/2026/);
  assert.match(textos(box.querySelector("[data-excecoes]")), /01\/01\/2027/);
  assert.equal(dados.canais.site, true, "Salvar a agenda não altera o modo manual");
  await ctx.abrirAgendaLojaFinanceiroUI();
  const agenda = box.querySelector("[data-excecoes]");
  assert.match(textos(agenda), /Natal/);
  assert.match(textos(agenda), /Ano-Novo/);
  agenda.children[1].children[1].children[0].onclick();
  assert.equal(box.querySelector("[data-data]").value, "2026-12-25");
  assert.equal(box.querySelector("[data-nome]").value, "Natal");
  agenda.children[1].children[1].children[1].onclick();
  await box.querySelector("form").onsubmit({ preventDefault() {} });
  assert.deepEqual(Object.keys(dados.excecoes), ["2026-12-31"]);

  const camposItens = new Map();
  const editor = new Elemento();
  editor.querySelector = (chave) => {
    if (!camposItens.has(chave)) camposItens.set(chave, { dataset: {} });
    return camposItens.get(chave);
  };
  const criarJanela = ctx.janelaProducaoOperacao;
  ctx.janelaProducaoOperacao = () => {
    const janela = criarJanela();
    const consultar = janela.querySelector;
    janela.closest().dataset = {};
    janela.querySelector = (s) =>
      s === "[data-editor]"
        ? editor
        : s === "[data-editor] form"
          ? editor.querySelector("form")
          : consultar(s);
    const botaoItens = janela.querySelector("[data-produtos]");
    botaoItens.click = () => botaoItens.onclick();
    return janela;
  };
  ctx.carregarCatalogoConsultaFinanceiroUI = async () => ({
    docs: [
      ["especial", { nome: "Lanche da data", preco: 25, categoria: "lanches", ativo: true }],
      ["combo", { nome: "Combo da data", preco: 50, categoria: "combos", ativo: true }],
      ["coca", { nome: "Coca avulsa", preco: 10, categoria: "bebidas", ativo: true }],
    ].map(([id, produto]) => ({ id, data: () => produto })),
  });
  ctx.moedaOperacao = (valor) => "R$ " + Number(valor).toFixed(2);
  let ajustes;
  const precos = { produtos: { itens: [{ id: "coca", centavos: 100 }] } };
  ctx.editarPrecosNoiteLojaUI(precos, (r) => (ajustes = r), true, ["especial", "combo"]);
  await new Promise(setImmediate);
  assert.ok(editor.innerHTML.includes("Lanche da data · Artesanal · R$ 25.00"));
  assert.ok(editor.innerHTML.includes("Combo da data · Artesanal · R$ 50.00"));
  assert.doesNotMatch(editor.innerHTML, /Coca avulsa|cat:bebidas/);
  editor.querySelector("[data-alvo]").value = "variante:artesanal:especial";
  editor.querySelector("[data-valor]").value = "5";
  editor.querySelector("form").onsubmit({ preventDefault() {} });
  assert.equal(
    editor.querySelector("[data-ajuste-estado]").textContent,
    "✓ Lanche da data · Artesanal · R$ 30.00 no rascunho.",
  );
  assert.equal(editor.querySelector("[data-alvo]").value, "");
  assert.equal(editor.querySelector("[data-valor]").value, "");
  await box.querySelector("[data-concluir]").onclick();
  assert.deepEqual(clone(ajustes.produtos.itens), [
    { id: "coca", centavos: 100 },
    { id: "especial", variantes: { artesanal: 500 } },
  ]);
  ctx.editarPrecosNoiteLojaUI(precos, () => {}, true);
  await new Promise(setImmediate);
  assert.match(editor.innerHTML, /Coca avulsa/);
  assert.match(editor.innerHTML, /cat:bebidas/);
  console.log(
    "PASS: agenda no financeiro, madrugada, edição e remoção; os preços da data seguem o cardápio escolhido no rascunho.",
  );
}
testar().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});
