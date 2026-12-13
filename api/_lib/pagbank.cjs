const crypto = require("node:crypto");
const { ErroRecuperacao } = require("./recuperacao-acesso.cjs");
function codigoNotificacaoSandbox(chave, referencia) {
  return crypto
    .createHmac("sha256", Buffer.from(chave, "base64"))
    .update("pagbank-notificacao-sandbox:" + referencia)
    .digest("base64url")
    .slice(0, 22);
}
function criarPagBank({
  token,
  ambiente = "sandbox",
  siteUrl,
  notificacaoSandbox,
  chaveNotificacaoSandbox,
  fetchHttp = fetch,
  agora = Date.now,
  debito = false,
}) {
  if (!token || !["sandbox", "producao"].includes(ambiente))
    throw Error("Configure o PagBank no servidor.");
  const origem = new URL(siteUrl).origin;
  if (!origem.startsWith("https://")) throw Error("O PagBank precisa da origem HTTPS da loja.");
  const caminhoNotificacao = "/api/pagbank-notificacao";
  const notificacao = new URL(
    ambiente === "sandbox" && notificacaoSandbox ? notificacaoSandbox : origem + caminhoNotificacao,
  );
  if (
    notificacao.protocol !== "https:" ||
    notificacao.pathname !== caminhoNotificacao ||
    notificacao.username ||
    notificacao.password ||
    notificacao.search ||
    notificacao.hash
  )
    throw Error("Informe um endereço HTTPS exclusivo para a notificação do PagBank.");
  const base =
    ambiente === "sandbox" ? "https://sandbox.api.pagseguro.com" : "https://api.pagseguro.com";
  async function chamar(path, body, chave) {
    const r = await fetchHttp(base + path, {
      method: body ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        ...(chave
          ? { "x-idempotency-key": crypto.createHash("sha256").update(chave).digest("hex") }
          : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!r.ok)
      throw new ErroRecuperacao(
        503,
        "O PagBank não concluiu a solicitação. Tente novamente; confira pagamentos já feitos antes de repetir.",
      );
    return r.json();
  }
  return {
    ambiente,
    formasDisponiveis: ["Pix", "Crédito", ...(debito ? ["Débito"] : [])],
    verificarAssinatura(raw, assinatura) {
      if (!/^[a-f0-9]{64}$/i.test(assinatura || "")) return false;
      const esperada = crypto
        .createHash("sha256")
        .update(token + "-" + raw)
        .digest();
      return crypto.timingSafeEqual(esperada, Buffer.from(assinatura, "hex"));
    },
    async criar({ id, centavos, numero, retorno, forma, expiraEm = agora() + 30 * 60000 }) {
      const tipos = { Pix: "PIX", Crédito: "CREDIT_CARD", Débito: "DEBIT_CARD" };
      if (forma && (!tipos[forma] || (forma === "Débito" && !debito)))
        throw Error("Forma online indisponível.");
      const aviso = new URL(notificacao);
      if (ambiente === "sandbox" && notificacaoSandbox && chaveNotificacaoSandbox) {
        aviso.searchParams.set("n", codigoNotificacaoSandbox(chaveNotificacaoSandbox, id));
        if (aviso.href.length > 100)
          throw Error("Endereço do webhook Sandbox excede 100 caracteres.");
      }
      const r = await chamar(
        "/checkouts",
        {
          reference_id: id,
          customer_modifiable: true,
          expiration_date: new Date(expiraEm).toISOString(),
          items: [
            {
              reference_id: id,
              name: "Pedrão Lanches · pagamento de parte ou total",
              quantity: 1,
              unit_amount: centavos,
            },
          ],
          payment_methods: forma
            ? [{ type: tipos[forma] }]
            : [
                { type: "PIX" },
                { type: "CREDIT_CARD" },
                ...(debito ? [{ type: "DEBIT_CARD" }] : []),
              ],
          ...(!forma || forma === "Crédito"
            ? {
                payment_methods_configs: [
                  {
                    type: "CREDIT_CARD",
                    config_options: [{ option: "INSTALLMENTS_LIMIT", value: "1" }],
                  },
                ],
              }
            : {}),
          redirect_url: origem + retorno,
          redirect_waiting_time: 5,
          return_url: origem + retorno,
          payment_notification_urls: [aviso.href],
        },
        id,
      );
      const url = r.links?.find((l) => l.rel === "PAY")?.href;
      let destino;
      try {
        destino = new URL(url);
      } catch {}
      if (
        !/^CHEC_[A-Za-z0-9-]+$/.test(r.id || "") ||
        !destino ||
        destino.protocol !== "https:" ||
        !/^(?:[a-z0-9-]+\.)*(?:pagbank\.com\.br|pagseguro\.com\.br|pagseguro\.uol\.com\.br)$/.test(
          destino.hostname,
        ) ||
        destino.username ||
        destino.password
      )
        throw new ErroRecuperacao(503, "O PagBank retornou uma página de pagamento inválida.");
      return {
        checkoutId: r.id,
        url,
        expiraEm: Date.parse(r.expiration_date) || agora() + 30 * 60000,
      };
    },
    async consultarPedido(id) {
      if (!/^ORDE_[A-Za-z0-9-]{1,100}$/.test(id || ""))
        throw new ErroRecuperacao(400, "Notificação inválida.");
      return chamar("/orders/" + id);
    },
    async consultarCheckout(id) {
      if (!/^CHEC_[A-Za-z0-9-]{1,100}$/.test(id || ""))
        throw new ErroRecuperacao(400, "Cobrança inválida.");
      return chamar("/checkouts/" + id + "?limit=100");
    },
    async prepararTroca(id) {
      if (!/^CHEC_[A-Za-z0-9-]+$/.test(id || ""))
        throw new ErroRecuperacao(400, "Cobrança inválida.");
      await chamar("/checkouts/" + id + "/inactivate", {});
      const c = await this.consultarCheckout(id);
      // Resposta incompleta ou um pagamento ainda em processamento não libera outra cobrança.
      if (c.status !== "INACTIVE" || !Array.isArray(c.orders) || c.orders.length >= 100)
        throw new ErroRecuperacao(
          409,
          "Aguarde a confirmação do banco antes de trocar o pagamento.",
        );
      for (const o of c.orders) {
        const ordem = await this.consultarPedido(o.id);
        if (
          !Array.isArray(ordem.charges) ||
          ordem.charges.some((ch) => !["DECLINED", "CANCELED"].includes(ch.status))
        )
          throw new ErroRecuperacao(
            409,
            "O banco está conferindo um pagamento. Aguarde a confirmação antes de trocar.",
          );
      }
      return { encerrada: true };
    },
  };
}
module.exports = { criarPagBank, codigoNotificacaoSandbox };
