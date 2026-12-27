const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { mockDb } = require("./operacao.test.cjs");

const fonte = fs.readFileSync("js/atendente.js", "utf8");
function promessaControlada() {
  let resolver;
  const promessa = new Promise((resolve) => (resolver = resolve));
  return { promessa, resolver };
}

function prepararTela(modo) {
  const confirmar = promessaControlada();
  const gravar = promessaControlada();
  const atualizar = promessaControlada();
  const status = { setAttribute() {}, remove() {} };
  const formulario = {
    classList: { add() {} },
    setAttribute() {},
    addEventListener() {},
    querySelector: () => status,
    showModal() {
      this.aberto = true;
    },
    close() {
      this.aberto = false;
    },
    remove() {
      this.aberto = false;
    },
  };
  const avisos = [];
  const chamadas = { confirmacoes: 0, registros: 0, fecharPainel: 0 };
  const ctx = vm.createContext({
    document: {
      getElementById: () => null,
      querySelector: () => ({ value: "Pix" }),
      createElement: (tag) => (tag === "dialog" ? formulario : status),
      body: { append() {} },
    },
    setTimeout: () => {},
    alert: (texto) => assert.fail(texto),
    confirmarOperacao: () => {
      chamadas.confirmacoes++;
      return confirmar.promessa;
    },
    avisoOperacao: (texto) => avisos.push(texto),
    fecharPainelPagamento: () => chamadas.fecharPainel++,
  });
  const inicio = fonte.indexOf("const pagamentosAtendenteEmAndamento");
  vm.runInContext(
    fonte.slice(
      inicio,
      fonte.indexOf("async function registrarPagamentoTudoJuntoAtendente", inicio),
    ),
    ctx,
  );
  const separado = fonte.indexOf("async function confirmarPagamentoSeparado(");
  vm.runInContext(
    fonte.slice(
      separado,
      fonte.indexOf("async function registrarPagamentoSeparadoAtendente", separado),
    ),
    ctx,
  );

  ctx["registrarPagamento" + modo + "Atendente"] = async (id, total, formas, registrado) => {
    chamadas.registros++;
    assert.equal(id, "mesa");
    assert.equal(formas[0].forma, "Pix");
    assert.equal(formas[0].valor, total);
    const erroAoGravar = await gravar.promessa;
    if (erroAoGravar) throw erroAoGravar;
    registrado();
    const erroAoAtualizar = await atualizar.promessa;
    if (erroAoAtualizar) throw erroAoAtualizar;
  };
  return {
    confirmar,
    gravar,
    atualizar,
    formulario,
    status,
    avisos,
    chamadas,
    clicar: (botao) => ctx["confirmarPagamento" + modo]("mesa", 25, botao),
  };
}

(async () => {
  for (const modo of ["TudoJunto", "Separado"]) {
    const tela = prepararTela(modo);
    const botao = { disabled: false };
    const primeiro = tela.clicar(botao);
    assert.equal(botao.disabled, true);
    await tela.clicar(botao);
    assert.equal(tela.chamadas.confirmacoes, 1);

    tela.confirmar.resolver(true);
    await tela.clicar(botao);
    assert.equal(tela.formulario.aberto, true);
    assert.match(tela.formulario.innerHTML, /Registrando pagamento/);
    assert.equal(tela.chamadas.registros, 1);
    tela.gravar.resolver();
    await tela.clicar(botao);
    assert.match(tela.status.textContent, /Pagamento registrado/);
    assert.equal(
      tela.formulario.aberto,
      false,
      "A confirmação libera a tela antes do recarregamento",
    );
    assert.equal(tela.chamadas.registros, 1);

    tela.atualizar.resolver(Error("Falha ao recarregar"));
    await primeiro;
    assert.equal(tela.formulario.aberto, false);
    assert.equal(botao.disabled, true);
    assert.equal(tela.chamadas.fecharPainel, 1);
    assert.match(tela.avisos[0], /Pagamento registrado/);
  }

  const cancelada = prepararTela("TudoJunto");
  const botao = { disabled: false };
  const pendente = cancelada.clicar(botao);
  cancelada.confirmar.resolver(false);
  await pendente;
  assert.equal(botao.disabled, false);
  assert.equal(cancelada.chamadas.registros, 0);

  const falhou = prepararTela("Separado");
  const tentativa = falhou.clicar(botao);
  falhou.confirmar.resolver(true);
  falhou.gravar.resolver(Error("Sem conexão"));
  await tentativa;
  assert.equal(botao.disabled, false);
  assert.match(falhou.avisos[0], /Sem conexão/);

  const comanda = { status: "Aberta", valorTotal: 50, itens: [], pagamentos: [] };
  const ctx = vm.createContext({
    document: { addEventListener() {} },
    window: { addEventListener() {} },
    db: mockDb({ "comandas/c1": comanda }),
  });
  vm.runInContext(fs.readFileSync("js/operacao.js", "utf8"), ctx);
  const ref = ctx.db.collection("comandas").doc("c1");
  const lote = ctx.lotePagamentoCupomOperacao(null, null, ref, comanda);
  lote.update(ref, { status: "Fechada", pagamentos: [{ forma: "Pix", valor: 50 }] });
  const parte = { id: "parte", forma: "Pix", valor: 25, valorQuitado: 25 };
  await ref.update({ pagamentos: [parte] });
  await assert.rejects(lote.commit(), /Outro pagamento foi registrado/);
  assert.deepEqual((await ref.get()).data().pagamentos, [parte]);
  assert.equal((await ref.get()).data().status, "Aberta");
  console.log(
    "PASS: progresso imediato, clique repetido, falhas, cancelamento e saldo concorrente.",
  );
})().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});
