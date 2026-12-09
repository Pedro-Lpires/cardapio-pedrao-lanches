const assert = require("node:assert/strict");
const { criarServicoConsultasAdmin } = require("../api/_lib/admin-consultas.cjs");
const { criarBancoConsultasAdmin } = require("../api/_lib/admin-consultas-rest.cjs");
const { criarHandlerConsultasAdmin } = require("../api/admin-consultas.js");
const { codificarCampos } = require("../api/_lib/operacao-firestore-rest.cjs");
const { ErroRecuperacao } = require("../api/_lib/recuperacao-acesso.cjs");
(async () => {
  let consultas = 0,
    estado = null,
    gravados = [],
    conflito = false;
  const docs = Array.from({ length: 51 }, (_, i) => ({
    path: `clientes/c${i}/chamados/a${i}`,
    dados: { status: "aberto", criadoEm: "2026-11-25T20:00:00Z" },
  }));
  const banco = {
    suporte: async (d) => {
      consultas++;
      assert.equal(d.limite, 51);
      return docs;
    },
    estadoIndice: async () => estado,
    paginaIndice: async (colecao, cursor, n) => {
      assert.equal(n, 100);
      return colecao === "pedidos"
        ? [
            {
              path: "pedidos/p1",
              updateTime: "t1",
              dados: {
                dataMs: Date.parse("2026-11-25T20:00:00Z"),
                valorTotal: 33,
                pagamentos: [{ valor: 20 }],
              },
            },
            { path: "pedidos/sem-data", updateTime: "t2", dados: { valorTotal: 10 } },
          ]
        : [];
    },
    salvarPaginaIndice: async (anterior, proximo, patches) => {
      if (conflito) throw new ErroRecuperacao(409, "Conflito");
      gravados = patches;
      estado = { dados: structuredClone(proximo), updateTime: "proxima" };
    },
  };
  const negado = criarServicoConsultasAdmin({
    equipe: { perfil: async () => ({ funcionario: { admin: false } }) },
    banco,
  });
  await assert.rejects(
    () => negado.suporte({ status: "todos", categoria: "todos" }),
    (e) => e.status === 403,
  );
  await assert.rejects(
    () => negado.prepararFinanceiro({}),
    (e) => e.status === 403,
  );
  assert.equal(consultas, 0);
  const servico = criarServicoConsultasAdmin({
    equipe: { perfil: async () => ({ funcionario: { admin: true } }) },
    banco,
  });
  const pagina = await servico.suporte({ status: "aberto", categoria: "todos" });
  assert.equal(pagina.chamados.length, 50);
  assert.equal(pagina.cursor, docs[49].path);
  await assert.rejects(
    () => servico.suporte({ status: "inválido", categoria: "todos" }),
    (e) => e.status === 400,
  );
  await assert.rejects(
    () =>
      servico.suporte({ status: "aberto", categoria: "todos", cursor: "clientes/x'/chamados/y" }),
    (e) => e.status === 400,
  );
  let r = await servico.prepararFinanceiro({});
  assert.equal(r.colecao, "comandas");
  assert.equal(r.pronto, false);
  assert.equal(r.total, 2);
  assert.equal(r.semData, 1);
  assert.deepEqual(gravados[0].dias, ["2026-11-25"]);
  assert.equal(gravados[0].dados.valorTotal, 33);
  const antes = structuredClone(estado);
  conflito = true;
  await assert.rejects(
    () => servico.prepararFinanceiro({}),
    (e) => e.status === 409,
  );
  assert.deepEqual(estado, antes, "Falha atômica não avança o cursor");
  conflito = false;
  r = await servico.prepararFinanceiro({});
  assert.equal(r.pronto, true);
  let requisicoes = [],
    resposta = [];
  const recurso = "projects/pedrao-teste/databases/(default)/documents";
  const rest = criarBancoConsultasAdmin({
    projectId: "pedrao-teste",
    obterToken: async () => ({ access_token: "teste" }),
    fetchHttp: async (url, opts) => {
      requisicoes.push({ url, opts, body: opts.body && JSON.parse(opts.body) });
      return { ok: true, status: 200, json: async () => resposta };
    },
  });
  await rest.suporte({ status: "aberto", categoria: "outros", limite: 51 });
  let q = requisicoes.at(-1).body.structuredQuery;
  assert.deepEqual(q.from, [{ collectionId: "chamados", allDescendants: true }]);
  assert.equal(q.limit, 51);
  assert.equal(q.where.compositeFilter.filters.length, 2);
  assert.equal(q.orderBy[1].direction, "DESCENDING");
  resposta = {
    name: recurso + "/clientes/c1/chamados/a1",
    fields: codificarCampos({ criadoEm: "2026-11-25T20:00:00Z" }),
  };
  const fetchCursor = criarBancoConsultasAdmin({
    projectId: "pedrao-teste",
    obterToken: async () => ({ access_token: "teste" }),
    fetchHttp: async (url, opts) => {
      requisicoes.push({ url, body: opts.body && JSON.parse(opts.body) });
      return { ok: true, status: 200, json: async () => (opts.method === "GET" ? resposta : []) };
    },
  });
  await fetchCursor.suporte({
    status: "todos",
    categoria: "todos",
    limite: 51,
    cursor: "clientes/c1/chamados/a1",
  });
  q = requisicoes.at(-1).body.structuredQuery;
  assert.equal(q.startAt.before, false);
  assert.equal(q.startAt.values[1].referenceValue, resposta.name);
  resposta = [];
  await rest.salvarPaginaIndice({ updateTime: "marker-t1" }, { versao: 1, pronto: false }, [
    { path: "pedidos/p1", updateTime: "pedido-t1", dias: ["2026-11-25"] },
  ]);
  const writes = requisicoes.at(-1).body.writes;
  assert.deepEqual(writes[0].updateMask.fieldPaths, ["diasConsultaFinanceiro"]);
  assert.deepEqual(Object.keys(writes[0].update.fields), ["diasConsultaFinanceiro"]);
  assert.equal(writes[0].currentDocument.updateTime, "pedido-t1");
  assert.equal(writes[1].currentDocument.updateTime, "marker-t1");
  resposta = [{ document: { name: "projects/outro/databases/(default)/documents/pedidos/p1" } }];
  await assert.rejects(() => rest.paginaIndice("pedidos", null, 100), /outro projeto/);
  const handler = criarHandlerConsultasAdmin({
    estaConfigurado: () => true,
    obterServico: () => ({ origem: "https://teste.exemplo", ...negado }),
  });
  const http = async (body, origin = "https://teste.exemplo") => {
    const res = {
      setHeader() {},
      end(s) {
        this.dados = JSON.parse(s);
      },
    };
    await handler(
      { method: "POST", headers: { "content-type": "application/json", origin }, body },
      res,
    );
    return res;
  };
  assert.equal(
    (await http({ acao: "suporte", status: "todos", categoria: "todos" })).statusCode,
    403,
  );
  assert.equal(
    (await http({ acao: "prepararFinanceiro" }, "https://outro.exemplo")).statusCode,
    403,
  );
  console.log(
    "PASS: consultas só do proprietário, suporte com filtros/página limitada, cursor estável, preparação retomável e commit restrito ao índice com proteção contra concorrência.",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
