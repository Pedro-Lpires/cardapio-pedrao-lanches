const assert = require("node:assert/strict");
const { fixture } = require("./pedido-publico.test.cjs");
(async () => {
  const f = fixture();
  const compra = {
    tipo: "Retirada",
    nome: "TESTE CODEX",
    telefone: "11900000000",
    pagamento: "Pix",
    itens: [
      { produtoId: "bagunca", quantidade: 2, tipoCarne: "artesanal", preco: 0.01 },
      { produtoId: "lata", quantidade: 3, preco: 0.01 },
    ],
    cupomDescontoCodigo: "COCA200",
  };
  const cupom = {
    ativo: true,
    tipo: "item",
    itemNome: "Coca (Lata)",
    itemPrecoPromocional: 0,
    temPedidoMinimo: true,
    pedidoMinimo: 200,
  };
  f.registros.set("cuponsDesconto/COCA200", cupom);
  await assert.rejects(
    f.servico.conferir({ pedido: compra }),
    (e) => e.status === 409 && /mínima/.test(e.message),
  );
  cupom.pedidoMinimo = 70;
  const r = await f.servico.conferir({ pedido: compra });
  assert.equal(r.pedido.descontoCupom, 24);
  assert.equal(r.pedido.valorTotal, 50, "Cupom de bebida preserva os R$50 dos lanches");
  for (const valor of [null, undefined, "", -1]) {
    f.registros.set("cuponsDesconto/COCA200", { ...cupom, itemPrecoPromocional: valor });
    await assert.rejects(f.servico.conferir({ pedido: compra }), (e) => e.status === 409);
  }
  f.registros.set("cuponsDesconto/COCA200", { ...cupom, itemNome: "" });
  await assert.rejects(f.servico.conferir({ pedido: compra }), (e) => e.status === 409);
  const banner = { id: "banner-pronto", tipo: "item", produtoId: "bagunca", personalizar: false };
  f.registros.set("config/destaques", { mostrar: true, itens: [banner] });
  const fechado = {
    ...compra,
    cupomDescontoCodigo: "",
    itens: [{ produtoId: "bagunca", bannerId: banner.id, quantidade: 2 }],
  };
  const cotacao = (await f.servico.conferir({ pedido: fechado })).pedido;
  assert.equal(cotacao.valorTotal, 50);
  assert.equal(cotacao.itens[0].semPersonalizacao, true);
  assert.equal(cotacao.itens[0].bannerId, banner.id);
  await assert.rejects(
    f.servico.conferir({
      pedido: { ...fechado, itens: [{ ...fechado.itens[0], observacao: "sem pão" }] },
    }),
    /vem pronto/,
  );
  assert.equal(
    [...f.registros.keys()].filter((p) => p.startsWith("pedidos/")).length,
    0,
    "Cotação não cria vendas",
  );
  console.log(
    "PASS: checkout real com banco fictício reconstrói preços, exige mínimo, limita cupom à bebida e recusa cadastro incompleto sem criar pedidos.",
  );
})().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});
