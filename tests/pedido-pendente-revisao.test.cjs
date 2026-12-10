const assert = require("node:assert/strict");
const { recebimentosRevisados } = require("../api/_lib/pedido-revisao.cjs");
const { criarEnsaio } = require("./pagamentos-fixture.cjs");
const item = { produtoId: "bagunca", quantidade: 2, tipoCarne: "artesanal" };
const entrada = {
  tipo: "Entrega",
  nome: "Cliente Teste",
  telefone: "65999999999",
  pagamento: "Pix",
  localizacao: "https://maps.google.com/?q=-15.5800566,-56.0560224",
  areaUrbanaConfirmada: true,
  itens: [item],
};
function ensaio() {
  const f = criarEnsaio();
  f.pg.origem = "http://localhost";
  f.pg.teste = "a".repeat(32);
  return f;
}
async function pagar(f, cred, valor, chave = "2") {
  const c = await f.pagamentos.criarCobranca({
    ...cred,
    valor,
    forma: "Pix",
    chaveCobranca: chave.repeat(48),
  });
  const o = f.ordens.get("ORDE_" + c.cobranca.id),
    ch = o.charges[0];
  ch.status = "PAID";
  ch.paid_at = new Date().toISOString();
  ch.amount.summary.paid = ch.amount.value;
  const raw = JSON.stringify({ id: o.id });
  await f.pagamentos.notificar({ raw, assinatura: f.assinatura(raw) });
}
(async () => {
  for (const taxaEntrega of [4, 4.29]) {
    const parcelas = recebimentosRevisados(
      {
        itens: [{ subtotal: 50 }, { subtotal: 8 }],
        taxaEntrega,
        descontoCupom: 5,
        descontoFidelidade: 10,
        valorTotal: 47,
      },
      [{ valor: 5 }, { valor: 42 }],
    );
    for (const parcela of parcelas) {
      const itens = parcela.itensFinanceiro.reduce((s, i) => s + i.subtotal, 0);
      const liquido =
        itens +
        parcela.taxaEntrega -
        parcela.descontoCupom -
        parcela.descontoFidelidade +
        parcela.ajusteArredondamento;
      assert.equal(Math.round(liquido * 100), parcela.valor * 100);
    }
    assert.equal(
      Math.round(parcelas.reduce((s, p) => s + p.taxaEntrega, 0) * 100),
      taxaEntrega * 100,
    );
  }
  const f = ensaio(),
    cred = { chave: "1".repeat(64) };
  const cot = await f.servico.conferir({ pedido: entrada });
  const salvo = (await f.servico.salvar({ ...cred, pedido: cot.pedido })).pedido;
  await pagar(f, cred, 15);
  const antes = f.registros.get("pedidos/" + salvo.id).recebimentosPedido[0];
  const cobrar = await f.pagamentos.criarCobranca({
    ...cred,
    valor: 15,
    forma: "Crédito",
    chaveCobranca: "3".repeat(48),
  });
  const novo = await f.servico.conferirRevisao({
    ...cred,
    pedido: { ...cot.pedido, itens: [item, { produtoId: "lata", quantidade: 1 }] },
  });
  assert.equal(novo.pedido.taxaEntrega, cot.pedido.taxaEntrega, "mesma entrega conserva taxa");
  assert.equal(novo.pedido.valorTotal, cot.pedido.valorTotal + 8);
  await assert.rejects(f.servico.revisar({ ...cred, pedido: novo.pedido }), /Encerre a cobrança/);
  await f.pagamentos.trocarCobranca(cred);
  const atualizado = (await f.servico.revisar({ ...cred, pedido: novo.pedido })).pedido;
  assert.equal(atualizado.id, salvo.id);
  assert.equal(atualizado.numero, salvo.numero);
  assert.equal(atualizado.valorPago, 15);
  assert.equal(atualizado.valorTotal, salvo.valorTotal + 8);
  assert.equal(atualizado.recebimentosPedido[0].id, antes.id);
  assert.equal(atualizado.recebimentosPedido[0].pagoEm, antes.pagoEm);
  assert.equal(
    Math.round(
      atualizado.recebimentosPedido[0].itensFinanceiro.reduce((s, i) => s + i.subtotal, 0) * 100,
    ) + Math.round(atualizado.recebimentosPedido[0].taxaEntrega * 100),
    1500,
  );
  assert.equal([...f.registros.keys()].filter((k) => k.startsWith("pedidos/")).length, 1);
  assert.equal([...f.registros.keys()].filter((k) => k.startsWith("filaCozinha/")).length, 0);
  assert.equal((await f.pagamentos.estado(cred)).pedido.saldo, atualizado.valorTotal - 15);
  await assert.rejects(f.servico.cancelarPendente(cred), /pagamento/);
  await pagar(f, cred, atualizado.valorTotal - 15, "4");
  assert.equal([...f.registros.keys()].filter((k) => k.startsWith("filaCozinha/")).length, 1);
  await assert.rejects(f.servico.revisar({ ...cred, pedido: novo.pedido }), /cozinha/);
  const g = ensaio(),
    auth = { authorization: "Bearer cliente" },
    key = { chave: "5".repeat(64) };
  Object.assign(g.registros.get("clientes/65999999999"), {
    fidelidadeAtiva: true,
    bonusDisponivel: 10,
  });
  g.registros.set("cuponsDesconto/TESTE", {
    ativo: true,
    uso: "unico",
    tipo: "pedido",
    modo: "valor",
    valor: 5,
    nome: "Teste",
  });
  g.registros.set("clientes/65999999999/cupons/TESTE", { ativo: true, usosRestantes: 1 });
  const q = await g.servico.conferir({
    ...auth,
    pedido: { ...entrada, descontoFidelidade: 10, cupomDescontoCodigo: "TESTE" },
  });
  const original = (await g.servico.salvar({ ...auth, ...key, pedido: q.pedido })).pedido;
  assert.equal(g.registros.get("clientes/65999999999").bonusDisponivel, 0);
  const q2 = await g.servico.conferirRevisao({
    ...auth,
    ...key,
    pedido: { ...q.pedido, itens: [item, { produtoId: "lata", quantidade: 1 }] },
  });
  await g.servico.revisar({ ...auth, ...key, pedido: q2.pedido });
  assert.equal(
    g.registros.get("clientes/65999999999").bonusDisponivel,
    0,
    "reserva não é debitada de novo",
  );
  assert.equal(
    g.registros.get("clientes/65999999999/cupons/TESTE").usosRestantes,
    0,
    "cupom não duplica uso na revisão",
  );
  await g.servico.cancelarPendente({ ...auth, ...key });
  await g.servico.cancelarPendente({ ...auth, ...key });
  assert.equal(
    g.registros.get("clientes/65999999999").bonusDisponivel,
    10,
    "cancelamento devolve uma vez",
  );
  assert.equal(g.registros.get("cuponsDesconto/TESTE").ativo, true);
  assert.equal(g.registros.get("clientes/65999999999/cupons/TESTE").usosRestantes, 1);
  assert.equal(g.registros.get("pedidos/" + original.id).cancelado, true);
  const m = ensaio(),
    visita = { mesa: 2, segredo: "6".repeat(64), nome: "Mesa" };
  await m.mesas.iniciar(visita);
  assert.equal(
    (await m.mesas.chamar({ ...visita, tipo: "atendente" })).repetido,
    false,
    "chama antes de enviar pedido",
  );
  assert.equal(
    (await m.mesas.chamar({ ...visita, tipo: "atendente" })).repetido,
    true,
    "sem chamados duplicados",
  );
  const envio = await m.mesas.enviar({ ...visita, itens: [item], valorTotalEsperado: 50 });
  await pagar(m, visita, 20, "7");
  await m.mesas.revisar({
    ...visita,
    itens: [item, { produtoId: "lata", quantidade: 1 }],
    valorTotalEsperado: 58,
  });
  const estado = (await m.pagamentos.estado(visita)).pedido;
  assert.equal(estado.total, 58);
  assert.equal(estado.recebido, 20);
  assert.equal(estado.saldo, 38);
  assert.equal(estado.enviadoCozinha, false);
  assert.equal(estado.pedidoId, envio.sessao.pedidoId);
  console.log(
    "Pedido pendente: acréscimo mantém ID, taxa e pagamento parcial; cobrança antiga encerrada, cancelamento devolve reservas uma vez, mesa revisa sem duplicar e chama antes de pedir.",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
