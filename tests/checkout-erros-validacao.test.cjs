const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const fonte = fs.readFileSync("js/script.js", "utf8");
const inicio = fonte.indexOf("async function confirmarEEnviar()");
const fim = fonte.indexOf("\n}", inicio) + 2;
const avisos = [];
const contexto = vm.createContext({
  document: { querySelector: () => ({}) },
  dadosPedidoTemporario: { tipo: "Retirada" },
  mostrarAvisoUI: (texto) => avisos.push(texto),
});
vm.runInContext(fonte.slice(inicio, fim), contexto);
(async () => {
  for (const status of [400, 409, 503]) {
    contexto.conferirBeneficiosAntesEnvioUI = async () => {
      throw Object.assign(Error("Informe seu celular completo com DDD."), { status });
    };
    await contexto.confirmarEEnviar();
    assert.equal(
      avisos.at(-1),
      status === 503
        ? "Não foi possível conferir seus benefícios. Tente novamente antes de enviar."
        : "Informe seu celular completo com DDD.",
    );
  }
  console.log(
    "PASS: retirada mostra validação do servidor; falha interna mantém aviso sem detalhes privados.",
  );
})().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});
