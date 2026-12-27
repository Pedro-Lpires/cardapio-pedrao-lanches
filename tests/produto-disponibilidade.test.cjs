const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const fonte = fs.readFileSync("js/produto-comanda.js", "utf8");
const produtos = [
  { id: "ok", nome: "X-Bagunça", ativo: true, esgotado: false, categoria: "lanches" },
  { id: "acabou", nome: "X-Home", ativo: true, esgotado: true, categoria: "lanches" },
  { id: "oculto", nome: "Oculto", ativo: false, categoria: "lanches" },
];
let aviso = "";
const snap = { docs: produtos.map((p) => ({ id: p.id, exists: true, data: () => p })) };
const ctx = vm.createContext({
  ...require("../js/loja-regras.js"),
  contextoPainelProduto: "",
  htmlCarregandoUI: (texto) => texto,
  lerComPrazoUI: (promessa) => promessa,
  normalizarBuscaUI: (texto) =>
    String(texto)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, ""),
  mostrarAvisoUI: (txt) => {
    aviso = txt;
  },
  db: {
    collection: () => ({
      get: async () => snap,
      doc: () => ({ get: async () => ({ exists: true, data: () => produtos[1] }) }),
    }),
  },
});
vm.runInContext(fonte, ctx);
(async () => {
  const visiveis = await ctx.buscarProdutosVisiveisAtendenteUI();
  assert.equal(visiveis.length, 1);
  assert.equal(visiveis[0].nome, "X-Bagunça");
  const combo = {
    nome: "Combo 3 Caseiro",
    categoria: "combos",
    comboComponentes: [{ nome: "Baguncinha" }],
  };
  const big = { nome: "Big", categoria: "lanches" };
  const comboBig = { nome: "Combo 2 Big", categoria: "combos" };
  assert.equal(ctx.produtoCorrespondeBuscaAtendenteUI(combo, "", "combo baguncinha"), true);
  assert.equal(ctx.produtoCorrespondeBuscaAtendenteUI(combo, "lanches", "combo baguncinha"), false);
  assert.equal(ctx.produtoCorrespondeBuscaAtendenteUI(big, "lanches", "Big"), true);
  assert.equal(ctx.produtoCorrespondeBuscaAtendenteUI(comboBig, "lanches", "Big"), false);
  await ctx.abrirPainelProduto("comanda", "acabou");
  assert.match(aviso, /indisponível/);
  assert(
    !fonte.includes("await confirmarProducaoOperacao("),
    "Adicionar item não pode enviar à cozinha",
  );
  console.log(
    "PASS: catálogo exclui esgotados/ocultos, abertura bloqueia esgotado e inclusão não libera produção.",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
