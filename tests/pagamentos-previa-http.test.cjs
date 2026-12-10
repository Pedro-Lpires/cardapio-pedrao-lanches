const assert = require("node:assert/strict");
const { criarServidorPreview } = require("./servidor-local.cjs");
const { criarCheckoutProtegidoUI } = require("../js/checkout-protegido-ui.js");
const crypto = require("node:crypto");
(async () => {
  const servidor = criarServidorPreview();
  await new Promise((r) => servidor.listen(0, "127.0.0.1", r));
  try {
    const origem = "http://127.0.0.1:" + servidor.address().port,
      base = origem + "/tests/pagamentos-api/" + "a".repeat(32);
    async function post(rota, body) {
      const r = await fetch(base + "/" + rota, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: origem },
        body: JSON.stringify(body),
      });
      const d = await r.json();
      assert.equal(r.status, 200, JSON.stringify(d));
      return d;
    }
    assert.equal((await (await fetch(base + "/loja")).json()).pagamentos.site, "online_dinheiro");
    const cred = { chave: "b".repeat(64) };
    const cot = await post("pedido-publico", {
      acao: "conferir",
      pedido: {
        tipo: "Retirada",
        nome: "Teste HTTP",
        telefone: "65999999999",
        itens: [{ produtoId: "lanche1", quantidade: 1, tipoCarne: "artesanal" }],
        pagamento: "Pix",
      },
    });
    const salvo = await post("pedido-publico", { acao: "salvar", pedido: cot.pedido, ...cred });
    assert.equal(salvo.pedido.pagamentoAntecipado, true);
    const cob = await post("pagamentos-online", {
      acao: "criarCobranca",
      ...cred,
      valor: 25,
      forma: "Pix",
      chaveCobranca: "c".repeat(48),
    });
    assert.equal(
      (await post("pagamentos-online", { acao: "estado", ...cred })).pedido.recebido,
      0,
      "gerar não confirma",
    );
    const ordem = new URL(cob.cobranca.url).searchParams.get("ordem");
    await post("banco?ordem=" + ordem, { acao: "recusar" });
    assert.equal(
      (await post("pagamentos-online", { acao: "estado", ...cred })).pedido.recebido,
      0,
      "recusa não confirma",
    );
    await post("pagamentos-online", { acao: "trocarCobranca", ...cred });
    assert.equal(
      (await post("pagamentos-online", { acao: "estado", ...cred })).cobranca,
      undefined,
    );
    const nova = await post("pagamentos-online", {
      acao: "criarCobranca",
      ...cred,
      valor: 25,
      forma: "Crédito",
      chaveCobranca: "f".repeat(48),
    });
    const ordemNova = new URL(nova.cobranca.url).searchParams.get("ordem");
    assert.notEqual(ordemNova, ordem);
    await post("banco?ordem=" + ordemNova, { acao: "aprovar" });
    const pago = await post("pagamentos-online", { acao: "estado", ...cred });
    assert.equal(pago.pedido.recebido, 25);
    assert.equal(pago.pedido.enviadoCozinha, true);
    const memoria = new Map();
    const cliente = criarCheckoutProtegidoUI({
      auth: {
        currentUser: null,
        onAuthStateChanged: (fn) => {
          queueMicrotask(() => fn(null));
          return () => {};
        },
      },
      storage: {
        getItem: (k) => memoria.get(k),
        setItem: (k, v) => memoria.set(k, v),
        removeItem: (k) => memoria.delete(k),
      },
      aleatorio: () => crypto.randomBytes(32),
      fetchHttp: (url, opts) => fetch(base + "/" + url.split("/").at(-1), opts),
    });
    const entrada = {
      tipo: "Retirada",
      nome: "Carrinho",
      telefone: "65999999999",
      pagamento: "Pix",
      itens: [{ produtoId: "lanche1", quantidade: 1, tipoCarne: "artesanal" }],
    };
    const quote = await cliente.conferir(entrada),
      inicial = (await cliente.salvar(quote.pedido)).pedido;
    const chave = JSON.parse(memoria.get("pedrao-checkout-pendente-v1")).chave;
    const parte = await post("pagamentos-online", {
      acao: "criarCobranca",
      chave,
      forma: "Pix",
      valor: 10,
      chaveCobranca: "d".repeat(48),
    });
    await post("banco?ordem=" + new URL(parte.cobranca.url).searchParams.get("ordem"), {
      acao: "aprovar",
    });
    await post("pagamentos-online", {
      acao: "criarCobranca",
      chave,
      forma: "Crédito",
      valor: 15,
      chaveCobranca: "e".repeat(48),
    });
    const revisao = await cliente.conferir({
      ...quote.pedido,
      itens: [...entrada.itens, { produtoId: "bebida1", quantidade: 1 }],
    });
    const atualizado = (await cliente.salvar(revisao.pedido)).pedido;
    assert.equal(
      atualizado.id,
      inicial.id,
      "cliente atualiza pedido existente, não retorna cobrança antiga",
    );
    assert.equal(atualizado.valorTotal, 30);
    assert.equal(atualizado.valorPago, 10);
    const novoSaldo = await post("pagamentos-online", { acao: "estado", chave });
    assert.equal(novoSaldo.pedido.saldo, 20);
    assert.equal(novoSaldo.cobranca, undefined);
    await assert.rejects(cliente.cancelarPendente(), /parte paga/);
    console.log(
      "Prévia HTTP: catálogo → pedido real de teste → cobrança → recusa/aprovação → cozinha.",
    );
  } finally {
    await new Promise((r) => servidor.close(r));
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
