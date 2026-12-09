const assert = require("node:assert/strict");
const { criarEnsaio } = require("./pagamentos-fixture.cjs");
const { criarPagBank } = require("../api/_lib/pagbank.cjs");
(async () => {
  const f = criarEnsaio();
  f.pg.origem = "http://localhost";
  f.pg.teste = "a".repeat(32);
  const cred = { chave: "1".repeat(64) };
  const c = await f.servico.conferir({
    pedido: {
      tipo: "Retirada",
      nome: "Teste",
      telefone: "65999999999",
      pagamento: "Pix",
      itens: [{ produtoId: "bagunca", quantidade: 1, tipoCarne: "artesanal" }],
    },
  });
  await f.servico.salvar({ ...cred, pedido: c.pedido });
  const primeira = await f.pagamentos.criarCobranca({
    ...cred,
    forma: "Pix",
    valor: 10,
    chaveCobranca: "2".repeat(48),
  });
  const recibos = () =>
    [...f.registros.entries()].find(([k]) => k.startsWith("pedidos/"))[1].recebimentosPedido || [];
  await f.pagamentos.trocarCobranca(cred);
  assert(!(await f.pagamentos.estado(cred)).cobranca);
  assert.equal(recibos().length, 0, "troca não registra pagamento");
  await assert.rejects(
    f.pagamentos.criarCobranca({ ...cred, forma: "Pix", valor: 10, chaveCobranca: "2".repeat(48) }),
    /encerrada/,
  );
  const segunda = await f.pagamentos.criarCobranca({
    ...cred,
    forma: "Crédito",
    valor: 10,
    chaveCobranca: "3".repeat(48),
  });
  assert.notEqual(primeira.cobranca.id, segunda.cobranca.id);
  const ordem = f.ordens.get("ORDE_" + segunda.cobranca.id);
  ordem.charges[0].status = "IN_ANALYSIS";
  await assert.rejects(f.pagamentos.trocarCobranca(cred), /confirmação/);
  await assert.rejects(
    f.pagamentos.criarCobranca({ ...cred, forma: "Pix", valor: 15, chaveCobranca: "4".repeat(48) }),
    /andamento/,
  );
  ordem.charges[0].status = "PAID";
  ordem.charges[0].paid_at = new Date().toISOString();
  ordem.charges[0].amount.summary.paid = 1000;
  const raw = JSON.stringify({ id: ordem.id });
  await f.pagamentos.notificar({ raw, assinatura: f.assinatura(raw) });
  assert.equal((await f.pagamentos.estado(cred)).pedido.saldo, 15);
  await f.pagamentos.trocarCobranca(cred);
  assert.equal(recibos().length, 1, "parte paga preservada");
  let checkout = { status: "INACTIVE", orders: [] };
  const chamadas = [];
  const banco = criarPagBank({
    token: "teste",
    siteUrl: "https://loja.exemplo",
    fetchHttp: async (url, opts) => {
      chamadas.push({ url, opts });
      return { ok: true, json: async () => (url.includes("inactivate") ? {} : checkout) };
    },
  });
  assert.equal((await banco.prepararTroca("CHEC_teste")).encerrada, true);
  assert.equal(chamadas[0].opts.method, "POST");
  checkout = { status: "INACTIVE" };
  await assert.rejects(banco.prepararTroca("CHEC_teste"), /Aguarde/);
  checkout = { status: "ACTIVE", orders: [] };
  await assert.rejects(banco.prepararTroca("CHEC_teste"), /Aguarde/);
  console.log(
    "Troca: cobrança anterior encerrada, valor pago preservado, processamento bloqueia duplicação e resposta incompleta falha fechada.",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
