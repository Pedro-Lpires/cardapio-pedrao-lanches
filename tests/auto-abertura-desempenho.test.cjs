const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm");
const { criarMesaProtegidaUI } = require("../js/mesa-protegida-ui.js");
const { criarAcessoClienteUI } = require("../js/acesso-cliente-ui.js");
const { criarServicoMesaPublica } = require("../api/_lib/mesa-publica.cjs");
const { criarLimitadorPedido } = require("../api/_lib/pedido-publico-runtime.cjs");
const { criarBancoMedido } = require("./banco-medido.cjs");
function carregar(ctx, arquivo, nome) {
  const s = fs.readFileSync(arquivo, "utf8"),
    inicio = s.search(new RegExp(`(?:async )?function ${nome}\\(`));
  assert.ok(inicio >= 0);
  const proxima = /\n(?:async )?function /g;
  proxima.lastIndex = inicio + 1;
  vm.runInContext(s.slice(inicio, proxima.exec(s)?.index ?? s.length), ctx);
}
const tick = () => new Promise(setImmediate);
(async () => {
  let consultas = 0,
    observacoesAuth = 0;
  const mesa = criarMesaProtegidaUI({
    ativo: async () => true,
    storage: { getItem: () => "a".repeat(64) },
    authCliente: {
      currentUser: null,
      onAuthStateChanged() {
        observacoesAuth++;
        return () => {};
      },
    },
    autenticarVisita: async () => {},
    fetchHttp: async (_, opts) => {
      consultas++;
      assert.equal(opts.headers.Authorization, undefined);
      return { ok: true, json: async () => ({ sessao: null }) };
    },
  });
  const antecipada = mesa.anteciparAbertura(2);
  await tick();
  const abrirEstado = mesa.abrir(2);
  await Promise.all([antecipada, abrirEstado]);
  assert.equal(consultas, 1, "Abertura usa uma chamada sem esperar restauração da conta");
  assert.equal(observacoesAuth, 0);
  const input = { value: "" },
    titulo = {},
    botao = { disabled: false },
    eventoEnvio = { preventDefault() {} };
  let confirmacoes = 0,
    copias = 0,
    formularioAtual;
  const formulario = {
    querySelector: (tag) => ({ h3: titulo, input, button: botao })[tag],
    requestSubmit() {
      this.onsubmit(eventoEnvio);
    },
  };
  const elementosAbertura = {
    "area-autoatendimento": {
      querySelector: () => formularioAtual,
      replaceChildren: (f) => (formularioAtual = f),
    },
    "modelo-identificacao-auto": {
      content: {
        firstElementChild: {
          cloneNode() {
            copias++;
            return formulario;
          },
        },
      },
    },
  };
  const ctxFormulario = vm.createContext({
    document: { getElementById: (id) => elementosAbertura[id] },
    setTimeout() {},
  });
  carregar(ctxFormulario, "js/mesa-protegida-ui.js", "exibirFormularioMesaUI");
  assert.equal(ctxFormulario.exibirFormularioMesaUI(2), input);
  assert.equal(titulo.textContent, "Mesa 2");
  input.value = "Nome digitado cedo";
  formulario.requestSubmit();
  assert.equal(botao.disabled, true, "Toque antecipado mostra progresso e é guardado");
  ctxFormulario.exibirFormularioMesaUI(2, () => {
    assert.equal(input.value, "Nome digitado cedo");
    confirmacoes++;
  });
  assert.equal(copias, 1, "O formulário antecipado não é substituído e preserva o foco");
  assert.equal(confirmacoes, 1);
  const cliente = criarAcessoClienteUI({
    auth: {
      currentUser: null,
      onAuthStateChanged(cb) {
        queueMicrotask(() => cb(null));
        return () => {};
      },
    },
    fetchHttp: async () =>
      assert.fail("Visitante sem login não consulta disponibilidade/perfil da conta"),
  });
  assert.equal(await cliente.restaurar({ pularAnonimo: true }), null);
  let resolverAbertura,
    resolverConta,
    identificou = false,
    conferiuConta = false;
  const ctx = vm.createContext({
    mesaProtegidaUI: {
      abrir: () =>
        new Promise((r) => {
          resolverAbertura = r;
        }),
    },
    recuperarContaSalvaAutoUI: (protegida) => {
      assert.equal(protegida, true);
      assert.equal(identificou, true, "Mostra o campo sem esperar pela conta");
      conferiuConta = true;
      return new Promise((resolve) => (resolverConta = resolve));
    },
    mostrarIdentificacaoAutoatendimento: () => {
      identificou = true;
      return entrada;
    },
    document: { activeElement: null },
    criarSessaoMesaProtegidaUI: (nome) => nomesRestaurados.push(nome),
  });
  const entrada = { value: "", isConnected: true };
  const nomesRestaurados = [];
  carregar(ctx, "js/mesa-protegida-ui.js", "iniciarMesaProtegidaUI");
  const inicio = ctx.iniciarMesaProtegidaUI(2);
  assert.equal(typeof resolverAbertura, "function");
  assert.equal(identificou, false, "Não decide antes de conferir a visita anterior");
  resolverAbertura({ mesa: { id: "m2", numero: 2, ocupada: false }, sessao: null });
  await tick();
  assert.ok(identificou && conferiuConta);
  resolverConta({ nome: "Cliente da conta" });
  await inicio;
  assert.deepEqual(nomesRestaurados, ["Cliente da conta"]);

  const segundoInicio = ctx.iniciarMesaProtegidaUI(2);
  resolverAbertura({ mesa: { id: "m2", numero: 2, ocupada: false }, sessao: null });
  await tick();
  entrada.value = "Nome digitado";
  resolverConta({ nome: "Cliente da conta" });
  await segundoInicio;
  assert.deepEqual(nomesRestaurados, ["Cliente da conta"], "A conta não interrompe a digitação");
  const elementos = new Map();
  let resolverAdicionais;
  const consultasCatalogo = [],
    renderizados = [];
  const ctxCatalogo = vm.createContext({
    console,
    clearTimeout,
    setTimeout,
    sessaoAutoatendimentoAtual: { nome: "Teste", mesaNumero: 2, pedidoEnviado: false },
    agendarExpiracaoRascunhoAutoUI() {},
    atualizarIconeLoginAuto() {},
    htmlCarregandoUI: () => "Carregando",
    document: {
      getElementById: (id) => {
        if (!elementos.has(id)) elementos.set(id, { innerHTML: "" });
        return elementos.get(id);
      },
    },
    renderizarCategoriaAutoatendimento: (id) => renderizados.push(id),
    db: {
      collection: (n) => ({
        where: () => ({
          get: () => {
            consultasCatalogo.push(n);
            return n === "adicionais"
              ? new Promise((r) => {
                  resolverAdicionais = r;
                })
              : Promise.resolve({
                  docs: [
                    {
                      id: "lanche",
                      data: () => ({ nome: "Lanche", categoria: "lanches", ativo: true }),
                    },
                  ],
                });
          },
        }),
      }),
    },
  });
  for (const nome of [
    "mostrarSessaoAutoatendimento",
    "anteciparCardapioAutoUI",
    "carregarAdicionaisAutoatendimento",
    "carregarCardapioAutoatendimento",
    "ajustarCatalogoProgramadoMesaUI",
    "turnoCatalogoMesaUI",
    "atualizarCatalogoProgramadoMesaUI",
  ])
    carregar(ctxCatalogo, "js/autoatendimento.js", nome);
  ctxCatalogo.lerComPrazoUI = (promessa) => promessa;
  ctxCatalogo.anteciparCardapioAutoUI();
  const catalogo = ctxCatalogo.mostrarSessaoAutoatendimento();
  await tick();
  assert.deepEqual(consultasCatalogo, ["produtos", "adicionais"]);
  assert.equal(
    renderizados.length,
    0,
    "Cards aguardam os acréscimos mesmo com produtos já recebidos",
  );
  resolverAdicionais({
    forEach: (fn) => fn({ id: "bacon", data: () => ({ nome: "Bacon", ativo: true }) }),
  });
  await catalogo;
  assert.equal(renderizados.length, 4);
  const db = criarBancoMedido({
    "mesas/m2": { numero: 2, ocupada: false },
    "config/loja": { aberta: true },
  });
  const servico = criarServicoMesaPublica({
    db,
    auth: {},
    pedidos: {},
    consumirTentativa: criarLimitadorPedido(db),
  });
  assert.equal((await servico.abrir({ mesa: 2 })).mesa.id, "m2");
  assert.equal(
    db.medidas.leiturasMinimas,
    4,
    "Mesa existente usa o documento da consulta sem reler o mesmo ID",
  );
  const visita = { mesa: 2, segredo: "a".repeat(64), nome: "Cliente Teste" };
  const criada = await servico.iniciar(visita);
  db.zerar();
  assert.equal((await servico.iniciar(visita)).sessao.id, criada.sessao.id);
  assert.equal(
    db.medidas.leiturasMinimas,
    6,
    "Repetir o início não relê a mesa nem a configuração de uma visita já criada",
  );
  db.dados.set("mesas/duplicada", { numero: 2, ocupada: true });
  await assert.rejects(
    () => servico.abrir({ mesa: 2 }),
    (e) => e.status === 409,
  );
  const acoesAntigas = [];
  const antiga = criarMesaProtegidaUI({
    ativo: async () => true,
    storage: { getItem: () => "a".repeat(64) },
    authCliente: {},
    autenticarVisita: async () => {},
    fetchHttp: async (_, o) => {
      const d = JSON.parse(o.body);
      acoesAntigas.push(d.acao);
      return d.acao === "abrir"
        ? { ok: false, status: 400, json: async () => ({ erro: "Ação inválida." }) }
        : {
            ok: true,
            json: async () => (d.acao === "estado" ? { mesa: { numero: 2 } } : { sessao: null }),
          };
    },
  });
  await antiga.abrir(2);
  await antiga.abrir(2);
  assert.deepEqual(
    acoesAntigas,
    ["abrir", "estado", "retomar", "estado", "retomar"],
    "API antiga continua funcionando durante a publicação",
  );
  console.log(
    "PASS: abertura agrupada, consulta pública sem esperar Auth, anônimo sem perfil remoto, catálogo e acréscimos simultâneos sem cards incompletos, mesa sem leitura repetida, duplicidade bloqueada e API antiga compatível.",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
