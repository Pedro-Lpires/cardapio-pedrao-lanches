const { criarHandlerPedidoPublico } = require("./pedido-publico.js");
const {
  obterServicoPagamentosOnline,
  pagamentosOnlineConfigurados,
} = require("./_lib/pagamentos-online-runtime.cjs");
module.exports = criarHandlerPedidoPublico({
  obterServico: obterServicoPagamentosOnline,
  acoes: [
    "config",
    "configurar",
    "estado",
    "beneficiosMesa",
    "quitarBeneficios",
    "liberarBeneficiosMesa",
    "balcao",
    "pendentes",
    "confirmarBalcao",
    "criarCobranca",
    "trocarCobranca",
    "desocuparMesa",
  ],
  camposExtras: [
    "modos",
    "equipe",
    "pedidoId",
    "valor",
    "forma",
    "chaveCobranca",
    "chaveRecebimento",
    "codigoCupom",
    "mesaId",
  ],
  informacoes: () => ({
    pagamentosOnline: pagamentosOnlineConfigurados(),
    ambiente: process.env.PAGBANK_AMBIENTE || "sandbox",
  }),
});
