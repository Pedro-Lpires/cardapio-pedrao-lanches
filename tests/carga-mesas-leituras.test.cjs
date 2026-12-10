// Mede chamadas dos serviços reais num banco fictício, não o faturamento do Firestore.
const assert = require("node:assert/strict");
const { fixture } = require("./pedido-publico.test.cjs");
const { criarServicoMesaPublica } = require("../api/_lib/mesa-publica.cjs");
const { criarLimitadorPedido } = require("../api/_lib/pedido-publico-runtime.cjs");

async function simular(historicos) {
  const f = fixture();
  for (let n = 0; n < historicos; n++)
    f.registros.set("pedidos/antigo-" + n, {
      dataMs: Date.parse("2026-10-01T22:00:00Z"),
      diaOperacional: "2026-10-01",
      tipo: "Retirada",
    });
  const total = { leituras: 0, gravacoes: 0, consultas: 0 };
  const consultar = async (fn) => {
    const snap = await fn();
    total.leituras += snap.docs ? Math.max(1, snap.docs.length) : 1;
    total.consultas++;
    return snap;
  };
  const envolver = (alvo) =>
    new Proxy(alvo, {
      get(obj, campo) {
        if (campo === "get") return () => consultar(() => obj.get());
        if (["doc", "where", "limit", "collection"].includes(campo))
          return (...args) => envolver(obj[campo](...args));
        return obj[campo];
      },
    });
  const collection = f.db.collection.bind(f.db);
  f.db.collection = (...args) => envolver(collection(...args));
  const transaction = f.db.runTransaction.bind(f.db);
  f.db.runTransaction = (fn) =>
    transaction((t) =>
      fn({
        get: (ref) => consultar(() => t.get(ref)),
        set: (...args) => {
          total.gravacoes++;
          return t.set(...args);
        },
        update: (...args) => {
          total.gravacoes++;
          return t.update(...args);
        },
      }),
    );
  const mesas = criarServicoMesaPublica({
    db: f.db,
    pedidos: f.servico,
    auth: { createCustomToken: async () => "ficticio" },
    consumirTentativa: criarLimitadorPedido(f.db, {
      colecao: "authTentativasMesa",
      limites: [600, 300, 100],
    }),
    agora: () => Date.parse("2026-11-03T18:00:00Z"),
  });
  const etapas = [];
  const primeiraMesaPorAcao = {};
  for (let mesa = 1; mesa <= 20; mesa++) {
    const antes = { ...total };
    const visita = { mesa, nome: "TESTE CODEX", segredo: mesa.toString(16).padStart(64, "0") };
    async function etapa(nome, executar) {
      const antes = { ...total };
      const resultado = await executar();
      if (mesa === 1)
        primeiraMesaPorAcao[nome] = Object.fromEntries(
          Object.keys(total).map((k) => [k, total[k] - antes[k]]),
        );
      return resultado;
    }
    await etapa("consultarEstadoQR", () => mesas.estado({ mesa }));
    await etapa("identificarCliente", () => mesas.iniciar(visita));
    const dados = {
      ...visita,
      itens: [{ produtoId: "bagunca", quantidade: 2, tipoCarne: "artesanal" }],
      valorTotalEsperado: 50,
    };
    const enviado = await etapa("enviarPedido", () => mesas.enviar(dados));
    assert.equal(f.registros.get("comandas/" + enviado.sessao.comandaId).valorTotal, 50);
    const gravacoesAntes = total.gravacoes;
    assert.equal(
      (await etapa("reenviarMesmaConfirmacao", () => mesas.enviar(dados))).sessao.comandaId,
      enviado.sessao.comandaId,
    );
    assert.equal(
      total.gravacoes,
      gravacoesAntes + 2,
      "Reenvio só atualiza os dois limitadores, sem uma segunda venda",
    );
    await etapa("retomarVisita", () => mesas.retomar(visita));
    etapas.push(Object.fromEntries(Object.keys(total).map((k) => [k, total[k] - antes[k]])));
  }
  assert.equal([...f.registros.keys()].filter((p) => p.startsWith("comandas/")).length, 20);
  assert.equal([...f.registros.keys()].filter((p) => p.startsWith("filaCozinha/")).length, 20);
  return { total, primeiraMesa: etapas[0], demaisMesas: etapas[1], primeiraMesaPorAcao };
}
(async () => {
  const semHistorico = await simular(0);
  const comHistorico = await simular(1000);
  assert.deepEqual(
    comHistorico,
    semHistorico,
    "Pedidos de jornadas anteriores não aumentam as leituras do QR",
  );
  require("node:fs").writeFileSync(
    "tests/medicao-qr.json",
    JSON.stringify(semHistorico, null, 2) + "\n",
  );
  console.log(
    "Medição simulada de 20 mesas (estado, identificação, envio, reenvio e retomada): " +
      JSON.stringify(semHistorico),
  );
  console.log(
    "PASS: 20 comandas e 20 produções; reenvio idempotente; limitadores reais incluídos; 1000 pedidos antigos não ampliam as leituras. Exclui catálogo inicial, Auth, regras, índices, listeners e retries reais.",
  );
})().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});
