const { ErroRecuperacao } = require("./recuperacao-acesso.cjs");
const { diasIndiceFinanceiroUI } = require("../../js/financeiro-indice.js");
function criarServicoConsultasAdmin({ equipe, banco }) {
  async function autorizar(d) {
    const perfil = await equipe.perfil(d.authorization);
    if (perfil.funcionario?.admin !== true)
      throw new ErroRecuperacao(403, "Apenas o proprietário pode consultar esta área.");
  }
  return {
    async suporte(d) {
      await autorizar(d);
      if (
        !["aberto", "finalizado", "todos"].includes(d.status) ||
        !["todos", "reclamacao", "feedback", "outros"].includes(d.categoria)
      )
        throw new ErroRecuperacao(400, "Filtro de suporte inválido.");
      const cursor = d.cursor || null;
      if (
        cursor &&
        (typeof cursor !== "string" ||
          !/^clientes\/[A-Za-z0-9_-]{1,128}\/chamados\/[A-Za-z0-9_-]{1,128}$/.test(cursor))
      )
        throw new ErroRecuperacao(400, "Página de suporte inválida.");
      const docs = await banco.suporte({
        status: d.status,
        categoria: d.categoria,
        cursor,
        limite: 51,
      });
      if (
        docs.some(
          (r) => !/^clientes\/[A-Za-z0-9_-]{1,128}\/chamados\/[A-Za-z0-9_-]{1,128}$/.test(r.path),
        )
      )
        throw Error("Caminho de suporte inválido.");
      const pagina = docs.slice(0, 50);
      return {
        chamados: pagina.map((r) => ({
          ...r.dados,
          id: r.path.split("/").at(-1),
          clienteId: r.path.split("/")[1],
        })),
        cursor: docs.length > 50 ? pagina.at(-1).path : null,
      };
    },
    async prepararFinanceiro(d) {
      await autorizar(d);
      const estado = await banco.estadoIndice();
      if (estado?.dados?.pronto && estado.dados.versao === 1) return estado.dados;
      const atual = estado?.dados || {
        versao: 1,
        colecao: "pedidos",
        cursor: null,
        total: 0,
        semData: 0,
        pronto: false,
      };
      if (
        !Number.isSafeInteger(atual.total) ||
        atual.total < 0 ||
        !Number.isSafeInteger(atual.semData) ||
        atual.semData < 0 ||
        atual.versao !== 1 ||
        !["pedidos", "comandas"].includes(atual.colecao)
      )
        throw new ErroRecuperacao(409, "A preparação precisa ser conferida.");
      const docs = await banco.paginaIndice(atual.colecao, atual.cursor, 100);
      const patches = docs.map((r) => ({ ...r, dias: diasIndiceFinanceiroUI(r.dados) }));
      const acabou = docs.length < 100;
      const proximo = {
        ...atual,
        total: atual.total + docs.length,
        semData: atual.semData + patches.filter((r) => !r.dias.length).length,
        cursor: docs.at(-1)?.path || atual.cursor,
        ...(acabou
          ? atual.colecao === "pedidos"
            ? { colecao: "comandas", cursor: null }
            : { pronto: true }
          : {}),
      };
      await banco.salvarPaginaIndice(estado, proximo, patches);
      return proximo;
    },
  };
}
module.exports = { criarServicoConsultasAdmin };
