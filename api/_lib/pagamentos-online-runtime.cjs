const { criarDbOperacaoRest } = require("./operacao-firestore-rest.cjs");
const { obterPlataformaAcesso, configurado } = require("./recuperacao-runtime.cjs");
const { obterServicoPedidoPublico, criarLimitadorPedido } = require("./pedido-publico-runtime.cjs");
const { obterServicoAcessoEquipe } = require("./acesso-equipe-runtime.cjs");
const { criarServicoPagamentosOnline } = require("./pagamentos-online.cjs");
const { criarPagBank } = require("./pagbank.cjs");
function pagamentosOnlineConfigurados() {
  return (
    configurado() &&
    (process.env.VERCEL_ENV !== "preview" || process.env.PAGBANK_AMBIENTE !== "producao") &&
    !!process.env.PAGBANK_TOKEN?.trim() &&
    ["sandbox", "producao"].includes(process.env.PAGBANK_AMBIENTE || "sandbox") &&
    (process.env.PAGBANK_AMBIENTE !== "producao" ||
      process.env.PAGBANK_PRODUCAO_LIBERADA === "true")
  );
}
let servico;
function obterServicoPagamentosOnline() {
  if (servico) return servico;
  const { app, conta } = obterPlataformaAcesso();
  const db = criarDbOperacaoRest({
    projectId: conta.project_id,
    obterToken: () => app.options.credential.getAccessToken(),
    colecoes: [
      "config",
      "pedidos",
      "comandas",
      "mesas",
      "sessoesMesa",
      "authVisitasMesa",
      "cobrancasOnline",
      "clientes",
      "cuponsDesconto",
      "filaCozinha",
      "authTentativasPagamento",
    ],
  });
  servico = criarServicoPagamentosOnline({
    db,
    pedidos: obterServicoPedidoPublico(),
    equipe: obterServicoAcessoEquipe(),
    pronto: pagamentosOnlineConfigurados,
    pagbank: pagamentosOnlineConfigurados()
      ? criarPagBank({
          token: process.env.PAGBANK_TOKEN.trim(),
          ambiente: process.env.PAGBANK_AMBIENTE || "sandbox",
          siteUrl: process.env.SITE_PUBLICO_URL,
          notificacaoSandbox:
            process.env.VERCEL_ENV === "preview"
              ? process.env.PAGBANK_NOTIFICACAO_SANDBOX
              : undefined,
          chaveNotificacaoSandbox: process.env.RECUPERACAO_CHAVE,
          debito: process.env.PAGBANK_DEBITO_HABILITADO === "true",
        })
      : null,
    consumirTentativa: criarLimitadorPedido(db, {
      colecao: "authTentativasPagamento",
      limites: [3000, 300, 100],
    }),
  });
  return servico;
}
module.exports = { obterServicoPagamentosOnline, pagamentosOnlineConfigurados };
