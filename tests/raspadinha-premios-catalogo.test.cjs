const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
class Elemento {
  constructor() {
    this.children = [];
    this.value = "";
  }
  append(...filhos) {
    this.children.push(...filhos);
  }
  replaceChildren() {
    this.children = [];
  }
  setAttribute(nome, valor) {
    this[nome] = valor;
  }
}
const campos = new Map(
  ["premio-modo", "premio", "premios", "imagem", "premios-ajuda", "premios-selecionados"].map(
    (id) => ["raspa-" + id, new Elemento()],
  ),
);
const ctx = vm.createContext({
  document: { getElementById: (id) => campos.get(id), createElement: () => new Elemento() },
  resolverImagemProduto: (imagem) => (imagem.startsWith("images/") ? imagem : "images/" + imagem),
});
vm.runInContext(fs.readFileSync("js/raspadinhas-premios-ui.js", "utf8"), ctx);
const doc = (id, data) => ({ id, data: () => data });
const produtos = ctx.produtosParaPremiosRaspadinhaUI([
  doc("batata", {
    nome: "Batata pequena",
    imagem: "batatas/p.webp",
    categoria: "batatas",
    ativo: true,
    ordem: 2,
  }),
  doc("refri", {
    nome: "Coca 1 L",
    img: "bebidas/coca.webp",
    categoria: "Bebidas",
    ativo: true,
    ordem: 1,
  }),
  doc("cerveja", { nome: "Cerveja", ativo: true, somenteAtendente: true }),
  doc("esgotado", { nome: "Esgotado", ativo: true, esgotado: true }),
  doc("oculto", { nome: "Oculto", ativo: false }),
]);
assert.deepEqual(
  Array.from(produtos, (p) => p.produtoId),
  ["refri", "batata"],
);
assert.equal(produtos[0].categoria, "bebidas");
assert.equal(produtos[0].imagem, "images/bebidas/coca.webp");
campos.get("raspa-premio-modo").value = "aleatorio";
ctx.carregarPremiosCatalogoRaspadinhaUI({ premioModo: "aleatorio", premiosCatalogo: produtos });
assert.equal(campos.get("raspa-premios-selecionados").children.length, 2);
assert.equal(campos.get("raspa-premios").value, "Coca 1 L\nBatata pequena");
const copia = ctx.dadosPremiosCatalogoRaspadinhaUI();
copia[0].nome = "Mudança no rascunho";
assert.equal(
  ctx.dadosPremiosCatalogoRaspadinhaUI()[0].nome,
  "Coca 1 L",
  "Rascunho não muda escolhas até confirmar",
);
campos.get("raspa-premio-modo").value = "fixo";
ctx.atualizarResumoPremiosRaspadinhaUI();
assert.equal(ctx.dadosPremiosCatalogoRaspadinhaUI().length, 1);
assert.equal(campos.get("raspa-imagem").value, "images/bebidas/coca.webp");
campos.get("raspa-premios-selecionados").children[0].children.at(-1).onclick();
assert.equal(ctx.dadosPremiosCatalogoRaspadinhaUI().length, 0);
assert.equal(campos.get("raspa-premio").value, "");
ctx.carregarPremiosCatalogoRaspadinhaUI({
  premio: "Prêmio antigo",
  imagemPremio: "images/antiga.webp",
});
assert.equal(ctx.dadosPremiosCatalogoRaspadinhaUI()[0].nome, "Prêmio antigo");
assert.equal(campos.get("raspa-imagem").value, "images/antiga.webp");
ctx.carregarPremiosCatalogoRaspadinhaUI();
assert.equal(ctx.dadosPremiosCatalogoRaspadinhaUI().length, 0);
console.log(
  "PASS: catálogo com imagens, filtros de disponibilidade, escolha fixa/aleatória, rascunho, remoção e campanhas antigas.",
);
