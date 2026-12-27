const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { criarBancoMedido } = require("./banco-medido.cjs");
const { criarHandlerCardapioPublico } = require("../api/cardapio-publico.js");

const versao1 = "11111111-1111-4111-8111-111111111111";
const versao2 = "22222222-2222-4222-8222-222222222222";
const versao3 = "33333333-3333-4333-8333-333333333333";
function requisitar(handler, versao) {
  const headers = {};
  return new Promise((resolver, rejeitar) => {
    const res = {
      statusCode: 0,
      setHeader: (nome, valor) => (headers[nome] = valor),
      end: (corpo) => resolver({ status: res.statusCode, corpo: JSON.parse(corpo), headers }),
    };
    handler({ method: "GET", url: "/api/cardapio-publico?v=" + versao }, res).catch(rejeitar);
  });
}

(async () => {
  const db = criarBancoMedido({
    "config/loja": { versaoCatalogo: versao1 },
    "produtos/lanche": { nome: "Lanche teste", ativo: true, preco: 25 },
    "produtos/oculto": { ativo: false, preco: 4 },
    "produtos/balcao": { ativo: true, somenteAtendente: true, preco: 5 },
    "adicionais/queijo": { ativo: true, preco: 4 },
    "adicionais/faltando": { ativo: true, esgotado: true, preco: 7 },
  });
  const handler = criarHandlerCardapioPublico({ obterBanco: () => db, pronto: () => true });
  const primeiraLeva = await Promise.all(
    Array.from({ length: 50 }, () => requisitar(handler, versao1)),
  );
  assert(primeiraLeva.every((r) => r.status === 200));
  assert.equal(
    db.medidas.consultas,
    4,
    "Uma carga por revisão, inclusive com pedidos concorrentes",
  );
  const [{ corpo: cardapio, headers }] = primeiraLeva;
  assert.deepEqual(
    cardapio.produtos.map(({ id }) => id),
    ["lanche"],
  );
  assert.deepEqual(
    cardapio.adicionais.map(({ id }) => id),
    ["queijo"],
  );
  assert.match(headers["Cache-Control"], /immutable/);
  assert.equal(headers["Vercel-CDN-Cache-Control"], "public, s-maxage=86400");
  await requisitar(handler, versao1);
  assert.equal(db.medidas.consultas, 4);

  await db.runTransaction(async (t) => {
    t.update(db.collection("produtos").doc("lanche"), { preco: 28, esgotado: true });
    t.update(db.collection("adicionais").doc("queijo"), { preco: 6 });
    t.update(db.collection("config").doc("loja"), { versaoCatalogo: versao2 });
  });
  const atualizado = await requisitar(handler, versao2);
  assert.equal(atualizado.corpo.produtos[0].preco, 28);
  assert.equal(atualizado.corpo.produtos[0].esgotado, true);
  assert.equal(atualizado.corpo.adicionais[0].preco, 6);
  assert.equal(db.medidas.consultas, 8);
  const desconhecido = await requisitar(handler, versao3);
  assert.equal(desconhecido.status, 409);
  assert.equal(desconhecido.headers["Cache-Control"], "no-store");

  const fontes = new Map([
    [versao1, cardapio],
    [versao2, atualizado.corpo],
  ]);
  const chamadas = [];
  const ctx = vm.createContext({
    setTimeout,
    clearTimeout,
    fetch: async (url) => {
      const versao = new URL(url, "https://loja.exemplo").searchParams.get("v");
      chamadas.push(versao);
      return { ok: fontes.has(versao), json: async () => fontes.get(versao) };
    },
  });
  vm.runInContext(fs.readFileSync("js/cardapio-publico.js", "utf8"), ctx);
  const carregar = ctx.carregarCacheCardapioPublicoUI;
  assert.equal(carregar(versao1), carregar(versao1));
  assert.equal((await carregar(versao1)).produtos.docs[0].data().preco, 25);
  assert.equal((await carregar(versao2)).produtos.docs[0].data().preco, 28);
  await assert.rejects(carregar(versao3));
  await assert.rejects(carregar(versao3));
  assert.deepEqual(chamadas, [versao1, versao2, versao3, versao3]);
  console.log(
    "PASS: CDN por revisão, 50 visitas simultâneas com uma carga, preço e esgotado na nova versão, sem cache de erros.",
  );
})().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});
