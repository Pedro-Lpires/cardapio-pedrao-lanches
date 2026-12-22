const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { modoPagamentoLojaUI } = require("../js/loja-regras.js");
function montar(resposta, falhaLoja = false) {
  const form = {},
    botao = {},
    status = {};
  const box = {
    isConnected: true,
    classList: { add() {} },
    querySelector: (s) => (s === "form" ? form : s === "[data-status]" ? status : botao),
  };
  let salvou = false;
  const ctx = vm.createContext({
    document: { addEventListener() {} },
    janelaProducaoOperacao: () => box,
    modoPagamentoLojaUI,
    escaparOperacao: (v) => String(v),
    fetch: async () => {
      if (resposta instanceof Error) throw resposta;
      return resposta;
    },
    db: {
      collection: () => ({
        doc: () => ({
          get: async () => {
            if (falhaLoja) throw Error("Sem permissão");
            return { data: () => ({ pagamentos: { site: "normal", mesa: "online_dinheiro" } }) };
          },
        }),
      }),
    },
  });
  vm.runInContext(fs.readFileSync("js/pagamentos-online-ui.js", "utf8"), ctx);
  ctx.chamarPagamentoOnlineUI = async () => {
    salvou = true;
  };
  return { ctx, box, form, salvou: () => salvou };
}
function conferirModos(box) {
  for (const v of ["normal", "opcional", "online_dinheiro", "somente_online"])
    assert.equal(
      (box.innerHTML.match(new RegExp('value="' + v + '"', "g")) || []).length,
      2,
      "mostra o modo para site e QR",
    );
  assert.match(box.innerHTML, /data-ajuda-modos/);
}
(async () => {
  for (const resposta of [
    {
      ok: false,
      status: 404,
      json: async () => {
        throw Error("HTML do Live Server");
      },
    },
    {
      ok: true,
      json: async () => {
        throw Error("Unexpected token <");
      },
    },
    new Error("Failed to fetch"),
    {
      ok: true,
      json: async () => ({ disponivel: false, pagamentosOnline: false, ambiente: "sandbox" }),
    },
  ]) {
    const f = montar(resposta);
    await f.ctx.abrirConfiguracaoPagamentosUI();
    conferirModos(f.box);
    assert.match(f.box.innerHTML, /type="submit" disabled/);
    assert.match(f.box.innerHTML, /value="somente_online"[^>]*disabled/);
    await f.form.onsubmit({ preventDefault() {} });
    assert.equal(f.salvou(), false, "não ativa pagamentos sem o serviço");
  }
  const configurada = montar({
    ok: true,
    json: async () => ({ disponivel: true, pagamentosOnline: true, ambiente: "sandbox" }),
  });
  await configurada.ctx.abrirConfiguracaoPagamentosUI();
  conferirModos(configurada.box);
  assert.doesNotMatch(configurada.box.innerHTML, /type="submit" disabled/);
  assert.match(configurada.box.innerHTML, /PagBank em testes/);
  const semLoja = montar(
    { ok: true, json: async () => ({ disponivel: true, pagamentosOnline: true }) },
    true,
  );
  await semLoja.ctx.abrirConfiguracaoPagamentosUI();
  conferirModos(semLoja.box);
  assert.match(semLoja.box.innerHTML, /Não foi possível carregar os modos salvos/);
  assert.match(semLoja.box.innerHTML, /type="submit" disabled/);
  const pendente = montar({});
  const atributos = new Map();
  const nos = new Map([
    ["form", {}],
    [
      'button[type="submit"]',
      {
        setAttribute: (nome, valor) => atributos.set(nome, valor),
        removeAttribute: (nome) => atributos.delete(nome),
      },
    ],
    ["[data-forma]", { value: "Dinheiro" }],
    ["[data-valor]", { value: "25" }],
    ["[data-dinheiro]", {}],
    ["[data-outra]", {}],
    ["[data-status]", {}],
  ]);
  pendente.box.querySelector = (s) => nos.get(s);
  pendente.ctx.moedaOperacao = String;
  pendente.ctx.chavePagamentoOnlineUI = () => "chave-teste";
  let finalizar;
  let envios = 0;
  pendente.ctx.chamarPagamentoOnlineUI = () => {
    envios++;
    return new Promise((resolve) => (finalizar = resolve));
  };
  pendente.ctx.abrirRecebimentoAntecipadoUI({
    pedidoId: "pedido",
    saldo: 25,
    total: 25,
    itens: [],
  });
  const formBalcao = nos.get("form");
  const botaoBalcao = nos.get('button[type="submit"]');
  const confirmar = formBalcao.onsubmit({ preventDefault() {} });
  assert.equal(botaoBalcao.disabled, true);
  assert.equal(atributos.get("aria-busy"), "true");
  assert.match(nos.get("[data-status]").textContent, /Registrando recebimento/);
  await formBalcao.onsubmit({ preventDefault() {} });
  assert.equal(envios, 1);
  finalizar({ pedido: { quitado: true } });
  await confirmar;
  assert.match(pendente.box.innerHTML, /Recebimento confirmado/);
  console.log(
    "PASS: modos visíveis com Live Server, resposta HTML, falha de rede e PagBank ausente; escolhas salvas preservadas e ativação bloqueada quando indisponível.",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
