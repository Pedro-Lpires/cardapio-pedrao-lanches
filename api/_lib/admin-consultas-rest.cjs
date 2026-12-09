/* Leitura paginada e migração restrita a um campo auxiliar. Nenhum valor de venda é gravado. */
const { lerCampos, codificarCampos, codificarValor } = require("./operacao-firestore-rest.cjs");
const { ErroRecuperacao } = require("./recuperacao-acesso.cjs");
function criarBancoConsultasAdmin({ projectId, obterToken, fetchHttp = fetch }) {
  if (!/^[a-z][a-z0-9-]+$/.test(projectId)) throw Error("Projeto inválido.");
  const recurso = `projects/${projectId}/databases/(default)/documents`,
    base = "https://firestore.googleapis.com/v1/" + recurso;
  const estadoPath = "config/indiceFinanceiro";
  async function chamar(sufixo, body, ausente = false) {
    const token = await obterToken();
    const r = await fetchHttp(base + sufixo, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token.access_token,
        "Content-Type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15000),
    });
    if (ausente && r.status === 404) return null;
    const dados = await r.json();
    if (!r.ok) {
      if (r.status === 409 || dados.error?.status === "FAILED_PRECONDITION")
        throw new ErroRecuperacao(
          409,
          "Um registro mudou ou o índice da consulta ainda não está pronto. Tente novamente após conferir a configuração.",
        );
      throw new ErroRecuperacao(503, "Não foi possível consultar os registros. Tente novamente.");
    }
    return dados;
  }
  function documento(d) {
    if (!d?.name?.startsWith(recurso + "/")) throw Error("Resposta de outro projeto.");
    return {
      path: d.name.slice(recurso.length + 1),
      dados: lerCampos(d.fields || {}),
      updateTime: d.updateTime,
    };
  }
  async function consultar(structuredQuery) {
    return (await chamar(":runQuery", { structuredQuery }))
      .filter((r) => r.document)
      .map((r) => documento(r.document));
  }
  const ordemNome = [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }];
  const cursor = (path) => ({ values: [{ referenceValue: recurso + "/" + path }], before: false });
  return {
    async suporte({ status, categoria, cursor: depois, limite }) {
      const filtros = [];
      for (const [campo, valor] of [
        ["status", status],
        ["categoria", categoria],
      ])
        if (valor !== "todos")
          filtros.push({
            fieldFilter: { field: { fieldPath: campo }, op: "EQUAL", value: codificarValor(valor) },
          });
      let depoisDe;
      if (depois) {
        if (!/^clientes\/[A-Za-z0-9_-]{1,128}\/chamados\/[A-Za-z0-9_-]{1,128}$/.test(depois))
          throw Error("Cursor inválido.");
        const d = await chamar("/" + depois, undefined, true);
        const r = d && documento(d);
        if (!r || typeof r.dados.criadoEm !== "string")
          throw new ErroRecuperacao(
            409,
            "A lista mudou. Abra novamente os chamados mais recentes.",
          );
        depoisDe = {
          values: [codificarValor(r.dados.criadoEm), { referenceValue: recurso + "/" + depois }],
          before: false,
        };
      }
      return consultar({
        from: [{ collectionId: "chamados", allDescendants: true }],
        orderBy: [
          { field: { fieldPath: "criadoEm" }, direction: "DESCENDING" },
          { field: { fieldPath: "__name__" }, direction: "DESCENDING" },
        ],
        limit: limite,
        ...(filtros.length
          ? {
              where:
                filtros.length === 1
                  ? filtros[0]
                  : { compositeFilter: { op: "AND", filters: filtros } },
            }
          : {}),
        ...(depoisDe ? { startAt: depoisDe } : {}),
      });
    },
    async estadoIndice() {
      const d = await chamar("/" + estadoPath, undefined, true);
      return d ? documento(d) : null;
    },
    paginaIndice(colecao, depois, limite) {
      if (
        !["pedidos", "comandas"].includes(colecao) ||
        (depois && !new RegExp(`^${colecao}/[^/]+$`).test(depois))
      )
        throw Error("Preparação inválida.");
      return consultar({
        from: [{ collectionId: colecao }],
        orderBy: ordemNome,
        limit: limite,
        ...(depois ? { startAt: cursor(depois) } : {}),
      });
    },
    async salvarPaginaIndice(estado, proximo, docs) {
      if (docs.length > 100) throw Error("Página muito grande.");
      const writes = docs
        .filter((r) => r.dias.length)
        .map((r) => {
          if (!/^(pedidos|comandas)\/[^/]+$/.test(r.path) || !r.updateTime)
            throw Error("Registro de preparação inválido.");
          return {
            update: {
              name: recurso + "/" + r.path,
              fields: codificarCampos({ diasConsultaFinanceiro: r.dias }),
            },
            updateMask: { fieldPaths: ["diasConsultaFinanceiro"] },
            currentDocument: { updateTime: r.updateTime },
          };
        });
      writes.push({
        update: { name: recurso + "/" + estadoPath, fields: codificarCampos(proximo) },
        currentDocument: estado ? { updateTime: estado.updateTime } : { exists: false },
      });
      await chamar(":commit", { writes });
    },
  };
}
module.exports = { criarBancoConsultasAdmin };
