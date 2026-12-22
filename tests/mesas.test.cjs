const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const area = { innerHTML: "", querySelector: () => null };
const registros = new Map([["antiga", { numero: 1, ocupada: true }]]);
let aberta;
let leiturasDiretas = 0;
const listeners = new Map();
const doc = (id) => ({ id, exists: registros.has(id), data: () => registros.get(id) });
const consulta = (numero, nome) => ({
  orderBy() {
    return this;
  },
  where(_, __, valor) {
    return consulta(valor, nome);
  },
  limit() {
    return this;
  },
  get: async () => {
    leiturasDiretas++;
    const docs = [...registros.keys()]
      .filter((id) => numero === undefined || registros.get(id).numero === numero)
      .map(doc);
    return { docs, forEach: (cb) => docs.forEach(cb) };
  },
  doc: (id) => ({ id }),
  onSnapshot(_opcoes, callback, falhar) {
    assert.ok(!listeners.has(nome), "Uma escuta por coleção");
    listeners.set(nome, { callback, falhar });
    return () => listeners.delete(nome);
  },
});
const ctx = vm.createContext({
  document: { getElementById: () => area, querySelector: () => null },
  escaparOperacao: String,
  lerComPrazoUI: (p) => p,
  abrirMesaAtendente: async (id) => {
    aberta = id;
  },
  alert: () => assert.fail("Falha ao abrir mesa"),
  db: {
    collection: (nome) => consulta(undefined, nome),
    runTransaction: async (fn) =>
      fn({ get: async (ref) => doc(ref.id), set: (ref, dados) => registros.set(ref.id, dados) }),
  },
});
const fonte = fs.readFileSync("js/atendente.js", "utf8");
const dadosAtendente = fonte.slice(
  fonte.indexOf("const dadosMesaAtendenteUI"),
  fonte.indexOf("async function loginAtendente"),
);
vm.runInContext(dadosAtendente, ctx);
vm.runInContext(
  fonte.slice(
    fonte.indexOf("async function abrirMesaNovaAtendente("),
    fonte.indexOf("async function adicionarItemComanda("),
  ),
  ctx,
);
(async () => {
  await ctx.areaConsumoLocalRecarregar();
  assert.equal((area.innerHTML.match(/class="mesa-atendente"/g) || []).length, 20);
  assert.match(area.innerHTML, /Mesa 20/);
  assert.match(area.innerHTML, /#ff8080/);
  assert.equal(registros.size, 1);
  assert.match(area.innerHTML, /data-desocupar-mesa hidden/);
  ctx.modoMesaAntecipadoAtivoUI = true;
  await ctx.areaConsumoLocalRecarregar();
  assert.doesNotMatch(area.innerHTML, /data-desocupar-mesa hidden/);
  await ctx.abrirMesaNovaAtendente(20);
  assert.equal(aberta, "mesa-20");
  assert.equal(registros.size, 2);
  await ctx.abrirMesaNovaAtendente(20);
  assert.equal(registros.size, 2);
  await ctx.abrirMesaNovaAtendente(1);
  assert.equal(aberta, "antiga");
  assert.equal(registros.get("antiga").ocupada, true);
  ctx.iniciarDadosMesaAtendenteUI();
  ctx.iniciarDadosMesaAtendenteUI();
  assert.equal(listeners.size, 2);
  const leituraAnterior = leiturasDiretas;
  const snap = (docs, fromCache = false) => ({
    docs,
    metadata: { fromCache },
    docChanges: () => docs,
  });
  listeners.get("mesas").callback(snap([doc("antiga"), doc("mesa-20")]));
  const comanda = { id: "c1", exists: true, data: () => ({ status: "Aberta", mesa: 1 }) };
  listeners.get("comandas").callback(snap([comanda]));
  await ctx.areaConsumoLocalRecarregar();
  assert.equal((await ctx.lerMesaAtendenteUI("antiga")).id, "antiga");
  assert.equal((await ctx.lerMesaPeloNumeroAtendenteUI(1)).id, "antiga");
  assert.equal((await ctx.lerComandasMesaAtendenteUI(1))[0].id, "c1");
  assert.equal((await ctx.lerComandaNavegacaoAtendenteUI("c1")).id, "c1");
  assert.equal(leiturasDiretas, leituraAnterior, "Mesa, lista e comanda reaproveitam as escutas");
  listeners.get("mesas").callback(snap([], true));
  await ctx.areaConsumoLocalRecarregar();
  assert.equal(
    leiturasDiretas,
    leituraAnterior + 1,
    "Retorna à leitura direta ao perder a conexão",
  );
  ctx.encerrarDadosMesaAtendenteUI();
  assert.equal(listeners.size, 0);
  const detalhe = { dataset: {}, style: {}, innerHTML: "" };
  let ocupada = false,
    comandas = [{ id: "c1", data: () => ({ cliente: "Rafa Teste" }) }];
  const tela = vm.createContext({
    document: { getElementById: (id) => (id === "area-mesa-atendente" ? detalhe : { style: {} }) },
    escaparOperacao: String,
    lerComPrazoUI: (p) => p,
    db: {
      collection: () => ({
        doc: () => ({ get: async () => ({ exists: true, data: () => ({ numero: 1, ocupada }) }) }),
        where() {
          return this;
        },
        get: async () => ({ docs: comandas, forEach: (fn) => comandas.forEach(fn) }),
      }),
    },
  });
  vm.runInContext(dadosAtendente, tela);
  const inicio = fonte.indexOf("async function abrirMesaAtendente(");
  vm.runInContext(
    fonte.slice(inicio, fonte.indexOf("async function abrirPedidosParaVincularNaMesa(", inicio)),
    tela,
  );
  await tela.abrirMesaAtendente("m1");
  assert.match(detalhe.innerHTML, /Rafa Teste/);
  assert.doesNotMatch(
    detalhe.innerHTML,
    /Desocupar mesa/,
    "a liberação fica na seleção de mesas, fora do detalhe",
  );
  assert.doesNotMatch(detalhe.innerHTML, /Mesa livre/);
  comandas = [];
  await tela.abrirMesaAtendente("m1");
  assert.doesNotMatch(detalhe.innerHTML, /Mesa livre|Desocupar mesa/);
  ocupada = true;
  await tela.abrirMesaAtendente("m1");
  assert.doesNotMatch(detalhe.innerHTML, /Desocupar mesa/);
  console.log(
    "PASS: grade até mesa 20, criação no primeiro uso sem duplicar ou alterar mesas existentes.",
  );
})().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});
