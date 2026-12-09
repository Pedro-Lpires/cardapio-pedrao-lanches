const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const fonte = fs.readFileSync("js/admin.js", "utf8");
let liberar,
  falha,
  consultas = 0;
const area = {
  textContent: "",
  innerHTML: "",
  append(b) {
    this.botao = b;
  },
};
const ctx = vm.createContext({
  console,
  Date,
  setTimeout: () => 1,
  clearTimeout() {},
  inicializacaoEquipeProtegidaUI: new Promise((r) => (liberar = r)),
  equipeProtegidaAtivaUI: () => true,
  perfilEquipeProtegidaUI: { admin: true },
  janelaOperacionalOperacao: () => ({ inicio: 0, fim: Date.now() + 86400000 }),
  aplicarNumerosDiariosOperacao() {},
  listarPedidosAdmin() {},
  periodoAtualAdmin: "hoje",
  window: { addEventListener() {} },
  document: { addEventListener() {}, getElementById: () => area, createElement: () => ({}) },
  db: {
    collection() {
      return this;
    },
    where() {
      return this;
    },
    onSnapshot(ok, erro) {
      consultas++;
      falha = erro;
      return () => {};
    },
  },
});
vm.runInContext(
  fonte.slice(fonte.indexOf("let pararPedidosAdmin"), fonte.indexOf("let produtoEditandoId")),
  ctx,
);
(async () => {
  const pendente = ctx.consultarPedidosPeriodoAdmin();
  assert.equal(consultas, 0, "Nao consultar pedidos antes de restaurar o acesso");
  liberar();
  await pendente;
  assert.equal(consultas, 1);
  await ctx.consultarPedidosPeriodoAdmin();
  assert.equal(consultas, 1, "Nao duplicar assinatura ao abrir novamente");
  falha({ code: "permission-denied" });
  assert.equal(area.botao.textContent, "Tentar novamente");
  await area.botao.onclick();
  assert.equal(consultas, 2, "Erro terminal nao pode deixar a lista travada para sempre");
  ctx.perfilEquipeProtegidaUI = null;
  await ctx.consultarPedidosPeriodoAdmin("mes");
  assert.equal(consultas, 2, "Sem acesso nao abre nova consulta privada");
  vm.runInContext(fs.readFileSync("js/operacao.js", "utf8"), ctx);
  const inicio = fonte.indexOf("function listarPedidosAdmin(");
  const fim = fonte.indexOf("\nfunction ", inicio + 1);
  vm.runInContext(fonte.slice(inicio, fim), ctx);
  ctx.pedidoContaFidelidade = () => false;
  ctx.janelaOperacionalOperacao = () => ({ inicio: 0, fim: Date.now() + 86400000 });
  vm.runInContext(
    'vendasFirebase = [{ id: "teste", dataMs: 1000, valorTotal: 18, pagamento: "Pix", pagamentoConfirmado: false, itens: [] }]',
    ctx,
  );
  ctx.listarPedidosAdmin();
  assert.match(area.innerHTML, /Total do pedido/);
  assert.match(area.innerHTML, /Recebido:<\/b>[^<]*0,00/);
  assert.doesNotMatch(area.innerHTML, /Total pago/);
  console.log(
    "PASS: ADM aguarda Auth, evita assinatura duplicada, permite repetir consulta e distingue valor do pedido de recebimento confirmado.",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
