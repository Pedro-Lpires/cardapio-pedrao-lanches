// Executa funcoes da aplicacao com dados sinteticos. Nenhuma conexao de producao.
const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const { criarBancoMedido } = require("../tests/banco-medido.cjs");
const { fixture } = require("../tests/pedido-publico.test.cjs");
const { criarServicoPedidoPublico } = require("../api/_lib/pedido-publico.cjs");
const { criarLimitadorPedido } = require("../api/_lib/pedido-publico-runtime.cjs");
const { comIndiceFinanceiroUI } = require("../js/financeiro-indice.js");
const { criarServicoConsultasAdmin } = require("../api/_lib/admin-consultas.cjs");
function funcao(arquivo, nome) {
  const fonte = fs.readFileSync(arquivo, "utf8");
  const inicio = fonte.search(new RegExp(`(?:async )?function ${nome}\\(`));
  assert(inicio >= 0, nome);
  const proxima = /\n(?:async )?function /g;
  proxima.lastIndex = inicio + 1;
  return fonte.slice(inicio, proxima.exec(fonte)?.index ?? fonte.length);
}
function contexto(db) {
  const campos = new Map();
  const get = (id) => {
    if (!campos.has(id))
      campos.set(id, {
        value: id === "dia-financeiro" ? "2026-11-25" : id === "periodo-financeiro" ? "dia" : "",
        style: {},
        innerHTML: "",
        textContent: "",
        scrollIntoView() {},
        append() {},
      });
    return campos.get(id);
  };
  const c = vm.createContext({
    db,
    console,
    document: { getElementById: get, addEventListener() {}, createElement: () => ({}) },
    window: { addEventListener() {} },
    localStorage: { getItem() {} },
    sessionStorage: { getItem() {} },
    location: { search: "" },
    htmlCarregandoUI: (s) => s,
    opcoesRankAdminUI: () => "",
    financeiroLiberado: true,
    versaoConsultaFinanceiroUI: 0,
    graficoFinanceiro: null,
    catalogoConsultaFinanceiroUI: null,
  });
  vm.runInContext(fs.readFileSync("js/financeiro-indice.js", "utf8"), c);
  vm.runInContext(fs.readFileSync("js/operacao.js", "utf8"), c);
  vm.runInContext(fs.readFileSync("js/financeiro-calculos.js", "utf8"), c);
  return c;
}
const linhas = [];
async function medir(nome, db, fn, extra = {}) {
  db.zerar();
  await fn();
  const r = { acao: nome, ...extra, ...db.medidas };
  linhas.push(r);
  return r;
}
async function paineis(n) {
  const dados = {};
  for (let i = 0; i < n; i++) {
    const id = "659" + String(i).padStart(8, "0");
    dados["clientes/" + id] = {
      nome: "Cliente " + i,
      telefone: id,
      codigoAtivacao: "C" + i,
      rankMensal: { importadoEm: 1 },
    };
    dados[`clientes/${id}/chamados/c1`] = {
      status: "aberto",
      categoria: "outros",
      criadoEm: "2026-11-25T20:00:00Z",
    };
    dados["pedidos/antigo-" + i] = { dataMs: 1, tipo: "Retirada" };
    dados["comandas/antiga-" + i] = { criadoEmMs: 1, status: "Fechada", pagamentos: [] };
  }
  for (let i = 0; i < 10; i++)
    dados["pedidos/hoje-" + i] = { dataMs: Date.parse("2026-11-25T20:00:00Z"), tipo: "Retirada" };
  for (let i = 0; i < 63; i++) dados["produtos/p" + i] = { ativo: true, nome: "Produto " + i };
  for (const [p, r] of Object.entries(dados))
    if (/^(pedidos|comandas)\//.test(p)) dados[p] = comIndiceFinanceiroUI(r);
  dados["config/indiceFinanceiro"] = { versao: 1, pronto: true };
  const db = criarBancoMedido(dados),
    c = contexto(db);
  const consultas = criarServicoConsultasAdmin({
    equipe: { perfil: async () => ({ funcionario: { admin: true } }) },
    banco: {
      suporte: async ({ status, categoria, cursor, limite }) => {
        let q = db.collectionGroup("chamados");
        if (status !== "todos") q = q.where("status", "==", status);
        if (categoria !== "todos") q = q.where("categoria", "==", categoria);
        q = q.orderBy("criadoEm", "desc").limit(limite);
        if (cursor) {
          const d = await db
            .collection(cursor.split("/").slice(0, -1).join("/"))
            .doc(cursor.split("/").at(-1))
            .get();
          q = q.startAfter(d);
        }
        return (await q.get()).docs.map((d) => ({ path: d.ref.path, dados: d.data() }));
      },
    },
  });
  c.chamarConsultasAdminUI = (acao, dados) => consultas[acao](dados);
  for (const nome of ["buscarClienteAdmin", "listarChamadosAdmin"])
    vm.runInContext(funcao("js/admin.js", nome), c);
  const direto = await medir(
    "ADM buscar um cliente por telefone",
    db,
    () => c.buscarClienteAdmin("65900000000"),
    { clientes: n },
  );
  assert.equal(direto.leiturasMinimas, 1);
  assert.equal(direto.gravacoes, 0);
  await medir("ADM buscar um cliente por CDA", db, () => c.buscarClienteAdmin("C0"), {
    clientes: n,
  });
  const suporte = await medir(
    "ADM abrir suporte - primeira pagina de abertos",
    db,
    () => c.listarChamadosAdmin("aberto"),
    {
      clientes: n,
    },
  );
  assert.equal(suporte.leiturasMinimas, 51);
  vm.runInContext(funcao("js/financeiro.js", "carregarCatalogoConsultaFinanceiroUI"), c);
  vm.runInContext(funcao("js/financeiro.js", "carregarFinanceiro"), c);
  await medir("Financeiro consultar um dia", db, () => c.carregarFinanceiro(), {
    pedidosAntigos: n,
    comandasAntigas: n,
    pedidosDoDia: 10,
  });
  assert.equal(db.medidas.leiturasMinimas, 76);
  assert.match(c.document.getElementById("financeiro-status").textContent, /^Período:/);
  await medir("Financeiro repetir consulta com catalogo em memoria", db, () =>
    c.carregarFinanceiro(),
  );
  assert.equal(db.medidas.leiturasMinimas, 13);
  await medir(
    "QR/index consultar catalogo de 63 produtos",
    db,
    () => db.collection("produtos").where("ativo", "==", true).get(),
    { produtos: 63 },
  );
  vm.runInContext(funcao("js/autoatendimento.js", "irParaCategoriaAuto"), c);
  const navegar = await medir("QR clicar 10 vezes em categorias ja carregadas", db, () => {
    for (let i = 0; i < 10; i++) c.irParaCategoriaAuto("secao-auto-lanches");
  });
  assert.equal(navegar.leiturasMinimas, 0);
  // O mesmo cancelamento e repetido com 0 ou N registros alheios, sem alterar os alheios.
  db.dados.set("mesas/m1", { numero: 1, ocupada: true });
  db.dados.set("comandas/alvo", { mesa: 1, status: "Aberta", pagamentos: [] });
  db.dados.set("sessoesMesa/alvo", { mesaId: "m1", status: "ativa" });
  for (let i = 0; i < n; i++) {
    db.dados.set("comandas/aberta-" + i, { mesa: 2, status: "Aberta" });
    db.dados.set("sessoesMesa/outra-" + i, { mesaId: "m2", status: "ativa" });
  }
  vm.runInContext(fs.readFileSync("js/mesas-limpeza.js", "utf8"), c);
  const cancelamento = await medir(
    "Atendente cancelar uma comanda",
    db,
    () => c.cancelarComandasMesasOperacao({ comandaId: "alvo" }),
    { outrasComandasAbertas: n },
  );
  assert.equal(db.dados.get("comandas/alvo").status, "Cancelada");
  assert.equal(db.dados.get("comandas/aberta-0").status, "Aberta");
  return cancelamento;
}
async function entrega(km, comCupom) {
  const f = fixture(),
    db = criarBancoMedido(Object.fromEntries(f.registros));
  for (let i = 0; i < 1000; i++)
    db.dados.set("pedidos/antigo-" + i, { dataMs: 1, diaOperacional: "2026-01-01" });
  db.dados.set("cuponsDesconto/DESC10", { ativo: true, tipo: "pedido", modo: "valor", valor: 10 });
  const servico = criarServicoPedidoPublico({
    db,
    auth: {},
    siteUrl: "https://pedrao.exemplo/",
    agora: () => Date.parse("2026-11-03T18:00:00Z"),
    rotasEntrega: { conferir: () => km },
    consumirTentativa: criarLimitadorPedido(db),
  });
  const pedido = {
    tipo: "Entrega",
    nome: "TESTE CODEX",
    telefone: "11900000000",
    pagamento: "Pix",
    endereco: "Endereco ficticio",
    areaUrbanaConfirmada: true,
    localizacao: "https://pedrao.exemplo/localizacao.html?p=-15.55,-56.05",
    itens: [{ produtoId: "bagunca", quantidade: 4, tipoCarne: "artesanal" }],
    ...(comCupom ? { cupomDescontoCodigo: "DESC10" } : {}),
  };
  const q = await medir(`Index cotar entrega ${km}km${comCupom ? " com cupom" : ""}`, db, () =>
    servico.conferir({ pedido }),
  );
  const cotacao = await servico.conferir({ pedido });
  assert.equal(cotacao.pedido.descontoCupom, comCupom ? 10 : 0);
  await medir(`Index salvar entrega ${km}km${comCupom ? " com cupom" : ""}`, db, () =>
    servico.salvar({
      pedido: {
        ...pedido,
        valorTotal: cotacao.pedido.valorTotal,
        taxaEntrega: cotacao.pedido.taxaEntrega,
        descontoCupom: cotacao.pedido.descontoCupom,
        descontoCreditoEntrega: 0,
      },
      chave: "c".repeat(43),
    }),
  );
  return q;
}
(async () => {
  const a = await paineis(100),
    b = await paineis(1000);
  assert.equal(
    a.leiturasMinimas,
    b.leiturasMinimas,
    "Cancelar uma comanda nao pode ler as outras mesas",
  );
  for (const km of [10, 15]) for (const cupom of [false, true]) await entrega(km, cupom);
  const resultado = {
    data: "2026-11-25",
    linhas,
    alertas: [
      "Reducoes locais; publicar API e indices de suporte e preparar o indice historico financeiro antes de validar em producao.",
      "A preparacao inicial le o historico uma vez e grava apenas o indice auxiliar, em lotes de 100; nao e executada automaticamente.",
      "Busca por nome parcial ainda consulta ate 200 clientes; telefone/CDA sao consultas diretas.",
    ],
    limites:
      "Banco em memoria com funcoes reais. LeiturasMinimas inclui pelo menos uma leitura por consulta vazia. Nao inclui leituras de regras, indices, Auth, retries ou listeners de outros aparelhos. Distancia e rota simuladas; nao chama Geoapify nem Firebase de producao.",
  };
  fs.writeFileSync("tests/auditoria-consumo.json", JSON.stringify(resultado, null, 2) + "\n");
  console.table(linhas);
  console.log(resultado.alertas.join("\n"));
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
