const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs"),
  vm = require("node:vm");
const { fixture } = require("./pedido-publico.test.cjs");
const { criarServicoPagamentosOnline } = require("../api/_lib/pagamentos-online.cjs");
const { criarServicoMesaPublica } = require("../api/_lib/mesa-publica.cjs");
const { criarPagBank, codigoNotificacaoSandbox } = require("../api/_lib/pagbank.cjs");
const { modoPagamentoLojaUI } = require("../js/loja-regras.js");
const recebido = (id, parte, valor, forma = "PIX") => ({
  id,
  reference_id: parte,
  charges: [
    {
      id: "CHAR_" + id.slice(5),
      status: "PAID",
      paid_at: "2026-11-24T20:00:00Z",
      amount: { currency: "BRL", value: valor, summary: { paid: valor, refunded: 0 } },
      payment_method: { type: forma },
    },
  ],
});
async function montar(ambiente = "sandbox") {
  const f = fixture();
  let ordem,
    checkout,
    criacoes = 0,
    falharCriacao = false;
  const pagbank = {
    ambiente,
    verificarAssinatura: (r, a) => a === "autentica",
    consultarPedido: async () => ordem,
    consultarCheckout: async () => checkout,
    criar: async ({ id, centavos }) => {
      criacoes++;
      if (falharCriacao) {
        falharCriacao = false;
        throw Error("Resposta perdida");
      }
      return {
        checkoutId: "CHEC_" + id,
        url: "https://pagamento.pagbank.com.br/pagamento?code=" + id,
        expiraEm: Date.now() + 60000,
      };
    },
  };
  const equipe = {
    perfil: async (authorization) => {
      if (!["admin", "atendente", "chapa"].includes(authorization))
        throw Object.assign(Error("Não autorizado"), { status: 401 });
      return {
        funcionario: {
          id: authorization,
          nome: authorization,
          admin: authorization === "admin",
          perfil: authorization === "chapa" ? "chapa" : "atendimento",
        },
      };
    },
  };
  const servico = criarServicoPagamentosOnline({ db: f.db, pedidos: f.servico, equipe, pagbank });
  f.registros.set("config/loja", {
    aberta: true,
    pagamentos: { site: "online_dinheiro", mesa: "online_dinheiro" },
  });
  f.mesas = criarServicoMesaPublica({
    db: f.db,
    auth: { createCustomToken: async () => "token" },
    pedidos: f.servico,
    consumirTentativa: async () => {},
  });
  return {
    ...f,
    pagamentos: servico,
    criacoes: () => criacoes,
    ordem: (o) => (ordem = o),
    checkout: (c) => (checkout = c),
    falharCriacao: () => (falharCriacao = true),
    notificar: (id) => servico.notificar({ raw: JSON.stringify({ id }), assinatura: "autentica" }),
  };
}
(async () => {
  assert.equal(modoPagamentoLojaUI({}), "normal");
  const teste = await montar();
  const visitaTeste = { mesa: 4, segredo: "b".repeat(64), nome: "Checkout Sandbox" };
  await teste.mesas.iniciar(visitaTeste);
  const pedidoTeste = await teste.mesas.enviar({
    ...visitaTeste,
    itens: [{ produtoId: "bagunca", quantidade: 1, tipoCarne: "artesanal" }],
    valorTotalEsperado: 25,
  });
  const { cobranca: cobrancaTeste } = await teste.pagamentos.criarCobranca({
    ...visitaTeste,
    chaveCobranca: "5".repeat(48),
    valor: 25,
    forma: "Crédito",
  });
  const aviso = { parteId: cobrancaTeste.id, ordemId: "ORDE_sandbox" };
  const checkout = { id: "CHEC_" + aviso.parteId, reference_id: aviso.parteId };
  const caminhoPedido = "pedidos/" + pedidoTeste.sessao.pedidoId;
  const lotesTeste = () => [...teste.registros.keys()].filter((k) => k.startsWith("filaCozinha/"));
  teste.ordem(recebido(aviso.ordemId, aviso.parteId, 2500, "CREDIT_CARD"));
  teste.checkout({ ...checkout, orders: [{ id: "ORDE_diferente" }] });
  await assert.rejects(teste.pagamentos.reconciliarCheckoutSandbox(aviso), /não pertence/);
  assert.equal(lotesTeste().length, 0);
  teste.checkout({ ...checkout, orders: [{ id: aviso.ordemId }] });
  teste.ordem(recebido(aviso.ordemId, aviso.parteId, 1, "CREDIT_CARD"));
  await assert.rejects(teste.pagamentos.reconciliarCheckoutSandbox(aviso), /valor confirmado/);
  assert.equal(lotesTeste().length, 0);
  teste.ordem(recebido(aviso.ordemId, aviso.parteId, 2500, "CREDIT_CARD"));
  await teste.pagamentos.reconciliarCheckoutSandbox(aviso);
  await teste.pagamentos.reconciliarCheckoutSandbox(aviso);
  assert.equal(teste.registros.get(caminhoPedido).recebimentosPedido.length, 1);
  assert.equal(teste.registros.get(caminhoPedido).pagamentoConfirmado, true);
  assert.equal(lotesTeste().length, 1);
  await assert.rejects(
    (await montar("producao")).pagamentos.reconciliarCheckoutSandbox(aviso),
    (e) => e.status === 403,
  );
  const f = await montar();
  const visita = { mesa: 2, segredo: "a".repeat(64), nome: "Ana" };
  await f.mesas.iniciar(visita);
  const a = await f.mesas.enviar({
    ...visita,
    itens: [{ produtoId: "bagunca", quantidade: 1, tipoCarne: "artesanal" }],
    valorTotalEsperado: 25,
  });
  const id = a.sessao.pedidoId;
  assert.equal(f.registros.get("pedidos/" + id).pagamentoAntecipado, true);
  assert.equal(
    [...f.registros.keys()].some((p) => p.startsWith("filaCozinha/")),
    false,
    "não prepara antes de pagar",
  );
  assert.equal(
    (await f.mesas.iniciar({ ...visita, nome: "João", segredo: "b".repeat(64) })).sessao
      .pedidoEnviado,
    false,
    "outra pessoa entra na mesa ocupada neste modo",
  );
  await assert.rejects(
    f.pagamentos.desocuparMesa({ authorization: "admin", mesaId: "mesa-2" }),
    /pendente/,
  );
  await assert.rejects(
    f.pagamentos.estado({ ...visita, segredo: "c".repeat(64) }),
    (e) => e.status === 403,
  );
  await f.pagamentos.balcao(visita);
  await assert.rejects(
    f.pagamentos.configurar({ authorization: "admin", modos: { site: "normal", mesa: "normal" } }),
    /aguardando pagamento/,
  );
  assert.equal((await f.pagamentos.pendentes({ authorization: "atendente" })).pedidos.length, 1);
  await assert.rejects(f.pagamentos.pendentes({ authorization: "chapa" }), /Acesso/);
  await assert.rejects(
    f.pagamentos.confirmarBalcao({
      authorization: "atendente",
      pedidoId: id,
      chaveRecebimento: "1".repeat(48),
      forma: "Dinheiro",
      valor: 26,
    }),
    /ultrapassa/,
  );
  const primeiro = {
    authorization: "atendente",
    pedidoId: id,
    chaveRecebimento: "1".repeat(48),
    forma: "Dinheiro",
    valor: 10,
  };
  // Simula uma cobrança aberta entre o clique do atendente e a gravação no banco.
  const transacionar = f.db.runTransaction;
  f.db.runTransaction = (fn) => {
    f.db.runTransaction = transacionar;
    f.registros.get("pedidos/" + id).cobrancaPendenteId = "cobrancaConcorrente";
    return transacionar(fn);
  };
  await assert.rejects(f.pagamentos.confirmarBalcao(primeiro), /cobrança online em andamento/);
  assert.equal((f.registros.get("pedidos/" + id).recebimentosPedido || []).length, 0);
  f.registros.get("pedidos/" + id).cobrancaPendenteId = null;
  assert.equal((await f.pagamentos.confirmarBalcao(primeiro)).pedido.saldo, 15);
  await f.pagamentos.confirmarBalcao(primeiro);
  assert.equal(f.registros.get("pedidos/" + id).recebimentosPedido.length, 1);
  const cobranca = await f.pagamentos.criarCobranca({
    ...visita,
    valor: 5,
    chaveCobranca: "2".repeat(48),
  });
  const repetida = await f.pagamentos.criarCobranca({
    ...visita,
    valor: 5,
    chaveCobranca: "2".repeat(48),
  });
  assert.equal(cobranca.cobranca.id, repetida.cobranca.id);
  assert.equal(f.criacoes(), 1);
  assert.equal(
    (await f.pagamentos.estado(visita)).cobranca.url,
    cobranca.cobranca.url,
    "recupera link após recarga",
  );
  await assert.rejects(
    f.pagamentos.criarCobranca({ ...visita, valor: 5, chaveCobranca: "3".repeat(48) }),
    /andamento/,
  );
  await assert.rejects(
    f.pagamentos.notificar({ raw: '{"id":"ORDE_1"}', assinatura: "falsa" }),
    /autenticada/,
  );
  f.ordem(recebido("ORDE_1", cobranca.cobranca.id, 500));
  await f.notificar("ORDE_1");
  assert.equal(f.registros.get("pedidos/" + id).cobrancaPendenteId, null);
  // Um registro antigo pode ter recebido a parcela antes de liberar a cobrança.
  f.registros.get("pedidos/" + id).cobrancaPendenteId = cobranca.cobranca.id;
  await f.notificar("ORDE_1");
  assert.equal(f.registros.get("pedidos/" + id).cobrancaPendenteId, null);
  assert.equal((await f.pagamentos.estado(visita)).pedido.saldo, 10);
  assert.equal(f.registros.get("pedidos/" + id).recebimentosPedido.length, 2);
  assert.ok(
    f.registros.get("pedidos/" + id).diasConsultaFinanceiro.includes("2026-11-24"),
    "Webhook inclui o dia do recebimento no índice",
  );
  assert.ok(
    f.registros.get("comandas/" + id).diasConsultaFinanceiro.includes("2026-11-24"),
    "Comanda vinculada também recebe o índice",
  );
  const ultimo = await f.pagamentos.criarCobranca({
    ...visita,
    valor: 10,
    chaveCobranca: "4".repeat(48),
  });
  f.ordem(recebido("ORDE_2", ultimo.cobranca.id, 1001));
  await assert.rejects(f.notificar("ORDE_2"), /valor/);
  f.ordem(recebido("ORDE_2", ultimo.cobranca.id, 1000, "CREDIT_CARD"));
  await Promise.all([f.notificar("ORDE_2"), f.notificar("ORDE_2")]);
  const p = (await f.pagamentos.estado(visita)).pedido;
  assert.equal(p.quitado, true);
  assert.equal(p.recebido, 25);
  assert.equal([...f.registros.keys()].filter((p) => p.startsWith("filaCozinha/")).length, 1);
  assert.equal(f.registros.get("mesas/mesa-2").ocupada, true, "pagar não desocupa");
  assert.deepEqual(
    f.registros.get("comandas/" + id).pagamentos.map((r) => r.valorPago),
    [10, 5, 10],
  );
  assert(
    f.registros.get("comandas/" + id).pagamentos.every((r) => !r.forma && r.pagoEm),
    "financeiro usa recebimentos individuais com data, não o formato legado de fechamento",
  );
  assert.equal(
    f.registros
      .get("comandas/" + id)
      .pagamentos.reduce(
        (s, r) => s + r.itensFinanceiro.reduce((s, i) => s + Math.round(i.subtotal * 100), 0),
        0,
      ),
    2500,
  );
  await f.pagamentos.desocuparMesa({ authorization: "atendente", mesaId: "mesa-2" });
  assert.equal(f.registros.get("mesas/mesa-2").ocupada, false);
  assert.equal(f.registros.get("comandas/" + id).status, "Fechada");
  assert.equal(f.registros.get("pedidos/" + id).recebimentosPedido.length, 3, "preserva histórico");
  assert.equal((await f.mesas.retomar(visita)).sessaoEncerrada, true);
  const site = {
    tipo: "Retirada",
    nome: "Cliente Site",
    telefone: "65999999999",
    itens: [{ produtoId: "bagunca", quantidade: 1, tipoCarne: "artesanal" }],
    pagamento: "Pix",
  };
  const chaveSite = "d".repeat(64),
    cotacao = await f.servico.conferir({ pedido: site });
  const salvo = await f.servico.salvar({ pedido: cotacao.pedido, chave: chaveSite });
  assert.equal(salvo.pedido.pagamentoAntecipado, true);
  assert.equal((await f.pagamentos.estado({ chave: chaveSite })).pedido.saldo, 25);
  await assert.rejects(f.pagamentos.estado({ chave: "e".repeat(64) }), /encontrado/);
  f.falharCriacao();
  await assert.rejects(
    f.pagamentos.criarCobranca({ chave: chaveSite, valor: 25, chaveCobranca: "9".repeat(48) }),
    /perdida/,
  );
  const recuperado = await f.pagamentos.estado({ chave: chaveSite });
  assert(recuperado.cobranca.url, "recupera criação interrompida sem outra chave ou pedido");
  const zerado = { ...salvo.pedido, id: "zerado", valorTotal: 0, pagamentoConfirmado: false };
  f.registros.set("pedidos/zerado", zerado);
  const gratis = await f.pagamentos.estado({
    equipe: true,
    authorization: "admin",
    pedidoId: "zerado",
  });
  assert.equal(gratis.pedido.quitado, true);
  assert.equal(gratis.pedido.recebido, 0);
  assert.equal(gratis.pedido.enviadoCozinha, true);
  await assert.rejects(
    f.pagamentos.configurar({
      authorization: "atendente",
      modos: { site: "normal", mesa: "normal" },
    }),
    /Acesso/,
  );
  const bloqueado = criarServicoPagamentosOnline({
    db: f.db,
    equipe: { perfil: async () => ({ funcionario: { admin: true } }) },
    pedidos: f.servico,
    pronto: () => false,
  });
  await assert.rejects(
    bloqueado.configurar({ modos: { site: "normal", mesa: "online_dinheiro" } }),
    /homologue/,
  );
  const cancelado = await montar();
  await cancelado.mesas.iniciar(visita);
  const enviado = await cancelado.mesas.enviar({
    ...visita,
    itens: [{ produtoId: "bagunca", quantidade: 1, tipoCarne: "artesanal" }],
    valorTotalEsperado: 25,
  });
  const idCancelado = enviado.sessao.pedidoId;
  const aguardando = await cancelado.pagamentos.criarCobranca({
    ...visita,
    valor: 25,
    chaveCobranca: "7".repeat(48),
  });
  const ctxCancelamento = vm.createContext({ db: cancelado.db, Date, Set, Map });
  vm.runInContext(fs.readFileSync("js/mesas-limpeza.js", "utf8"), ctxCancelamento);
  await ctxCancelamento.cancelarComandasMesasOperacao({ comandaId: enviado.sessao.comandaId });
  assert.equal(cancelado.registros.get("pedidos/" + idCancelado).cancelado, true);
  cancelado.ordem(recebido("ORDE_tardio", aguardando.cobranca.id, 2500));
  await cancelado.notificar("ORDE_tardio");
  await cancelado.notificar("ORDE_tardio");
  assert.equal(
    [...cancelado.registros.keys()].filter((p) => p.startsWith("filaCozinha/")).length,
    0,
    "Pagamento tardio não ressuscita pedido cancelado",
  );
  assert.equal(
    cancelado.registros.get("pedidos/" + idCancelado).recebimentosPedido.length,
    1,
    "Pagamento tardio fica registrado uma vez para conferência",
  );
  assert.equal(cancelado.registros.get("pedidos/" + idCancelado).pagamentoRequerConferencia, true);
  assert.equal(cancelado.registros.get("comandas/" + idCancelado).status, "Cancelada");
  let requisicao;
  const banco = criarPagBank({
    token: "segredo-teste",
    siteUrl: "https://loja.exemplo/",
    fetchHttp: async (url, opts) => {
      requisicao = { url, opts };
      return {
        ok: true,
        json: async () => ({
          id: "CHEC_123",
          links: [{ rel: "PAY", href: "https://pagamento.pagbank.com.br/pagamento?code=123" }],
        }),
      };
    },
  });
  const raw = '{"id":"ORDE_1"}';
  assert.equal(
    banco.verificarAssinatura(
      raw,
      crypto
        .createHash("sha256")
        .update("segredo-teste-" + raw)
        .digest("hex"),
    ),
    true,
  );
  assert.equal(
    banco.verificarAssinatura(
      raw + " ",
      crypto
        .createHash("sha256")
        .update("segredo-teste-" + raw)
        .digest("hex"),
    ),
    false,
  );
  await banco.criar({ id: "pg_teste", centavos: 1234, numero: 1, retorno: "/index.html" });
  assert(requisicao.url.startsWith("https://sandbox.api.pagseguro.com/"));
  assert.equal(JSON.parse(requisicao.opts.body).items[0].unit_amount, 1234);
  assert(!JSON.parse(requisicao.opts.body).payment_methods.some((m) => m.type === "BOLETO"));
  assert.deepEqual(JSON.parse(requisicao.opts.body).payment_notification_urls, [
    "https://loja.exemplo/api/pagbank-notificacao",
  ]);
  const notificacaoSandbox = "https://webhook.exemplo/api/pagbank-notificacao";
  const chaveNotificacaoSandbox = Buffer.alloc(32, 23).toString("base64");
  for (const ambiente of ["sandbox", "producao"]) {
    await criarPagBank({
      ambiente,
      token: "segredo-teste",
      siteUrl: "https://loja.exemplo/",
      notificacaoSandbox,
      chaveNotificacaoSandbox,
      fetchHttp: async (url, opts) => {
        const corpo = JSON.parse(opts.body);
        assert.deepEqual(corpo.payment_notification_urls, [
          ambiente === "sandbox"
            ? notificacaoSandbox +
              "?n=" +
              codigoNotificacaoSandbox(chaveNotificacaoSandbox, "pg_teste")
            : "https://loja.exemplo/api/pagbank-notificacao",
        ]);
        assert.equal(corpo.return_url, "https://loja.exemplo/index.html");
        return {
          ok: true,
          json: async () => ({
            id: "CHEC_123",
            links: [{ rel: "PAY", href: "https://pagamento.pagbank.com.br/pagamento?code=123" }],
          }),
        };
      },
    }).criar({ id: "pg_teste", centavos: 1234, retorno: "/index.html" });
  }
  assert.notEqual(
    codigoNotificacaoSandbox(chaveNotificacaoSandbox, "pg_teste"),
    codigoNotificacaoSandbox(chaveNotificacaoSandbox, "pg_outra_cobranca"),
  );
  console.log(
    "PASS: PagBank sandbox, assinatura íntegra, partes sem duplicação, dinheiro/Pix/crédito, saldo e permissões, cozinha só ao quitar, mesa ocupada até liberar e histórico preservado.",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
