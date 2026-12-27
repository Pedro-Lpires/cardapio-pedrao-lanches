const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const eventos = {};
const inscricoes = [];
const cargas = new Map();
let mostrarAviso = "";
let prazo;
const campo = { setAttribute() {} };
const ctx = vm.createContext({
  lojaAberta: false,
  setTimeout: (fn, ms) => {
    assert.equal(ms, 8000);
    prazo = fn;
    return 1;
  },
  clearTimeout() {
    prazo = null;
  },
  mostrarAvisoUI: (texto) => (mostrarAviso = texto),
  atualizarCatalogoSiteUI(versao) {
    return cargas.get(versao);
  },
  document: {
    body: { classList: { toggle() {} } },
    getElementById: () => campo,
    querySelector: () => null,
    addEventListener() {},
  },
  window: { addEventListener: (nome, fn) => (eventos[nome] = fn) },
  db: {
    collection: () => ({
      doc: () => ({
        onSnapshot(opcoes, receber) {
          assert.equal(opcoes.includeMetadataChanges, true);
          const atual = { receber, ativa: true };
          inscricoes.push(atual);
          return () => (atual.ativa = false);
        },
      }),
    }),
  },
});
for (const arquivo of ["js/loja-regras.js", "js/loja-publica-ui.js"])
  vm.runInContext(fs.readFileSync(arquivo, "utf8"), ctx);
function carregar(versao) {
  let concluir;
  cargas.set(versao, new Promise((resolve) => (concluir = resolve)));
  return concluir;
}
function snapshot(inscricao, versao, fromCache = false) {
  inscricao.receber({
    exists: true,
    metadata: { fromCache },
    data: () => ({ aberta: true, versaoCatalogo: versao }),
  });
}
(async () => {
  ctx.acompanharLojaPublicaUI();
  const primeira = inscricoes[0];
  snapshot(primeira, "antiga", true);
  assert.equal(ctx.permitirPedidoLojaUI(), false, "cache frio nunca confirma loja");
  prazo();
  assert.match(campo.textContent, /Aguarde a conexão/);
  assert.equal(primeira.ativa, true, "atraso continua esperando uma resposta");
  const antiga = carregar("antiga");
  const nova = carregar("nova");
  snapshot(primeira, "antiga");
  snapshot(primeira, "nova");
  antiga(true);
  await Promise.resolve();
  assert.equal(ctx.permitirPedidoLojaUI(), false, "a versão antiga não desbloqueia o checkout");
  nova(true);
  await Promise.resolve();
  assert.equal(ctx.permitirPedidoLojaUI(), true);

  eventos.offline();
  assert.equal(primeira.ativa, false);
  assert.equal(ctx.permitirPedidoLojaUI(), false);
  assert.match(mostrarAviso, /quando a conexão voltar/);
  eventos.online();
  const segunda = inscricoes[1];
  snapshot(primeira, "nova");
  snapshot(segunda, "nova", true);
  assert.equal(ctx.permitirPedidoLojaUI(), false, "retorno à rede exige resposta nova do servidor");
  snapshot(segunda, "nova");
  assert.equal(ctx.permitirPedidoLojaUI(), true, "catálogo quente reusado depois da confirmação");
  snapshot(segunda, "nova", true);
  assert.equal(ctx.permitirPedidoLojaUI(), false, "mudança de metadados fecha a compra");

  eventos.pagehide();
  eventos.pageshow({ persisted: true });
  assert.equal(inscricoes.filter((i) => i.ativa).length, 1);
  const terceira = inscricoes[2];
  assert.equal(ctx.permitirPedidoLojaUI(), false, "Voltar na página espera conexão");
  const falha = carregar("falha");
  snapshot(terceira, "falha");
  falha(false);
  await Promise.resolve();
  assert.equal(ctx.permitirPedidoLojaUI(), false, "catálogo indisponível não confirma preço");
  console.log(
    "PASS: abertura fria/quente, prazo, troca de versão, offline, retorno e Voltar sem aceitar catálogo antigo.",
  );
})().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});
