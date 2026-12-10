// Teste manual com PagBank Sandbox real e banco de pedidos inteiramente em memória.
// O aviso é reproduzido localmente: isto NÃO testa a entrega de webhook por HTTPS.
const fs = require("node:fs");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");
const { parseEnv } = require("node:util");
const { fixture } = require("../tests/pedido-publico.test.cjs");
const { criarServicoMesaPublica } = require("../api/_lib/mesa-publica.cjs");
const { criarServicoPagamentosOnline } = require("../api/_lib/pagamentos-online.cjs");
const { criarPagBank } = require("../api/_lib/pagbank.cjs");
const { resumoEntradasFinanceiro } = require("../js/financeiro-calculos.js");
const arquivo = "tests/pagbank-fluxo-sandbox.json";
async function executar() {
  const env = parseEnv(fs.readFileSync(".env.local", "utf8"));
  assert.equal(env.PAGBANK_AMBIENTE, "sandbox");
  assert.equal(env.PAGBANK_PRODUCAO_LIBERADA, "false");
  const pagbank = criarPagBank({
    token: env.PAGBANK_TOKEN,
    ambiente: "sandbox",
    siteUrl: "https://cardapio-pedrao-lanches.vercel.app/",
    fetchHttp: (url, opcoes) => {
      assert.equal(new URL(url).origin, "https://sandbox.api.pagseguro.com");
      return fetch(url, opcoes);
    },
  });
  const f = fixture({ agora: Date.now });
  const equipe = {
    perfil: async (authorization) => {
      assert.equal(authorization, "equipe-ficticia");
      return { funcionario: { id: "teste", nome: "Teste Sandbox", admin: true } };
    },
  };
  const pagamentos = criarServicoPagamentosOnline({
    db: f.db,
    pedidos: f.servico,
    equipe,
    pagbank,
  });
  const mesas = criarServicoMesaPublica({
    db: f.db,
    auth: { createCustomToken: async () => "credencial-ficticia" },
    pedidos: f.servico,
    consumirTentativa: async () => {},
  });
  let estado;
  const fila = () => [...f.registros.keys()].filter((p) => p.startsWith("filaCozinha/")).length;
  if (process.argv.includes("--criar")) {
    if (fs.existsSync(arquivo))
      throw Error("Já existe um ensaio. Use --confirmar para continuá-lo.");
    f.registros.set("config/loja", {
      aberta: true,
      pagamentos: { site: "online_dinheiro", mesa: "online_dinheiro" },
    });
    const visita = {
      mesa: 2,
      segredo: crypto.randomBytes(32).toString("hex"),
      nome: "TESTE SANDBOX NAO PREPARAR",
    };
    await mesas.iniciar(visita);
    await mesas.enviar({
      ...visita,
      itens: [{ produtoId: "bagunca", quantidade: 1, tipoCarne: "artesanal" }],
      valorTotalEsperado: 25,
    });
    assert.equal(fila(), 0);
    const cobranca = await pagamentos.criarCobranca({
      ...visita,
      valor: 10,
      chaveCobranca: crypto.randomBytes(24).toString("hex"),
    });
    estado = {
      ambiente: "sandbox",
      firebaseRealAlterado: false,
      transporteWebhookTestado: false,
      visita,
      checkoutAtual: cobranca.cobranca,
      etapas: [{ etapa: "pedido-criado", recebido: 0, saldo: 25, fila: fila() }],
    };
  } else if (process.argv.includes("--confirmar")) {
    estado = JSON.parse(fs.readFileSync(arquivo, "utf8"));
    assert.equal(estado.ambiente, "sandbox");
    f.registros.clear();
    for (const [k, v] of estado.registros) f.registros.set(k, v);
    const parte = f.registros.get("cobrancasOnline/" + estado.checkoutAtual.id);
    assert.match(parte.checkoutId, /^CHEC_[A-Za-z0-9-]+$/);
    const r = await fetch("https://sandbox.api.pagseguro.com/checkouts/" + parte.checkoutId, {
      headers: { Authorization: "Bearer " + env.PAGBANK_TOKEN },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    assert.equal(r.status, 200);
    const checkout = await r.json();
    let houvePago = false;
    const statuses = [];
    for (const ordem of checkout.orders || []) {
      const dados = await pagbank.consultarPedido(ordem.id);
      statuses.push(...(dados.charges || []).map((c) => c.status));
      houvePago ||= dados.charges?.some((c) => c.status === "PAID");
      const raw = JSON.stringify({ id: ordem.id });
      const assinatura = crypto
        .createHash("sha256")
        .update(env.PAGBANK_TOKEN + "-" + raw)
        .digest("hex");
      await assert.rejects(
        pagamentos.notificar({ raw, assinatura: "0".repeat(64) }),
        /autenticada/,
      );
      await pagamentos.notificar({ raw, assinatura });
      const antes = JSON.stringify(f.registros.get("pedidos/" + parte.pedidoId).recebimentosPedido);
      await pagamentos.notificar({ raw, assinatura });
      assert.equal(
        JSON.stringify(f.registros.get("pedidos/" + parte.pedidoId).recebimentosPedido),
        antes,
      );
    }
    if (process.argv.includes("--recusa")) {
      assert.ok(statuses.includes("DECLINED"), "Exige recusa confirmada pela API do Sandbox");
      assert.equal(houvePago, false);
    } else if (!houvePago)
      throw Error("O Sandbox ainda não confirmou pagamento. Nenhum recebimento foi inventado.");
    const resumo = (await pagamentos.estado(estado.visita)).pedido;
    assert.equal(fila(), resumo.quitado ? 1 : 0);
    const comanda = f.registros.get("comandas/" + parte.pedidoId);
    assert.equal(
      (comanda.pagamentos || []).reduce((s, p) => s + p.valorPago, 0),
      resumo.recebido,
    );
    const financeiro = resumoEntradasFinanceiro(comanda.pagamentos || []);
    assert.equal(financeiro.recebido, resumo.recebido);
    if (resumo.quitado) {
      assert.equal(financeiro.formas["Crédito"], 10);
      assert.equal(financeiro.formas.Pix, 15);
      assert.equal(resumo.recebimentos.length, 2);
      assert.equal(f.registros.get("mesas/mesa-2").ocupada, true);
      estado.financeiroConferido = {
        recebido: financeiro.recebido,
        formas: financeiro.formas,
        recebimentos: 2,
        filaCozinha: fila(),
        mesaContinuaOcupada: true,
      };
    }
    estado.etapas.push({
      etapa: !houvePago ? "recusado" : resumo.quitado ? "quitado" : "parcial",
      statuses,
      ...resumo,
      fila: fila(),
      avisoRepetidoSemDuplicar: true,
    });
    if (houvePago && resumo.saldo > 0) {
      estado.checkoutAtual = (
        await pagamentos.criarCobranca({
          ...estado.visita,
          valor: resumo.saldo,
          chaveCobranca: crypto.randomBytes(24).toString("hex"),
        })
      ).cobranca;
    }
  } else throw Error("Use --criar ou --confirmar.");
  estado.registros = [...f.registros];
  fs.writeFileSync(arquivo, JSON.stringify(estado, null, 2) + "\n");
  console.log(
    JSON.stringify({
      ambiente: estado.ambiente,
      firebaseRealAlterado: false,
      transporteWebhookTestado: false,
      ultimaEtapa: estado.etapas.at(-1),
      checkout: estado.checkoutAtual,
    }),
  );
}
executar().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
