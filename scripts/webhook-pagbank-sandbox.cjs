const { timingSafeEqual } = require("node:crypto");
const { ErroRecuperacao } = require("./_lib/recuperacao-acesso.cjs");
const { codigoNotificacaoSandbox } = require("./_lib/pagbank.cjs");
const {
  obterServicoPagamentosOnline,
  pagamentosOnlineConfigurados,
} = require("./_lib/pagamentos-online-runtime.cjs");

async function receber(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  function responder(status) {
    res.statusCode = status;
    res.end(status === 200 ? '{"recebido":true}' : '{"recebido":false}');
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return responder(405);
  }
  const chave = process.env.RECUPERACAO_CHAVE || "";
  if (
    process.env.PAGBANK_AMBIENTE !== "sandbox" ||
    process.env.PAGBANK_PRODUCAO_LIBERADA !== "false" ||
    process.env.FIREBASE_PROJECT_ID !== "pedrao-lanches-preview" ||
    Buffer.from(chave, "base64").length < 32 ||
    !pagamentosOnlineConfigurados()
  )
    return responder(503);

  const url = new URL(req.url, "http://localhost");
  const codigo = url.searchParams.get("n") || "";
  if (!/^[A-Za-z0-9_-]{22}$/.test(codigo) || req.headers["x-product-origin"] !== "CHECKOUT")
    return responder(401);
  if (!/^application\/json(?:;|$)/i.test(req.headers["content-type"] || "")) return responder(415);

  try {
    let tamanho = 0;
    const partes = [];
    for await (const parte of req) {
      const bytes = Buffer.isBuffer(parte) ? parte : Buffer.from(parte);
      tamanho += bytes.length;
      if (tamanho > 131072) return responder(413);
      partes.push(bytes);
    }
    const aviso = JSON.parse(Buffer.concat(partes).toString("utf8"));
    const parteId = aviso?.reference_id;
    const ordemId = aviso?.id;
    if (
      !/^pg_[a-f0-9]{48}$/.test(parteId || "") ||
      !/^ORDE_[A-Za-z0-9-]{1,100}$/.test(ordemId || "")
    )
      return responder(400);
    if (
      !timingSafeEqual(Buffer.from(codigo), Buffer.from(codigoNotificacaoSandbox(chave, parteId)))
    )
      return responder(401);
    // Valores e status são lidos pela API autenticada do PagBank, sem usar o corpo do aviso.
    await obterServicoPagamentosOnline().reconciliarCheckoutSandbox({ parteId, ordemId });
    return responder(200);
  } catch (e) {
    return responder(
      e instanceof SyntaxError ? 400 : e instanceof ErroRecuperacao ? e.status : 503,
    );
  }
}
module.exports = receber;
module.exports.config = { api: { bodyParser: false } };
