const assert = require("node:assert/strict");
const { criarEnsaio } = require("./pagamentos-fixture.cjs");

const visita = { mesa: 2, nome: "Marco", segredo: "a".repeat(64) };
const pedido = (chave, produtoId = "bagunca", valorTotalEsperado = 25) => ({
  ...visita,
  chaveEnvio: chave.repeat(48),
  itens: [{ produtoId, quantidade: 1, tipoCarne: "artesanal" }],
  valorTotalEsperado,
});
const filas = (f) =>
  [...f.registros.entries()]
    .filter(([chave]) => chave.startsWith("filaCozinha/"))
    .map(([, fila]) => fila);

async function aprovar(f, chave, valor, forma = "Pix") {
  const { cobranca } = await f.pagamentos.criarCobranca({
    ...visita,
    valor,
    forma,
    chaveCobranca: chave.repeat(48),
  });
  const ordem = f.ordens.get("ORDE_" + cobranca.id);
  const carga = ordem.charges[0];
  carga.status = "PAID";
  carga.paid_at = new Date().toISOString();
  carga.amount.summary.paid = carga.amount.value;
  const raw = JSON.stringify({ id: ordem.id });
  await f.pagamentos.notificar({ raw, assinatura: f.assinatura(raw) });
  await f.pagamentos.notificar({ raw, assinatura: f.assinatura(raw) });
}

async function preparar(modo) {
  const f = criarEnsaio();
  f.pg.origem = "http://localhost";
  f.pg.teste = "a".repeat(32);
  f.registros.get("config/loja").pagamentos.mesa = modo;
  await f.mesas.iniciar(visita);
  return f;
}

(async () => {
  const normal = await preparar("normal");
  const [a, repetido] = await Promise.all(
    Array.from({ length: 2 }, () => normal.mesas.enviar(pedido("1"))),
  );
  assert.equal(a.sessao.pedidoId, repetido.sessao.pedidoId);
  assert.equal(filas(normal).length, 1);
  const b = await normal.mesas.enviar(pedido("2", "lata", 8));
  assert.equal(a.sessao.comandaId, b.sessao.comandaId);
  assert.equal(b.sessao.saldoMesa, 33);
  assert.deepEqual(
    filas(normal).map((fila) => fila.itens.map((item) => item.produtoId)),
    [["bagunca"], ["lata"]],
  );
  await normal.mesas.chamar({ ...visita, tipo: "atendente" });
  await normal.mesas.chamar({ ...visita, tipo: "conta" });
  assert.equal((await normal.mesas.chamar({ ...visita, tipo: "conta" })).repetido, true);
  const chamados = [...normal.registros.entries()].filter(([chave]) =>
    chave.startsWith("chamadosMesa/"),
  );
  assert.equal(chamados.length, 1);
  assert.equal(chamados[0][1].tipo, "conta");

  const opcional = await preparar("opcional");
  const envio = await opcional.mesas.enviar(pedido("3"));
  assert.equal(filas(opcional).length, 1);
  assert.equal(envio.sessao.pagamentoAntecipado, false);
  await opcional.mesas.prepararConta(visita);
  await assert.rejects(opcional.mesas.enviar(pedido("4")), /Conclua o pagamento/);
  opcional.registros.set("cuponsDesconto/MESA5", {
    ativo: true,
    uso: "unico",
    tipo: "pedido",
    modo: "valor",
    valor: 5,
  });
  const cotacao = await opcional.pagamentos.beneficiosMesa({ ...visita, codigoCupom: "MESA5" });
  assert.equal(cotacao.pedido.total, 20);
  assert.equal(opcional.registros.get("cuponsDesconto/MESA5").ativo, true);
  await aprovar(opcional, "5", 7);
  assert.equal(opcional.registros.get("cuponsDesconto/MESA5").ativo, false);
  await aprovar(opcional, "6", 13, "Débito");
  assert.equal(filas(opcional).length, 1);
  assert.equal((await opcional.mesas.minhaMesa(visita)).sessao.totalPagoMesa, 20);

  const antecipado = await preparar("online_dinheiro");
  const primeiro = await antecipado.mesas.enviar(pedido("7"));
  await antecipado.pagamentos.balcao(visita);
  assert.equal(filas(antecipado).length, 0);
  await antecipado.pagamentos.confirmarBalcao({
    pedidoId: primeiro.sessao.pedidoId,
    chaveRecebimento: "8".repeat(48),
    forma: "Dinheiro",
    valor: 25,
  });
  const segundo = await antecipado.mesas.enviar(pedido("9", "lata", 8));
  assert.notEqual(segundo.sessao.pedidoId, primeiro.sessao.pedidoId);
  assert.equal(segundo.sessao.pedidosMesa[0].pagamentoConfirmado, true);
  assert.equal(filas(antecipado).length, 1);
  await aprovar(antecipado, "b", 8);
  assert.equal(filas(antecipado).length, 2);
  assert.equal((await antecipado.mesas.minhaMesa(visita)).sessao.totalPagoMesa, 33);
  console.log(
    "PASS: Casinha normal, opcional, balcão, cancelamento de duplicidade, cupom e novo pedido.",
  );
})().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});
