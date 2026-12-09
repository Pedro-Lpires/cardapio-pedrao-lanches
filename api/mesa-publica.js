const { criarHandlerPedidoPublico } = require("./pedido-publico.js");
const { obterServicoMesaPublica } = require("./_lib/mesa-publica-runtime.cjs");
module.exports = criarHandlerPedidoPublico({
  obterServico: obterServicoMesaPublica,
  camposExtras: ["chaveEnvio"],
  acoes: [
    "abrir",
    "estado",
    "iniciar",
    "retomar",
    "minhaMesa",
    "prepararConta",
    "enviar",
    "revisar",
    "vincular",
    "chamar",
  ],
});
