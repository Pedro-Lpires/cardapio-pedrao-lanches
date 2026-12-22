const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const clone = (x) => JSON.parse(JSON.stringify(x));
function banco(inicial, falhar = false) {
  const dados = new Map(Object.entries(clone(inicial)));
  const ref = (path) => ({ path, id: path.split("/").at(-1), get: async () => snap(path) });
  const snap = (path) => ({
    ...ref(path),
    exists: dados.has(path),
    data: () => clone(dados.get(path)),
  });
  const query = (path, filtros = []) => ({
    doc: (id) => ref(path + "/" + id),
    where: (campo, op, valor) => query(path, [...filtros, [campo, valor]]),
    get: async () => ({
      docs: [...dados]
        .filter(
          ([p, d]) =>
            p.split("/").length === 2 &&
            p.startsWith(path + "/") &&
            filtros.every(([campo, valor]) => d[campo] === valor),
        )
        .map(([p]) => snap(p)),
    }),
  });
  return {
    dados,
    collection: query,
    runTransaction: async (fn) => {
      const escritas = [];
      const resultado = await fn({
        get: async (r) => {
          assert.equal(escritas.length, 0, "Ler antes de escrever");
          return snap(r.path);
        },
        update: (r, patch) => escritas.push([r.path, clone(patch)]),
      });
      if (falhar) throw Error("falha de rede");
      for (const [path, patch] of escritas) dados.set(path, { ...dados.get(path), ...patch });
      return resultado;
    },
  };
}
const inicial = {
  "mesas/m1": { numero: 1, ocupada: true },
  "mesas/m2": { numero: 2, ocupada: true },
  "comandas/c1": { mesa: 1, status: "Aberta", itens: [1], pagamentos: [] },
  "comandas/c2": {
    mesa: 1,
    status: "Aberta",
    itens: [2],
    pagamentos: [{ valorPago: 15, forma: "Pix", pagoEm: 10 }],
  },
  "comandas/c3": { mesa: 2, status: "Aberta", itens: [3], pagamentos: [] },
  "comandas/fechada": {
    mesa: 2,
    status: "Fechada",
    fechadoEm: 100,
    pagamentos: [{ valorPago: 20 }],
  },
  "filaCozinha/f1": { origemColecao: "comandas", origemId: "c1", status: "aguardando" },
  "filaCozinha/f2": { origemColecao: "comandas", origemId: "c2", status: "pronto" },
  "filaCozinha/entrega": { origemColecao: "pedidos", origemId: "c1", status: "aguardando" },
  "sessoesMesa/s1": { mesaId: "m1", status: "ativa" },
  "sessoesMesa/s2": { mesaId: "m2", status: "ativa" },
  "chamadosMesa/a1": { mesaId: "m1", status: "aberto" },
};
const ctx = vm.createContext({ Date, Set });
vm.runInContext(fs.readFileSync("js/mesas-limpeza.js", "utf8"), ctx);

