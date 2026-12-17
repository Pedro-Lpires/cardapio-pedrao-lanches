const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm");
let resolver,
  rejeitar,
  envios = 0,
  carregando = 0;
const botao = { disabled: false },
  avisos = [];
const ctx = vm.createContext({
  sessaoAutoatendimentoAtual: {},
  carrinhoAutoatendimento: [{ subtotal: 25 }],
  mesaAutoatendimentoAtual: { numero: 2 },
  confirmarOperacao: () => assert.fail("A revisão do carrinho já confirma o envio"),
  iniciarCarregamentoUI: () => {
    carregando++;
    let fim = false;
    return () => {
      if (!fim) {
        carregando--;
        fim = true;
      }
    };
  },
  document: { querySelector: () => botao },
  mesaProtegidaUI: {
    enviar() {
      envios++;
      return new Promise((r, j) => {
        resolver = r;
        rejeitar = j;
      });
    },
  },
  mostrarAvisoUI: (m) => avisos.push(m),
  mostrarAtendimentoEncerradoAutoUI() {},
  atualizarCarrinhoAuto() {},
  fecharResumoPedidoAuto() {},
  mostrarPosPedidoAutoatendimento() {},
});
const fonte = fs.readFileSync("js/mesa-protegida-ui.js", "utf8");
vm.runInContext(
  fonte.slice(
    fonte.indexOf("let enviandoMesaProtegidaUI"),
    fonte.indexOf("async function solicitarMesaProtegidaUI"),
  ),
  ctx,
);
(async () => {
  let p = ctx.enviarMesaProtegidaUI();
  await ctx.enviarMesaProtegidaUI();
  assert(botao.disabled);
  assert.equal(carregando, 1, "Mostra progresso no primeiro clique");
  assert.equal(envios, 1);
  await ctx.enviarMesaProtegidaUI();
  assert.equal(envios, 1);
  rejeitar(Error("Sem conexão"));
  await p;
  assert.equal(carregando, 0);
  assert.equal(botao.disabled, false);
  assert.equal(ctx.carrinhoAutoatendimento.length, 1, "Falha não apaga carrinho");
  p = ctx.enviarMesaProtegidaUI();
  resolver({ sessao: { pedidoEnviado: true } });
  await p;
  assert.equal(carregando, 0);
  assert.equal(ctx.carrinhoAutoatendimento.length, 0);
  assert.equal(envios, 2);
  assert.deepEqual(avisos, ["Sem conexão"]);
  let inicios = 0,
    concluirInicio;
  const atributos = new Map();
  const botaoInicio = {
    disabled: false,
    textContent: "Começar pedido",
    setAttribute: (nome, valor) => atributos.set(nome, valor),
    removeAttribute: (nome) => atributos.delete(nome),
  };
  ctx.document.getElementById = () => botaoInicio;
  ctx.mesaProtegidaUI.iniciar = () => {
    inicios++;
    return new Promise((resolve) => (concluirInicio = resolve));
  };
  ctx.salvarIdentificacaoSessaoAutoUI = () => {};
  ctx.mostrarSessaoAutoatendimento = () => {};
  vm.runInContext(
    fonte.slice(
      fonte.indexOf("let iniciandoSessaoMesaProtegidaUI"),
      fonte.indexOf("let enviandoMesaProtegidaUI"),
    ),
    ctx,
  );
  const inicio = ctx.criarSessaoMesaProtegidaUI("Nome da mesa");
  assert(botaoInicio.disabled);
  assert.equal(botaoInicio.textContent, "Iniciando atendimento…");
  assert.equal(atributos.get("aria-busy"), "true");
  await ctx.criarSessaoMesaProtegidaUI("Nome da mesa");
  assert.equal(inicios, 1);
  concluirInicio({ sessao: { id: "visita" } });
  await inicio;
  assert.equal(botaoInicio.textContent, "Começar pedido");
  assert.equal(botaoInicio.disabled, false);
  assert.equal(atributos.has("aria-busy"), false);
  console.log(
    "PASS: progresso no primeiro clique do envio, cliques duplicados bloqueados, erro permite repetir e sucesso limpa uma vez.",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
