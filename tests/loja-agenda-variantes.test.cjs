const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const {
  cardapioNoiteLojaUI,
  precificarProdutoLojaUI,
  precosNoiteLojaUI,
  produtoDaDataLojaUI,
  turnosCardapioLojaUI,
  variantesCarneLojaUI,
} = require("../js/loja-regras.js");
const { reconstruirItensPedido } = require("../api/_lib/pedido-catalogo.cjs");

const baguncinha = {
  id: "baguncinha",
  nome: "Baguncinha Teste",
  categoria: "lanches",
  ativo: true,
  tipoBase: "hamburguer",
  preco: 25,
  precoIndustrial: 18,
  precoFrango: 22,
  opcoes: { artesanal: true, industrial: true, frango: true },
};
const industrial = {
  ...baguncinha,
  id: "so-industrial",
  nome: "X-Salada Teste",
  tipoBase: "industrial",
  opcoes: { artesanal: false, industrial: true, frango: false },
  preco: 18,
};
const coca = { id: "coca", nome: "Coca", categoria: "bebidas", preco: 8, ativo: true };
const catalogo = [baguncinha, industrial, coca];
const turno = { ativo: true, abre: "18:00", fecha: "01:00" };
const precoAntigo = { produtos: { itens: [{ id: baguncinha.id, centavos: 500 }] } };
const agenda = {
  excecoes: {
    "2026-12-24": { ...turno, cardapio: ["baguncinha", "coca"], precos: precoAntigo },
    "2026-12-25": {
      ...turno,
      cardapio: [
        { id: "baguncinha", variantes: ["artesanal", "industrial"] },
        { id: "so-industrial", variantes: ["industrial"] },
        "coca",
      ],
      precos: {
        produtos: {
          itens: [
            { id: "baguncinha", centavos: 500, variantes: { artesanal: 500, industrial: 700 } },
            { id: "so-industrial", variantes: { industrial: 700 } },
          ],
        },
      },
    },
    "2026-12-31": {
      ...turno,
      cardapio: [{ id: "baguncinha", variantes: ["industrial"] }, "coca"],
      precos: { produtos: { itens: [{ id: "baguncinha", variantes: { industrial: 700 } }] } },
    },
  },
};
const original = structuredClone(agenda);
const noHorario = (em) => {
  const cardapio = cardapioNoiteLojaUI(agenda, Date.parse(em));
  const precos = precosNoiteLojaUI(agenda, Date.parse(em)).produtos;
  return {
    cardapio,
    visual: catalogo.map((p) => produtoDaDataLojaUI(p, cardapio, precos)).filter(Boolean),
    fechar(produtoId, tipoCarne, opcoes = {}) {
      return reconstruirItensPedido(
        [{ produtoId, tipoCarne, quantidade: 1, preco: 0.01 }],
        catalogo.map((p) => precificarProdutoLojaUI(p, precos)),
        [],
        { local: true, cardapio, ...opcoes },
      )[0];
    },
  };
};
const precoPorCarne = (p) =>
  Object.fromEntries(variantesCarneLojaUI(p).map(({ valor, preco }) => [valor, preco]));
const vespera = noHorario("2026-12-24T22:00:00-04:00");
assert.deepEqual(precoPorCarne(vespera.visual[0]), { artesanal: 30, industrial: 23, frango: 27 });
assert.equal(vespera.fechar("baguncinha", "industrial").precoBase, 23);

const natal = noHorario("2026-12-26T00:59:00-04:00");
assert.deepEqual(precoPorCarne(natal.visual[0]), { artesanal: 30, industrial: 25 });
assert.deepEqual(precoPorCarne(natal.visual[1]), { industrial: 25 });
assert.equal(natal.visual[2].preco, 8);
assert.equal(natal.fechar("baguncinha", "artesanal").subtotal, 30);
assert.equal(natal.fechar("baguncinha", "industrial").subtotal, 25);
assert.equal(natal.fechar("baguncinha", "industrial", { local: false }).subtotal, 25);
assert.equal(natal.fechar("so-industrial").tipoCarne, "industrial");
assert.equal(natal.fechar("so-industrial").subtotal, 25);
assert.throws(() => natal.fechar("baguncinha", "frango"), /fora do cardápio/);
assert.throws(() => natal.fechar("so-industrial", "artesanal"), /carne escolhida/);

const anoNovo = noHorario("2027-01-01T00:59:00-04:00");
assert.deepEqual(precoPorCarne(anoNovo.visual[0]), { industrial: 25 });
assert.equal(anoNovo.fechar("baguncinha").subtotal, 25);
assert.throws(() => anoNovo.fechar("baguncinha", "artesanal"), /fora do cardápio/);
assert.throws(
  () =>
    anoNovo.fechar("baguncinha", "artesanal", {
      itensExistentes: [{ produtoId: "baguncinha", tipoCarne: "industrial", quantidade: 1 }],
    }),
  /fora do cardápio/,
);
assert.equal(noHorario("2027-01-01T01:00:00-04:00").cardapio, null);
assert.deepEqual(precoPorCarne(noHorario("2027-01-01T18:30:00-04:00").visual[0]), {
  artesanal: 25,
  industrial: 18,
  frango: 22,
});
assert.deepEqual(
  turnosCardapioLojaUI(agenda, Date.parse("2026-12-25T16:00:00-04:00")).find(
    (t) => t.inicio === Date.parse("2026-12-25T18:00:00-04:00"),
  ).cardapio,
  natal.cardapio,
);
assert.deepEqual(agenda, original);

// Cliente, QR e atendimento usam a mesma seleção ao montar as opções de carne.
const ctx = vm.createContext({});
const operacao = fs.readFileSync("js/operacao.js", "utf8");
vm.runInContext(
  operacao.slice(
    operacao.indexOf("function tiposCarneProdutoOperacao("),
    operacao.indexOf("function cupomUsoUnicoOperacao("),
  ),
  ctx,
);
assert.deepEqual(
  JSON.parse(JSON.stringify(ctx.tiposCarneProdutoOperacao(natal.visual[0]))),
  variantesCarneLojaUI(natal.visual[0]),
);
assert.equal(ctx.tiposCarneProdutoOperacao(anoNovo.visual[0])[0].preco, 25);
assert.equal(
  ctx.aplicarTipoComboOperacao({ ...anoNovo.visual[0], categoria: "combos" }).tipoCarne,
  "industrial",
);
console.log("PASS: Agenda por carne, preços no checkout e madrugada, industrial e datas antigas.");
