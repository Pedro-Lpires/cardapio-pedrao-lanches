const assert = require("node:assert/strict");
const { criarEnsaio } = require("./pagamentos-fixture.cjs");
(async () => {
  const f = criarEnsaio();
  f.pg.origem = "http://localhost";
  f.pg.teste = "a".repeat(32);
  const entrada = {
    tipo: "Entrega",
    nome: "Cliente Teste",
    telefone: "65999999999",
    localizacao: "https://maps.google.com/?q=-15.5800566,-56.0560224",
    areaUrbanaConfirmada: true,
    itens: [{ produtoId: "bagunca", quantidade: 1, tipoCarne: "artesanal" }],
    pagamento: "Pix",
    condominio: "Não",
  };
  const c = await f.servico.conferir({ pedido: entrada });
  const cred = { chave: "e".repeat(64) };
  await f.servico.salvar({ pedido: c.pedido, ...cred });
  const estado = async () => (await f.pagamentos.estado(cred)).pedido;
  const fila = () => [...f.registros.keys()].filter((k) => k.startsWith("filaCozinha/")).length;
  await f.pagamentos.balcao({ ...cred, valor: 15 });
  assert.equal((await estado()).recebido, 0);
  assert.equal((await estado()).saldoOnline, c.pedido.valorTotal - 15);
  assert.equal(fila(), 0);
  async function pagar(valor, forma, chave) {
    const r = await f.pagamentos.criarCobranca({
      ...cred,
      valor,
      forma,
      chaveCobranca: chave.repeat(48),
    });
    const ordem = f.ordens.get("ORDE_" + r.cobranca.id),
      charge = ordem.charges[0];
    charge.status = "PAID";
    charge.paid_at = new Date().toISOString();
    charge.amount.summary.paid = charge.amount.value;
    const raw = JSON.stringify({ id: ordem.id });
    await f.pagamentos.notificar({ raw, assinatura: f.assinatura(raw) });
    await f.pagamentos.notificar({ raw, assinatura: f.assinatura(raw) });
  }
  await pagar(5, "Pix", "1");
  assert.equal(fila(), 0);
  await pagar(c.pedido.valorTotal - 20, "Débito", "2");
  const p = await estado();
  assert.equal(p.recebido, c.pedido.valorTotal - 15);
  assert.equal(p.quitado, false);
  assert.equal(p.enviadoCozinha, true);
  assert.equal(fila(), 1);
  const pedido = [...f.registros.entries()].find(([k]) => k.startsWith("pedidos/"));
  assert.equal(pedido[1].recebimentosPedido.length, 2, "avisos repetidos não duplicam entradas");
  await assert.rejects(f.pagamentos.balcao({ ...cred, valor: 0 }), /já foi enviado/);
  await f.pagamentos.confirmarBalcao({
    authorization: "admin",
    pedidoId: pedido[0].split("/")[1],
    forma: "Dinheiro",
    valor: 15,
    chaveRecebimento: "3".repeat(48),
  });
  assert.equal((await estado()).quitado, true);
  assert.equal(fila(), 1, "receber dinheiro não repete produção");
  const visita = { mesa: 3, segredo: "4".repeat(64), nome: "Mesa Teste" };
  await f.mesas.iniciar(visita);
  await f.mesas.enviar({ ...visita, itens: entrada.itens, valorTotalEsperado: 25 });
  await f.pagamentos.balcao({ ...visita, valor: 25 });
  assert.equal(
    (await f.pagamentos.estado(visita)).pedido.enviadoCozinha,
    false,
    "mesa aguarda recebimento real no balcão",
  );
  assert.equal(fila(), 1);
  console.log(
    "Entrega dividida: Pix + débito + dinheiro pendente, sem duplicação; mesa aguarda recebimento.",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