async function conferirCancelamentoNoPainel() {
  const leitura = Promise.withResolvers();
  const confirmacao = Promise.withResolvers();
  const gravacao = Promise.withResolvers();
  const avisos = [];
  let progresso = "";
  let confirmou = 0;
  let gravou = 0;
  const botao = { textContent: "Cancelar comanda", setAttribute() {}, removeAttribute() {} };
  const area = { querySelector: () => null, prepend: (aviso) => avisos.push(aviso.textContent) };
  const tela = vm.createContext({
    document: {
      createElement: () => ({ setAttribute() {} }),
      getElementById: () => area,
    },
    avisoOperacao: (texto) => avisos.push(texto),
    mesaAbertaAtual: "m1",
    abrirMesaAtendente: async (id) => assert.equal(id, "m1"),
    lerComandaNavegacaoAtendenteUI: () => leitura.promise,
    confirmarOperacao: () => {
      confirmou++;
      return confirmacao.promise;
    },
    iniciarCarregamentoUI: (texto) => {
      progresso = texto;
      return () => (progresso = "");
    },
    cancelarComandasMesasOperacao: async ({ comandaConferida }) => {
      assert.equal(comandaConferida.id, "c1");
      gravou++;
      assert.match(progresso, /Cancelando comanda/i);
      await gravacao.promise;
    },
  });
  const fonte = fs.readFileSync("js/atendente.js", "utf8");
  vm.runInContext(
    fonte.slice(
      fonte.indexOf("const cancelamentosComandaAtendenteUI"),
      fonte.indexOf("async function calcularFidelidadeComandaAtendente"),
    ),
    tela,
  );
  const operacao = tela.cancelarComandaAtendente("c1", botao);
  assert.equal(botao.disabled, true);
  assert.match(botao.textContent, /Conferindo/);
  await tela.cancelarComandaAtendente("c1");
  leitura.resolve({ id: "c1", exists: true, data: () => ({ status: "Aberta" }) });
  await tela.cancelarComandaAtendente("c1");
  assert.equal(confirmou, 1);
  confirmacao.resolve(true);
  await tela.cancelarComandaAtendente("c1");
  assert.equal(gravou, 1);
  assert.match(botao.textContent, /Cancelando/);
  gravacao.resolve();
  await operacao;
  assert.equal(progresso, "");
  assert.deepEqual(avisos, ["✓ Comanda cancelada."]);

  tela.cancelarComandasMesasOperacao = async () => {
    throw Error("Sem conexão");
  };
  await tela.cancelarComandaAtendente("c1", botao);
  assert.equal(botao.disabled, false);
  assert.equal(botao.textContent, "Cancelar comanda");
  assert.equal(progresso, "");
  assert.match(avisos.at(-1), /Sem conexão/);
  tela.confirmarOperacao = async () => false;
  await tela.cancelarComandaAtendente("c1", botao);
  assert.equal(botao.disabled, false);
  assert.equal(avisos.length, 2);
}

