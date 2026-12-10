const { configurado, obterPlataformaAcesso } = require("./_lib/recuperacao-runtime.cjs");
const { obterServicoAcessoEquipe } = require("./_lib/acesso-equipe-runtime.cjs");
const { criarServicoConsultasAdmin } = require("./_lib/admin-consultas.cjs");
const { criarBancoConsultasAdmin } = require("./_lib/admin-consultas-rest.cjs");
const { criarHandlerPedidoPublico } = require("./pedido-publico.js");
function criarHandlerConsultasAdmin({ obterServico, estaConfigurado = configurado } = {}) {
  return criarHandlerPedidoPublico({
    estaConfigurado,
    acoes: ["suporte", "prepararFinanceiro"],
    camposExtras: ["status", "categoria", "cursor"],
    obterServico:
      obterServico ||
      (() => {
        const { app, conta } = obterPlataformaAcesso();
        return {
          origem: new URL(process.env.SITE_PUBLICO_URL).origin,
          ...criarServicoConsultasAdmin({
            equipe: obterServicoAcessoEquipe(),
            banco: criarBancoConsultasAdmin({
              projectId: conta.project_id,
              obterToken: () => app.options.credential.getAccessToken(),
            }),
          }),
        };
      }),
  });
}
module.exports = criarHandlerConsultasAdmin();
module.exports.criarHandlerConsultasAdmin = criarHandlerConsultasAdmin;
