const {
  obterServicoPagamentosOnline,
  pagamentosOnlineConfigurados,
} = require("./_lib/pagamentos-online-runtime.cjs");
const { ErroRecuperacao } = require("./_lib/recuperacao-acesso.cjs");
async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method !== "POST") {
    res.statusCode = 405;
    res.end("{}");
    return;
  }
  try {
    if (!pagamentosOnlineConfigurados())
      throw new ErroRecuperacao(503, "Pagamentos indisponíveis.");
    const partes = [];
    let tamanho = 0;
    for await (const parte of req) {
      const bytes = Buffer.isBuffer(parte) ? parte : Buffer.from(parte);
      tamanho += bytes.length;
      if (tamanho > 131072) throw new ErroRecuperacao(413, "Notificação muito grande.");
      partes.push(bytes);
    }
    const raw = Buffer.concat(partes).toString("utf8");
    await obterServicoPagamentosOnline().notificar({
      raw,
      assinatura: req.headers["x-authenticity-token"],
    });
    res.statusCode = 200;
    res.end('{"recebido":true}');
  } catch (e) {
    res.statusCode = e instanceof ErroRecuperacao ? e.status : 503;
    res.end('{"recebido":false}');
  }
}
module.exports = handler;
module.exports.config = { api: { bodyParser: false } };
