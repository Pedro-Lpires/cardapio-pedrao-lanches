const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
const ctx = vm.createContext({
  crypto: webcrypto,
  document: { addEventListener() {} },
});
vm.runInContext(fs.readFileSync("js/raspadinhas.js", "utf8"), ctx);
const campanha = {
  nome: "Clientes especiais",
  ativa: true,
  modo: "automatico",
  publico: "todos",
  criadoEm: 1,
  minimoCompra: 100,
  premioModo: "aleatorio",
  premios: ["Batata pequena", "Refrigerante de 1 L", "Baguncinha"],
  premiosCatalogo: [
    { nome: "Batata pequena", produtoId: "batata", imagem: "images/batatas/pequena.webp" },
    { nome: "Refrigerante de 1 L", produtoId: "refri", imagem: "images/bebidas/refri.webp" },
    { nome: "Baguncinha", produtoId: "baguncinha", imagem: "images/lanches/baguncinha.webp" },
  ],
  termos: "Parabéns! Você ganhou {premio}. Apresente o código.",
  minimoResgate: 20,
  validadeDias: 7,
};
assert.equal(ctx.sortearPremioRaspadinha({ premio: "Batata média" }).premio, "Batata média");
assert.throws(() => ctx.premiosCampanhaRaspadinha({ ...campanha, premios: [] }), /2 a 20/);
assert.throws(() => ctx.premiosCampanhaRaspadinha({ ...campanha, premios: ["Um"] }), /2 a 20/);
assert.throws(
  () => ctx.premiosCampanhaRaspadinha({ ...campanha, premios: ["Batata", "batata"] }),
  /Não repita/,
);
assert.throws(
  () => ctx.premiosCampanhaRaspadinha({ ...campanha, premios: ["Batata", " "] }),
  /nome/,
);
assert.throws(
  () => ctx.premiosCampanhaRaspadinha({ ...campanha, premios: Array(21).fill("Batata") }),
  /2 a 20/,
);
for (let indice = 0; indice < 3; indice++) {
  ctx.crypto = { getRandomValues: (numeros) => (numeros[0] = indice) };
  assert.equal(ctx.sortearPremioRaspadinha(campanha).premio, campanha.premios[indice]);
  assert.equal(
    ctx.sortearPremioRaspadinha(campanha).imagem,
    campanha.premiosCatalogo[indice].imagem,
  );
}
let amostras = [0xffffffff, 1];
ctx.crypto = { getRandomValues: (numeros) => (numeros[0] = amostras.shift()) };
assert.equal(ctx.sortearPremioRaspadinha(campanha).premio, campanha.premios[1]);
assert.equal(amostras.length, 0, "Descarta valores que causariam viés no sorteio");
ctx.crypto = webcrypto;

const clone = (v) => JSON.parse(JSON.stringify(v));
const dados = new Map([
  ["campanhasRaspadinhas/c", campanha],
  ["clientes/65999999999", { nome: "Pedro" }],
  [
    "pedidos/p",
    {
      tipo: "Retirada",
      clienteId: "65999999999",
      pagamentoConfirmado: true,
      pagamentoConfirmadoEm: Date.now(),
      valorTotal: 100,
    },
  ],
]);
const ref = (path) => ({
  path,
  id: path.split("/").at(-1),
  collection: (c) => ({ doc: (id) => ref(`${path}/${c}/${id}`) }),
});
ctx.db = {
  collection: (c) => ({ doc: (id) => ref(`${c}/${id}`) }),
  doc: ref,
  runTransaction: async (callback) => {
    const gravacoes = [];
    const retorno = await callback({
      get: async (r) => {
        assert.equal(gravacoes.length, 0, "Lê antes de gravar");
        return { exists: dados.has(r.path), data: () => clone(dados.get(r.path)) };
      },
      set: (r, valor) => gravacoes.push([r.path, valor]),
      update: (r, valor) => gravacoes.push([r.path, { ...dados.get(r.path), ...valor }]),
    });
    gravacoes.forEach(([path, valor]) => dados.set(path, clone(valor)));
    return retorno;
  },
};
async function testar() {
  const codigo = await ctx.concederRaspadinha("c", "65999999999", "pedidos/p");
  const ticket = clone(dados.get(`raspadinhas/${codigo}`));
  assert.ok(campanha.premios.includes(ticket.premio));
  assert.equal(ticket.premioModo, "aleatorio");
  assert.equal(ticket.premio, campanha.premios[ticket.premioIndice]);
  assert.equal(ticket.imagemPremio, campanha.premiosCatalogo[ticket.premioIndice].imagem);
  assert.equal(ticket.premioProdutoId, campanha.premiosCatalogo[ticket.premioIndice].produtoId);
  assert.match(ticket.termos, new RegExp(ticket.premio));
  assert.ok(!ticket.termos.includes("{premio}"));
  assert.equal(ticket.minimoResgate, 20);
  assert.equal(ticket.status, "disponivel");
  // Editar a campanha não altera o resultado ou as condições de um ticket já emitido.
  dados.set("campanhasRaspadinhas/c", { ...campanha, premios: ["Coca", "Guaraná"] });
  assert.equal(await ctx.concederRaspadinha("c", "65999999999", "pedidos/p"), null);
  assert.deepEqual(dados.get(`raspadinhas/${codigo}`), ticket);
  await ctx.registrarRevelacaoRaspadinha(codigo, "65999999999");
  await ctx.registrarRevelacaoRaspadinha(codigo, "65999999999");
  assert.equal(dados.get(`raspadinhas/${codigo}`).premio, ticket.premio);
  const manual = await ctx.concederRaspadinha("c", "65999999999");
  assert.ok(["Coca", "Guaraná"].includes(dados.get(`raspadinhas/${manual}`).premio));
  console.log(
    "PASS: sorteio, opções válidas, emissão manual/automática, resultado persistido e uso legado.",
  );
}
testar().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});
