const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { mockDb } = require("./operacao.test.cjs");

const db = mockDb({
  "comandas/mesa": { status: "Aberta", valorTotal: 0, itens: [], pagamentos: [] },
  "adicionais/queijo": { nome: "Queijo", preco: 3, ativo: true },
  "adicionais/bacon": { nome: "Bacon", preco: 4.5, ativo: true },
  "adicionais/pao": { nome: "Pão", preco: 2, ativo: true },
});
const ctx = vm.createContext({
  db,
  document: { addEventListener() {} },
  window: { addEventListener() {} },
  normalizarBuscaUI: (texto) =>
    texto
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase(),
});
for (const arquivo of ["js/operacao.js", "js/produto-comanda.js"])
  vm.runInContext(fs.readFileSync(arquivo, "utf8"), ctx);

const queijo = { id: "queijo", preco: 3, qtd: 2 };
const bacon = { id: "bacon", preco: 4.5, qtd: 1 };
const rascunho = (adicionais, adicaoId = "lanche-1", comPao = false) => ({
  lanchePersonalizado: true,
  adicaoId,
  comPao,
  adicionais,
  observacao: "Sem cortar",
});
const comanda = () => db.docs.get("comandas/mesa");
const salvar = (item, edicao) =>
  ctx.salvarItemConfiguradoComandaUI("mesa", item, edicao, () => false);
const edicaoAtual = () => ({ index: 0, assinatura: ctx.serializarOperacao(comanda().itens[0]) });

(async () => {
  await salvar(rascunho([queijo, bacon], "lanche-1", true));
  assert.equal(comanda().valorTotal, 12.5);
  assert.equal(comanda().itens[0].comPao, true);
  assert.equal(comanda().itens[0].precoBase, 2);
  assert.deepEqual(comanda().itens[0].adicionais, [
    { ...queijo, nome: "Queijo" },
    { ...bacon, nome: "Bacon" },
  ]);
  assert.equal(comanda().itens[0].produtoId, undefined);
  assert.match(ctx.itensHtmlChapeiroOperacao(comanda().itens), /Queijo/);
  assert.match(ctx.itensHtmlChapeiroOperacao(comanda().itens), /Sem cortar/);
  await salvar(rascunho([queijo, bacon]));
  assert.equal(comanda().itens.length, 1, "reenvio da mesma montagem");
  await assert.rejects(salvar(rascunho([{ id: "pao", qtd: 1, preco: 2 }], "pao")), /indisponível/);
  await assert.rejects(salvar(rascunho([queijo, queijo], "duplicado")), /quantidades/);
  await assert.rejects(salvar(rascunho([{ ...queijo, preco: 1 }], "valor")), /preço.*mudou/);
  await assert.rejects(salvar(rascunho([{ ...queijo, qtd: 0 }], "qtd")), /quantidades/);
  await salvar(rascunho([bacon]), edicaoAtual());
  assert.equal(comanda().valorTotal, 4.5);
  assert.equal(comanda().itens[0].precoBase, 0);
  assert.equal(comanda().itens[0].comPao, false);
  assert.equal(comanda().itens.length, 1);
  assert.match(ctx.itensHtmlChapeiroOperacao(comanda().itens), /sem pão/i);

  await db.collection("adicionais").doc("bacon").update({ esgotado: true });
  await assert.rejects(salvar(rascunho([bacon]), edicaoAtual()), /indisponível/);
  await db
    .collection("comandas")
    .doc("mesa")
    .update({
      pagamentos: [{ id: "p1", itens: [{ itemIndex: 0, quantidade: 1 }], valorQuitado: 4.5 }],
    });
  await assert.rejects(salvar(rascunho([queijo]), edicaoAtual()), /pagamento associado/);
  assert.equal(comanda().valorTotal, 4.5);
  await salvar(rascunho([queijo], "novo-sem-pao"));
  assert.equal(comanda().valorTotal, 10.5);
  assert.equal(comanda().itens[1].precoUnitario, 6);
  assert.equal(comanda().itens[1].comPao, false);
  assert.equal([...db.docs.keys()].filter((path) => path.startsWith("produtos/")).length, 0);
  console.log(
    "PASS: pão opcional, total com/sem pão, indicação na chapa, edição e trava de item pago.",
  );
})().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});