(async () => {
  await conferirCancelamentoNoPainel();
  const pedidoPago = {
    comandaId: "c1",
    valorPago: 15,
    recebimentosPedido: [{ valor: 15, forma: "Pix", pagoEm: 10 }],
    cancelado: false,
  };
  const vinculado = {
    ...inicial,
    "comandas/c1": {
      ...inicial["comandas/c1"],
      pedidoOrigemId: "p1",
      pagamentos: [{ valorPago: 15, formas: [{ forma: "Pix", valor: 15 }], pagoEm: 10 }],
    },
    "pedidos/p1": pedidoPago,
    "pedidos/p2": { comandaId: "c1", cancelado: false },
    "pedidos/alheio": { comandaId: "outra", cancelado: false },
  };
  ctx.db = banco(vinculado);
  await assert.rejects(
    () => ctx.cancelarComandasMesasOperacao({ comandaId: "c1" }),
    /pagamento registrado/,
  );
  assert.deepEqual(Object.fromEntries(ctx.db.dados), vinculado);
  const comandaConferida = { id: "c1", exists: true, data: () => vinculado["comandas/c1"] };
  ctx.db.dados.set("comandas/c1", { ...vinculado["comandas/c1"], mesa: 2 });
  await assert.rejects(
    () =>
      ctx.cancelarComandasMesasOperacao({
        comandaId: "c1",
        comandaConferida,
        pagamentosConfirmados: true,
      }),
    /A mesa da comanda mudou/,
  );
  assert.equal(ctx.db.dados.get("comandas/c1").status, "Aberta");
  ctx.db = banco(vinculado);
  await ctx.cancelarComandasMesasOperacao({ comandaId: "c1", pagamentosConfirmados: true });
  for (const id of ["p1", "p2"]) assert.equal(ctx.db.dados.get("pedidos/" + id).cancelado, true);
  assert.deepEqual(
    ctx.db.dados.get("pedidos/p1").recebimentosPedido,
    pedidoPago.recebimentosPedido,
  );
  assert.equal(ctx.db.dados.get("pedidos/alheio").cancelado, false);
  ctx.db = banco(vinculado, true);
  await assert.rejects(
    () => ctx.cancelarComandasMesasOperacao({ comandaId: "c1", pagamentosConfirmados: true }),
    /rede/,
  );
  assert.deepEqual(
    Object.fromEntries(ctx.db.dados),
    vinculado,
    "Falha não cancela só metade do vínculo",
  );
  ctx.db = banco({ "comandas/sem-mesa": { status: "Aberta", mesa: null, pagamentos: [] } });
  await ctx.cancelarComandasMesasOperacao({ comandaId: "sem-mesa" });
  assert.equal(ctx.db.dados.get("comandas/sem-mesa").status, "Cancelada");
  ctx.db = banco({
    ...inicial,
    "comandas/legado-string": { mesa: "1", status: "Aberta", pagamentos: [] },
  });
  await ctx.cancelarComandasMesasOperacao({ comandaId: "legado-string" });
  assert.equal(ctx.db.dados.get("comandas/legado-string").status, "Cancelada");
  assert.equal(
    ctx.db.dados.get("mesas/m1").ocupada,
    true,
    "Outra comanda da mesma mesa preserva ocupacao",
  );
  ctx.db = banco(inicial);
  await assert.rejects(
    () => ctx.cancelarComandasMesasOperacao({ comandaId: "c2" }),
    /pagamento registrado/,
  );
  assert.deepEqual(Object.fromEntries(ctx.db.dados), inicial, "Aviso não altera nada");
  await ctx.cancelarComandasMesasOperacao({ comandaId: "c2", pagamentosConfirmados: true });
  assert.equal(ctx.db.dados.get("comandas/c2").status, "Cancelada");
  assert.deepEqual(ctx.db.dados.get("comandas/c2").pagamentos, inicial["comandas/c2"].pagamentos);
  assert.equal(ctx.db.dados.get("mesas/m1").ocupada, true, "Outra comanda mantém a mesa ocupada");
  assert.equal(ctx.db.dados.get("sessoesMesa/s1").status, "ativa");
  ctx.db = banco(inicial);
  const resultado = await ctx.cancelarComandasMesasOperacao({ pagamentosConfirmados: true });
  assert.equal(resultado.comandas, 3);
  assert.equal(resultado.comPagamento, 1);
  assert.equal(ctx.db.dados.get("mesas/m1").ocupada, false);
  assert.equal(ctx.db.dados.get("mesas/m2").ocupada, false);
  assert.equal(ctx.db.dados.get("mesas/m1").rodadaAutoatendimento, 1);
  assert.equal(ctx.db.dados.get("mesas/m2").rodadaAutoatendimento, 1);
  assert.equal(ctx.db.dados.get("sessoesMesa/s1").status, "encerrada");
  assert.equal(ctx.db.dados.get("chamadosMesa/a1").status, "cancelado");
  assert.equal(ctx.db.dados.get("filaCozinha/f1").status, "cancelado");
  assert.equal(ctx.db.dados.get("filaCozinha/f2").status, "pronto");
  assert.deepEqual(ctx.db.dados.get("filaCozinha/entrega"), inicial["filaCozinha/entrega"]);
  assert.deepEqual(ctx.db.dados.get("comandas/fechada"), inicial["comandas/fechada"]);
  assert.deepEqual(ctx.db.dados.get("comandas/c2").pagamentos, inicial["comandas/c2"].pagamentos);
  for (const id of ["c1", "c2", "c3"])
    assert.equal(
      ctx.db.dados.get("comandas/" + id).fechadoEm,
      undefined,
      "Limpeza não finaliza vendas",
    );
  ctx.db = banco(inicial, true);
  await assert.rejects(
    () => ctx.cancelarComandasMesasOperacao({ pagamentosConfirmados: true }),
    /rede/,
  );
  assert.deepEqual(
    Object.fromEntries(ctx.db.dados),
    inicial,
    "Falha não deixa metade das mesas limpa",
  );
  console.log(
    "PASS: limpeza atômica, cancelamento com pagamento confirmado, histórico preservado, cozinha, sessões e mesa compartilhada.",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
