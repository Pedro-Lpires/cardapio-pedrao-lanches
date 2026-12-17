const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const fonte = fs.readFileSync("js/autoatendimento.js", "utf8");
const eventos = [];
let responder;
const ctx = vm.createContext({
  mesaProtegidaUI: { ativo: async () => true },
  iniciarCarregamentoUI: (mensagem) => {
    eventos.push(mensagem);
    return () => eventos.push("aguardo encerrado");
  },
  solicitarMesaProtegidaUI: (tipo, semVisita) => {
    eventos.push([tipo, semVisita]);
    return new Promise((resolve) => (responder = resolve));
  },
  mostrarAvisoUI: (mensagem) => eventos.push(mensagem),
});
vm.runInContext(
  fonte.slice(
    fonte.indexOf("let solicitacaoMesaEmAndamentoAutoUI"),
    fonte.indexOf("let chamadoAtendenteAutoEmAndamento"),
  ) +
    fonte.slice(
      fonte.indexOf("async function chamarAtendenteMesaBloqueada("),
      fonte.indexOf(
        'document.addEventListener("DOMContentLoaded",',
        fonte.indexOf("function chamarAtendenteMesaBloqueada("),
      ),
    ),
  ctx,
);

(async () => {
  const atendente = ctx.criarChamadoAutoatendimento("atendente");
  assert.deepEqual(eventos, ["Chamando o atendente…"], "Resposta imediata, antes da rede");
  assert.equal(await ctx.criarChamadoAutoatendimento("conta"), false);
  await ctx.chamarAtendenteMesaBloqueada();
  assert.deepEqual(eventos, ["Chamando o atendente…", ["atendente", undefined]]);
  responder(false);
  assert.equal(await atendente, false);
  assert.equal(eventos.at(-1), "aguardo encerrado");

  const conta = ctx.criarChamadoAutoatendimento("conta");
  assert.equal(eventos.at(-1), "Solicitando a conta…");
  await new Promise(setImmediate);
  assert.deepEqual(eventos.at(-1), ["conta", undefined]);
  responder(true);
  assert.equal(await conta, true, "Outra solicitação funciona após o retorno anterior");

  const bloqueada = ctx.chamarAtendenteMesaBloqueada();
  await new Promise(setImmediate);
  assert.deepEqual(eventos.at(-1), ["atendente", true]);
  assert(!eventos.includes("Atendente chamado! Aguarde um momento."));
  responder(true);
  await bloqueada;
  assert.equal(eventos.at(-2), "aguardo encerrado");
  assert.equal(eventos.at(-1), "Atendente chamado! Aguarde um momento.");
  console.log(
    "PASS: chamados dão feedback imediato, bloqueiam conta concorrente e confirmam após a resposta.",
  );
})().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});
