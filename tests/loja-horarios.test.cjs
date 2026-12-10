const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { estadoCanalLojaUI, horariosPadraoLojaUI } = require("../js/loja-regras.js");
const { diaPedido } = require("../api/_lib/pedido-publico.cjs");
const { limitesPeriodoFinanceiro } = require("../js/financeiro-calculos.js");
const tempo = (s) => Date.parse(s + "-04:00");
assert.equal(
  estadoCanalLojaUI({ aberta: false }, "site", tempo("2026-11-24T18:00:00")).aberta,
  false,
);
assert.equal(
  estadoCanalLojaUI({ aberta: true }, "site", tempo("2026-11-25T04:00:00")).aberta,
  true,
);
const config = { aberta: false, canais: { site: false, mesa: true } };
assert.equal(estadoCanalLojaUI(config, "site").aberta, false);
assert.equal(estadoCanalLojaUI(config, "mesa").aberta, true);
const agenda = {
  canais: { site: null, mesa: null },
  horarios: horariosPadraoLojaUI(),
  excecoes: {
    "2026-11-27": { ativo: true, abre: "18:00", fecha: "03:00" },
    "2026-11-28": { ativo: false },
  },
};
assert.equal(estadoCanalLojaUI(agenda, "site", tempo("2026-11-24T17:59:59")).aberta, false);
assert.equal(estadoCanalLojaUI(agenda, "site", tempo("2026-11-24T18:00:00")).aberta, true);
assert.equal(estadoCanalLojaUI(agenda, "mesa", tempo("2026-11-25T00:59:59")).aberta, true);
assert.equal(estadoCanalLojaUI(agenda, "site", tempo("2026-11-25T01:00:00")).aberta, false);
assert.equal(estadoCanalLojaUI(agenda, "site", tempo("2026-11-28T02:59:59")).aberta, true);
assert.equal(estadoCanalLojaUI(agenda, "site", tempo("2026-11-28T03:00:00")).aberta, false);
assert.equal(estadoCanalLojaUI(agenda, "site", tempo("2026-11-28T18:00:00")).aberta, false);
assert.equal(
  estadoCanalLojaUI(
    { ...agenda, canais: { site: false, mesa: null } },
    "site",
    tempo("2026-11-24T19:00:00"),
  ).aberta,
  false,
);
const ctx = vm.createContext({
  document: { addEventListener() {} },
  window: { addEventListener() {} },
});
vm.runInContext(fs.readFileSync("js/operacao.js", "utf8"), ctx);
for (const hora of ["02:00:00", "04:00:00", "06:00:00", "09:59:59"]) {
  const em = tempo("2026-11-25T" + hora);
  assert.equal(diaPedido(em), "2026-11-24");
  assert.equal(ctx.janelaOperacionalOperacao(em).inicio, tempo("2026-11-24T10:00:00"));
  const financeiro = limitesPeriodoFinanceiro("2026-11-24");
  assert.ok(em >= financeiro.inicio && em < financeiro.fim);
}
assert.equal(diaPedido(tempo("2026-11-25T10:00:00")), "2026-11-25");
assert.equal(
  ctx.janelaOperacionalOperacao(tempo("2026-11-25T10:00:00")).inicio,
  tempo("2026-11-25T10:00:00"),
);
vm.runInContext(fs.readFileSync("js/loja-regras.js", "utf8"), ctx);
vm.runInContext(fs.readFileSync("js/loja-admin-ui.js", "utf8"), ctx);
assert.equal(ctx.acaoControleGeralLojaUI({ aberta: true }), "fechar");
assert.equal(ctx.acaoControleGeralLojaUI({ aberta: false }), "abrir");
assert.equal(ctx.acaoControleGeralLojaUI({ canais: { site: false, mesa: true } }), "fechar");
assert.equal(ctx.acaoControleGeralLojaUI({ canais: { site: false, mesa: false } }), "abrir");
assert.equal(ctx.acaoControleGeralLojaUI(agenda, tempo("2026-11-24T19:00:00")), "fechar");
assert.equal(ctx.acaoControleGeralLojaUI(agenda, tempo("2026-11-24T15:00:00")), "abrir");
console.log(
  "PASS: canais independentes, controle manual, agenda semanal/exceções e virada às 10h alinhada no servidor, cozinha e financeiro.",
);
