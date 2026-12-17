const assert = require("node:assert/strict");
const { criarMesaProtegidaUI } = require("../js/mesa-protegida-ui.js");
(async () => {
  const memoria = new Map(),
    chamadas = [],
    tokens = [];
  let ativo = true,
    usuario = null,
    credenciaisEsperadas = "omit",
    conferenciasDisponibilidade = 0,
    atrasoAutenticacao,
    respostaAbertura;
  const factory = () =>
    criarMesaProtegidaUI({
      ativo: async () => {
        conferenciasDisponibilidade++;
        return ativo;
      },
      storage: {
        getItem: (k) => memoria.get(k),
        setItem: (k, v) => memoria.set(k, v),
        removeItem: (k) => memoria.delete(k),
      },
      aleatorio: () => Uint8Array.from({ length: 32 }, () => 7),
      authCliente: {
        get currentUser() {
          return usuario;
        },
        onAuthStateChanged(cb) {
          queueMicrotask(() => cb(usuario));
          return () => {};
        },
      },
      autenticarVisita: async (...args) => {
        tokens.push(args);
        await atrasoAutenticacao;
      },
      fetchHttp: async (url, opcoes) => {
        assert.equal(url, "/api/mesa-publica");
        const d = JSON.parse(opcoes.body);
        chamadas.push(d);
        assert.equal(opcoes.credentials, credenciaisEsperadas);
        const precisaConta = ["iniciar", "enviar", "revisar", "vincular"].includes(d.acao);
        assert.equal(
          opcoes.headers.Authorization,
          usuario && precisaConta ? "Bearer token-cliente" : undefined,
        );
        if (d.acao === "abrir" && respostaAbertura)
          return {
            ok: false,
            status: respostaAbertura.status,
            json: async () => ({ erro: respostaAbertura.erro }),
          };
        return {
          ok: true,
          json: async () =>
            d.acao === "enviar"
              ? { sessao: { id: "sessao-propria" }, token: "token-visita", visitaUid: "uid-visita" }
              : { sessao: { id: "sessao-propria" } },
        };
      },
    });
  let ui = factory();
  assert.equal((await ui.retomar(1)).sessao, null);
  await ui.iniciar(1, "Pessoa");
  assert(/^[a-f0-9]{64}$/.test(chamadas[0].segredo));
  ui = factory();
  await ui.retomar(1);
  assert.equal(
    chamadas[1].segredo,
    chamadas[0].segredo,
    "A recarga conserva a credencial daquela mesa",
  );
  assert.equal((await ui.retomar(2)).sessao, null, "Outra mesa tem sua própria visita");
  usuario = { uid: "cliente", getIdToken: async () => "token-cliente" };
  let liberarAutenticacao;
  atrasoAutenticacao = new Promise((resolve) => (liberarAutenticacao = resolve));
  const resposta = await Promise.race([
    ui.enviar(1, [{ produtoId: "lanche", quantidade: 1 }], 25),
    new Promise((resolve) => setImmediate(resolve)),
  ]);
  assert.equal(resposta?.sessao.id, "sessao-propria", "Confirmação não aguarda o login da visita");
  assert.match(chamadas.at(-1).chaveEnvio, /^[a-f0-9]{64}$/);
  assert.deepEqual(tokens[0], ["token-visita", "uid-visita"]);
  const acompanhar = ui.autenticacaoParaAcompanhar();
  assert.equal(await Promise.race([acompanhar, Promise.resolve("aguardando")]), "aguardando");
  liberarAutenticacao();
  assert.equal(await acompanhar, true);
  await ui.solicitar(1, "atendente", true);
  assert.equal(
    chamadas.at(-1).segredo,
    undefined,
    "Mesa ocupada não reutiliza uma credencial de outra visita",
  );
  ui.apagar(1);
  assert.equal((await ui.retomar(1)).sessao, null);
  assert.equal(usuario.uid, "cliente", "Encerrar a visita não remove a conta lembrada");
  globalThis.firebaseConfigPreview = { projectId: "pedrao-lanches-preview" };
  credenciaisEsperadas = "same-origin";
  const conferenciasAnteriores = conferenciasDisponibilidade;
  try {
    await ui.abrir(2);
    assert.equal(await ui.ativo(), true);
    assert.equal(conferenciasDisponibilidade, conferenciasAnteriores, "QR sem consulta preliminar");
  } finally {
    delete globalThis.firebaseConfigPreview;
    credenciaisEsperadas = "omit";
  }
  ativo = false;
  const uiDesativada = factory();
  respostaAbertura = { status: 503, erro: "O envio protegido ainda está em configuração." };
  assert.equal(await uiDesativada.abrir(1), null, "API explicitamente desativada permite o legado");
  await assert.rejects(uiDesativada.estado(1), /em configuração/);
  respostaAbertura = { status: 503, erro: "Falha temporária." };
  await assert.rejects(factory().abrir(1), /Falha temporária/);
  console.log(
    "PASS: credencial da visita persiste por mesa, token da visita fica separado do cliente e erro não cai no acesso legado.",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
