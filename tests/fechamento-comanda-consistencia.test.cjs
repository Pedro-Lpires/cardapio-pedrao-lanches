const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { mockDb } = require("./operacao.test.cjs");
const { exigePagamentoAntecipadoLojaUI } = require("../js/loja-regras.js");
const campos = new Map();
const tela = {
  isConnected: true,
  querySelector(seletor) {
    if (!campos.has(seletor)) campos.set(seletor, { replaceChildren() {} });
    return campos.get(seletor);
  },
  querySelectorAll() {
    return [...campos.values()];
  },
};
const area = { style: {}, innerHTML: "", scrollIntoView() {}, querySelector: () => tela };
const ctx = vm.createContext({
  console,
  document: { addEventListener() {}, getElementById: () => area },
  window: { addEventListener() {} },
  localStorage: { getItem: () => "teste" },
  sessionStorage: { getItem: () => "teste" },
  location: { search: "" },
  alert: (m) => {
    throw Error(m);
  },
});
vm.runInContext(fs.readFileSync("js/operacao.js", "utf8"), ctx);
vm.runInContext(fs.readFileSync("js/cupons-rank.js", "utf8"), ctx);
const fonte = fs.readFileSync("js/atendente.js", "utf8");
for (const nome of [
  "normalizarTextoCupomAtendente",
  "calcularDescontoCupomAtendente",
  "buscarCuponsElegiveisAtendente",
  "calcularFidelidadeClientePagamentoSeparado",
  "calcularFidelidadeComandaAtendente",
  "abrirFechamentoComanda",
  "abrirPagamentoTudoJunto",
  "abrirBeneficiosPagamentoSeparado",
  "procurarContaDaParteUI",
  "finalizarBeneficiosPagamentoSeparado",
]) {
  const inicio = fonte.search(new RegExp(`(?:async )?function ${nome}\\(`));
  const proxima = /\n(?:async )?function /g;
  proxima.lastIndex = inicio + 1;
  const fim = proxima.exec(fonte)?.index ?? fonte.length;
  vm.runInContext(fonte.slice(inicio, fim), ctx);
}
const itens = [
  { nome: "Lanche", preco: 205, quantidade: 1 },
  { nome: "Coca-Cola 2L", preco: 15, quantidade: 1 },
];
const cupom = {
  codigo: "COCA200",
  ativo: true,
  tipo: "item",
  itemNome: "Coca-Cola 2L",
  itemPrecoPromocional: 0,
  temPedidoMinimo: true,
  pedidoMinimo: 200,
};
assert.equal(ctx.calcularDescontoCupomAtendente(cupom, 220, itens).desconto, 15);
for (const promocional of [null, undefined, "", -1, "inválido"])
  assert.throws(
    () =>
      ctx.calcularCupomRankUI(
        { ...cupom, itemPrecoPromocional: promocional },
        { base: 220, itens },
      ),
    /conferido pela loja/,
    "Servidor e cliente não podem converter preço ausente em item grátis",
  );
assert.equal(ctx.calcularCupomRankUI(cupom, { base: 220, itens }).desconto, 15);
assert.equal(ctx.calcularDescontoCupomAtendente(cupom, 199, itens).desconto, 0);
assert.equal(
  ctx.calcularDescontoCupomAtendente({ tipo: "item" }, 40, itens).desconto,
  0,
  "cupom incompleto nunca significa compra grátis",
);
assert.equal(
  ctx.calcularDescontoCupomAtendente({ ...cupom, temPedidoMinimo: false, itemNome: "" }, 220, itens)
    .desconto,
  0,
);
assert.equal(
  ctx.calcularDescontoCupomAtendente({ ...cupom, itemPrecoPromocional: undefined }, 220, itens)
    .desconto,
  0,
);
const saldoSintetico = [
  {
    nome: "Saldo restante da comanda",
    tipo: "pagamento_por_valor",
    precoUnitario: 40,
    quantidade: 1,
  },
];
assert.equal(
  ctx.calcularDescontoCupomAtendente(
    {
      tipo: "item",
      itemGeral: true,
      itemGeralTipo: "todos",
      itemGeralModo: "porcentagem",
      itemGeralValor: 100,
    },
    40,
    saldoSintetico,
  ).desconto,
  0,
);
assert.equal(
  ctx.itemElegivelCupomRankUI({ itemGeral: true, itemGeralTipo: "todos" }, saldoSintetico[0]),
  false,
);
for (const modo of ["normal", "opcional", "online_dinheiro", "somente_online"])
  assert.equal(
    exigePagamentoAntecipadoLojaUI({ pagamentos: { mesa: modo } }, "mesa"),
    ["online_dinheiro", "somente_online"].includes(modo),
  );
