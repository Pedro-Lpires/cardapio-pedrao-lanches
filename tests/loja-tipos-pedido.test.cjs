const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { fixture } = require("./pedido-publico.test.cjs");
const { tipoPedidoDisponivelLojaUI, estadoCanalLojaUI } = require("../js/loja-regras.js");

const entrada = (tipo) => ({
  tipo,
  nome: "Cliente Teste",
  telefone: "65999999999",
  itens: [{ produtoId: "bagunca", quantidade: 1, tipo: "artesanal" }],
  pagamento: "Pix",
});
const config = { aberta: true, tiposPedido: { entrega: false, retirada: true, local: true } };
for (const tipo of ["Entrega", "Retirada", "Local"])
  assert.equal(tipoPedidoDisponivelLojaUI({}, tipo), true, "configuração antiga mantém os tipos");
assert.equal(tipoPedidoDisponivelLojaUI(config, "Entrega"), false);
assert.equal(tipoPedidoDisponivelLojaUI(config, "Retirada"), true);
assert.equal(estadoCanalLojaUI(config, "mesa").aberta, true, "tipos do site não fecham o QR");

// O mesmo snapshot que chega aos clientes atualiza os cartões sem apagar o carrinho.
const inputs = ["Entrega", "Retirada", "Local"].map((value) => {
  const label = {
    classes: {},
    classList: {
      toggle(classe, valor) {
        label.classes[classe] = valor;
      },
    },
    querySelector: () => label.aviso,
    append: (aviso) => {
      label.aviso = aviso;
    },
  };
  return { value, checked: value === "Entrega", closest: () => label };
});
let snapshot;
const ctx = vm.createContext({
  lojaAberta: true,
  setTimeout: () => 1,
  clearTimeout() {},
  mostrarAvisoUI() {},
  document: {
    body: { classList: { toggle() {} } },
    getElementById: () => null,
    querySelectorAll: () => inputs,
    createElement: () => ({}),
    addEventListener() {},
  },
  window: { addEventListener() {} },
  db: {
    collection: () => ({
      doc: () => ({
        onSnapshot: (_, fn) => {
          snapshot = fn;
          return () => {};
        },
      }),
    }),
  },
});
vm.runInContext(fs.readFileSync("js/loja-regras.js", "utf8"), ctx);
vm.runInContext(fs.readFileSync("js/loja-publica-ui.js", "utf8"), ctx);
ctx.acompanharLojaPublicaUI();
snapshot({ exists: true, data: () => config });
assert.equal(inputs[0].disabled, true);
assert.equal(inputs[0].checked, false, "não troca a escolha do cliente silenciosamente");
assert.equal(inputs[0].closest().aviso.hidden, false);
assert.equal(inputs[1].disabled, false);
assert.equal(ctx.permitirTipoPedidoLojaUI("Entrega"), false);
snapshot({ exists: true, data: () => ({ aberta: true }) });
assert.equal(inputs[0].disabled, false, "reabre sem recarregar");
assert.equal(inputs[0].closest().aviso.hidden, true);

(async () => {
  const f = fixture();
  f.registros.set("config/loja", config);
  for (const metodo of ["conferir", "salvar"])
    await assert.rejects(
      f.servico[metodo]({ pedido: entrada("Entrega"), chave: "t".repeat(43) }),
      (erro) => erro.status === 409 && /tipo de pedido/.test(erro.message),
    );
  await assert.rejects(
    f.servico.frete({ pedido: {} }),
    (erro) => erro.status === 409 && /entregas/.test(erro.message),
  );
  assert.equal((await f.servico.conferir({ pedido: entrada("Retirada") })).pedido.tipo, "Retirada");
  assert.equal((await f.servico.conferir({ pedido: entrada("Local") })).pedido.tipo, "Local");
  const q = await f.servico.conferir({ pedido: entrada("Retirada") });
  f.registros.set("config/loja", { aberta: true, tiposPedido: { retirada: false } });
  await assert.rejects(
    f.servico.salvar({ pedido: q.pedido, chave: "t".repeat(43) }),
    (erro) => erro.status === 409 && /tipo de pedido/.test(erro.message),
  );
  assert.equal(
    [...f.registros.keys()].some((k) => k.startsWith("pedidos/")),
    false,
  );
  console.log(
    "Tipos de pedido: padrões, cartões ao vivo, QR independente e bloqueio no servidor antes do frete e da gravação conferidos.",
  );
})().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});
