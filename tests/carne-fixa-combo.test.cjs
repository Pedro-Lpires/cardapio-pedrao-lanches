const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { reconstruirItensPedido } = require("../api/_lib/pedido-catalogo.cjs");
const regras = require("../js/loja-regras.js");
const ctx = vm.createContext({
  ...regras,
  document: { addEventListener() {} },
  window: { addEventListener() {} },
});
vm.runInContext(fs.readFileSync("js/operacao.js", "utf8"), ctx);

const frango = {
  id: "frango",
  nome: "Baguncinha de Frango",
  categoria: "lanches",
  ativo: true,
  preco: 25,
  precoFrango: 25,
  tipoBase: "frango",
  opcoes: { frango: true, artesanal: false },
};
const file = {
  id: "file",
  nome: "X-Filé",
  categoria: "lanches",
  ativo: true,
  preco: 33,
  precoFile: 33,
  tipoBase: "file",
  opcoes: { file: true, artesanal: false },
};
const combo = {
  id: "combo",
  nome: "Combo misto",
  categoria: "combos",
  ativo: true,
  preco: 55,
  precoIndustrial: 52,
  tipoBase: "hamburguer",
  opcoes: { artesanal: true, industrial: true },
  comboQtdLanches: 3,
  comboComponentes: [
    { nome: "Baguncinha", tipoCarne: "Artesanal", categoria: "lanches" },
    { nome: frango.nome, tipoCarne: "Frango", categoria: "lanches" },
    { nome: file.nome, tipoCarne: "Filé", categoria: "lanches" },
  ],
};
const catalogo = [frango, file, combo];
const itens = reconstruirItensPedido(
  catalogo.map((p) => ({
    produtoId: p.id,
    quantidade: 1,
    ...(p === combo ? { tipo: "industrial" } : {}),
  })),
  catalogo,
  [],
);
assert.deepEqual(
  itens.map((i) => i.tipoCarne),
  ["frango", "file", "industrial"],
);
assert.deepEqual(
  itens.map((i) => i.precoBase),
  [25, 33, 52],
);
assert.deepEqual(
  itens[2].comboComponentes.map((c) => c.tipoCarne),
  ["Industrial", "Frango", "Filé"],
);
assert.deepEqual(
  Array.from(
    ctx.aplicarTipoComboOperacao(combo, "industrial").comboComponentes,
    (c) => c.tipoCarne,
  ),
  ["Industrial", "Frango", "Filé"],
);
assert.deepEqual(
  Array.from(ctx.itensChapeiroOperacao(itens), (i) => [i.nome, i.tipoCarne]),
  [
    [frango.nome, "frango"],
    [file.nome, "file"],
    ["Baguncinha", "industrial"],
    [frango.nome, "Frango"],
    [file.nome, "Filé"],
  ],
);
const burrito = {
  nome: "Burrito",
  categoria: "lanches",
  tipoBase: "hamburguer",
  preco: 20,
  precoIndustrial: 18,
  precoFrango: 20,
  opcoes: { artesanal: true, industrial: true, frango: true },
};
assert.deepEqual(
  regras.variantesCarneLojaUI(burrito).map((v) => v.valor),
  ["artesanal", "industrial", "frango"],
);
const xTudo = {
  ...burrito,
  nome: "X-tudo",
  preco: 45,
  precoIndustrial: 43,
  opcoes: { artesanal: true, industrial: true },
};
assert.deepEqual(
  regras.variantesCarneLojaUI(xTudo).map((v) => v.valor),
  ["artesanal", "industrial"],
);
console.log(
  "PASS: filé e frango com cadastro explícito, preço, combo misto e chapa. X-tudo e Burrito mantêm escolhas.",
);