(async () => {
  const dbBase = mockDb({
    "comandas/c1": {
      status: "Aberta",
      cliente: "Rafa Teste",
      clienteId: "cliente",
      valorTotal: 55,
      valorPago: 15,
      pagamentos: [{ id: "p1", valorPago: 15, valorQuitado: 15 }],
      itens: [],
    },
    "clientes/cliente": {
      nome: "Rafa Teste",
      fidelidadeAtiva: true,
      totalFidelidade: 290,
      bonusDisponivel: 10,
    },
    "cuponsDesconto/COCA200": cupom,
  });
  ctx.db = {
    ...dbBase,
    collection: (c) => {
      const base = dbBase.collection(c);
      return {
        ...base,
        where(...args) {
          const q = base.where(...args);
          return {
            ...q,
            get: async () => {
              const s = await q.get();
              return { ...s, forEach: (fn) => s.docs.forEach(fn) };
            },
          };
        },
      };
    },
  };
  ctx.itensPagamentoSeparadoAtual = [];
  ctx.lerComandaNavegacaoAtendenteUI = (id) => ctx.db.collection("comandas").doc(id).get();
  await ctx.abrirFechamentoComanda("c1");
  const resumo = area.innerHTML.replace(/\s+/g, " ");
  assert.match(resumo, /Já quitado:[\s\S]*15\.00/);
  assert.match(resumo, /Saldo antes dos benefícios:[\s\S]*40\.00/);
  assert.match(resumo, /Valor a pagar após bônus:[\s\S]*30\.00/);
  await ctx.abrirPagamentoTudoJunto("c1");
  assert.match(
    area.innerHTML,
    /Valor selecionado[\s\S]*Selecionar cupom[\s\S]*Trocar conta[\s\S]*Rafa Teste[\s\S]*data-avancar>Continuar</,
  );
  assert.doesNotMatch(area.innerHTML, /COCA200/);
  assert.match(area.innerHTML, /A pagar sem cupom[\s\S]*30,00/);
  let final;
  ctx.abrirFormaPagamentoSeparado = (id, valor) => (final = valor);
  await ctx.finalizarBeneficiosPagamentoSeparado("c1", 40, "cliente", "Rafa Teste");
  assert.equal(final, 30, "o valor exibido continua o mesmo até a forma de pagamento");

  const no = () => ({
    children: [],
    append(...filhos) {
      this.children.push(...filhos);
    },
    replaceChildren() {
      this.children = [];
    },
    setAttribute() {},
  });
  const entrada = { value: "", focus() {} };
  const buscar = {},
    semConta = {},
    status = {},
    resultados = no();
  const form = {
    querySelector: (s) =>
      ({ input: entrada, 'button[type="submit"]': buscar, "[data-sem-conta]": semConta })[s],
  };
  const janela = {
    open: false,
    close() {
      this.open = false;
    },
  };
  const box = {
    classList: { add() {} },
    closest: () => janela,
    querySelector: (s) =>
      ({ form, "[data-resultado]": resultados, "[data-busca-status]": status })[s],
  };
  ctx.janelaProducaoOperacao = () => {
    janela.open = true;
    return box;
  };
  ctx.document.createElement = no;
  ctx.lerComPrazoUI = (promessa) => promessa;
  ctx.db = mockDb({
    "comandas/c1": { status: "Aberta", clienteId: "65999999999", valorTotal: 50 },
    "clientes/65999999999": { nome: "Pedro", telefone: "65999999999", codigoAtivacao: "1234" },
    "clientes/legado": { nome: "Maria", telefone: "65999999999", codigoAtivacao: "1234" },
    "clientes/65888888888": { nome: "Ana", telefone: "65888888888", codigoAtivacao: "1234" },
  });
  await ctx.abrirBeneficiosPagamentoSeparado("c1", 25, "65999999999");
  campos.get("[data-outra-conta]").onclick();
  entrada.value = "1234";
  await form.onsubmit({ preventDefault() {} });
  assert.deepEqual(
    resultados.children.map((cartao) => cartao.children[0].textContent),
    ["Pedro", "Maria", "Ana"],
  );
  entrada.value = "(65) 99999-9999";
  await form.onsubmit({ preventDefault() {} });
  assert.deepEqual(
    resultados.children.map((cartao) => cartao.children[0].textContent),
    ["Pedro", "Maria"],
  );
  resultados.children[1].children.at(-1).onclick();
  assert.equal(campos.get("[data-nome-cliente]").textContent, "Maria");
  campos.get("[data-outra-conta]").onclick();
  semConta.onclick();
  assert.equal(campos.get("[data-nome-cliente]").textContent, "Sem conta");
  await campos.get("[data-avancar]").onclick();
  assert.equal(vm.runInContext("contextoPagamentoSeparadoAtual.clienteId", ctx), null);
  assert.equal(ctx.db.docs.get("comandas/c1").clienteId, "65999999999");
  await ctx.abrirBeneficiosPagamentoSeparado("c1", 25, ctx.db.docs.get("comandas/c1").clienteId);
  assert.match(area.innerHTML, /data-nome-cliente[^>]*>Pedro</);
  console.log(
    "PASS: R$55 − R$15 quitados − R$10 bônus = R$30 em todas as etapas; cupom incompleto, mínimo e item específico validados; liberação manual só nos dois modos antecipados.",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
