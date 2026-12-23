const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const fonte = fs.readFileSync("js/produto-comanda.js", "utf8");
const area = { style: {}, innerHTML: "", isConnected: true, dataset: {} };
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
  document: { getElementById: () => area },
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
  await ctx.carregarCategoriaProdutos("comanda", "lanches");
  assert.match(area.innerHTML, /X-Bagunça/);
  assert(!area.innerHTML.includes("X-Home"));
  assert(!area.innerHTML.includes("Oculto"));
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
