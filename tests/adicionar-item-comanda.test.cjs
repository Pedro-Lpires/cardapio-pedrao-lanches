const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const produto = { id: "suco", nome: "Suco", categoria: "bebidas", preco: 6, ativo: true };
const docProduto = { id: "suco", exists: true, data: () => produto };
const campos = {
  "quantidade-produto-config": { textContent: "1" },
  "observacao-produto-config": { value: "" },
};
const status = { hidden: true };
const painel = { hidden: false, style: { display: "block" }, querySelector: () => status };
const botao = {
  textContent: "Adicionar",
  isConnected: true,
  closest: () => painel,
  setAttribute() {},
  removeAttribute() {},
};
const ref = {};
let comanda = { status: "Aberta", itens: [], valorTotal: 0 };
let leiturasCatalogo = 0;
let transacoes = 0;
let falhar = false;
let liberarGravacao = () => {};
let voltas = 0;
const avisos = [];
const ctx = vm.createContext({
  document: { getElementById: (id) => campos[id], querySelector: () => null },
  lerComPrazoUI: (promise) => promise,
  mostrarAvisoUI: (aviso) => avisos.push(aviso),
  tiposCarneProdutoOperacao: () => [],
  ...require("../js/loja-regras.js"),
  abrirBuscaProdutos: () => voltas++,
  db: {
    collection: (nome) =>
      nome === "produtos"
        ? {
            get: async () => {
              leiturasCatalogo++;
              return { docs: [docProduto] };
            },
            doc: () => assert.fail("Salvar reaproveita o produto aberto"),
          }
        : { doc: () => (nome === "config" ? { get: async () => ({ data: () => ({}) }) } : ref) },
    runTransaction: async (executar) => {
      transacoes++;
      await new Promise((resolver) => {
        liberarGravacao = resolver;
      });
      if (falhar) throw Error("offline");
      await executar({
        get: async () => ({ exists: true, data: () => comanda }),
        update: (_ref, patch) => (comanda = { ...comanda, ...patch }),
      });
    },
  },
  produto,
  setTimeout,
  clearTimeout,
});
vm.runInContext(fs.readFileSync("js/produto-comanda.js", "utf8"), ctx);
ctx.obterAcrescimosSelecionados = () => [];
vm.runInContext("produtoPainelAtual = produto;", ctx);

(async () => {
  await Promise.all([
    ctx.buscarCatalogoProdutosAtendenteUI(),
    ctx.buscarCatalogoProdutosAtendenteUI(),
  ]);
  await ctx.buscarCatalogoProdutosAtendenteUI();
  assert.equal(leiturasCatalogo, 1, "Categoria, busca e retorno reaproveitam a mesma leitura");

  const adicionar = () => ctx.adicionarProdutoConfiguradoComanda("mesa", "suco", botao);
  const primeira = adicionar();
  assert.equal(botao.disabled, true);
  assert.match(botao.textContent, /Adicionando/);
  assert.equal(status.hidden, false);
  await adicionar();
  await new Promise(setImmediate);
  assert.equal(transacoes, 1);
  assert.equal(comanda.itens.length, 0);
  liberarGravacao();
  await primeira;
  assert.equal(comanda.itens[0].quantidade, 1);
  assert.equal(voltas, 1);

  const saindo = adicionar();
  await new Promise(setImmediate);
  painel.hidden = true;
  liberarGravacao();
  await saindo;
  assert.equal(comanda.itens[0].quantidade, 2);
  assert.equal(voltas, 1, "Uma gravação pendente não reabre a etapa que o atendente fechou");

  painel.hidden = false;
  falhar = true;
  const semRede = adicionar();
  await new Promise(setImmediate);
  liberarGravacao();
  await semRede;
  assert.equal(botao.disabled, false);
  assert.match(avisos.at(-1), /Confira a comanda/);
  assert.equal(comanda.itens[0].quantidade, 2);

  falhar = false;
  comanda.status = "Fechada";
  const fechada = adicionar();
  await new Promise(setImmediate);
  liberarGravacao();
  await fechada;
  assert.match(avisos.at(-1), /não está aberta/);
  assert.equal(comanda.valorTotal, 12);
  console.log(
    "PASS: trava imediata, gravação única, navegação, falha de rede e cache do catálogo.",
  );
})().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});
