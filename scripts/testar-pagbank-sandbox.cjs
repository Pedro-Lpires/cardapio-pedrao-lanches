// Diagnóstico manual: usa somente o Sandbox, sem gravar pedidos no Firebase.
const fs = require("node:fs");
const { parseEnv } = require("node:util");
const { criarPagBank } = require("../api/_lib/pagbank.cjs");
async function executar() {
  const env = parseEnv(fs.readFileSync(".env.local", "utf8"));
  if (env.PAGBANK_AMBIENTE !== "sandbox" || env.PAGBANK_PRODUCAO_LIBERADA !== "false")
    throw Error("Este diagnóstico exige Sandbox e produção desativada.");
  let respostaHttp;
  const banco = criarPagBank({
    token: env.PAGBANK_TOKEN,
    ambiente: "sandbox",
    siteUrl: env.SITE_PUBLICO_URL || "https://cardapio-pedrao-lanches.vercel.app/",
    fetchHttp: async (url, opcoes) => {
      if (new URL(url).origin !== "https://sandbox.api.pagseguro.com")
        throw Error("Destino fora do Sandbox bloqueado.");
      const r = await fetch(url, opcoes);
      respostaHttp = { status: r.status };
      if (!r.ok) {
        const d = await r
          .clone()
          .json()
          .catch(() => ({}));
        respostaHttp.erros = (d.error_messages || []).map((e) => ({
          codigo: e.code,
          descricao: e.description,
          parametro: e.parameter_name,
        }));
      }
      return r;
    },
  });
  const id = "teste-sandbox-" + Date.now();
  try {
    if (process.argv.includes("--consultar")) {
      const anterior = JSON.parse(fs.readFileSync("tests/pagbank-sandbox-resultado.json", "utf8"));
      const checkoutId = anterior.checkout?.checkoutId;
      if (!/^CHEC_[A-Za-z0-9-]+$/.test(checkoutId || ""))
        throw Error("Checkout de teste inválido.");
      const r = await fetch("https://sandbox.api.pagseguro.com/checkouts/" + checkoutId, {
        headers: { Authorization: "Bearer " + env.PAGBANK_TOKEN },
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) throw Error("Consulta do checkout retornou HTTP " + r.status);
      const d = await r.json();
      const pedidos = [];
      for (const ordem of d.orders || []) {
        const pedido = await banco.consultarPedido(ordem.id);
        pedidos.push({
          id: pedido.id,
          cobrancas: (pedido.charges || []).map((c) => ({
            id: c.id,
            status: c.status,
            centavos: c.amount?.value,
            forma: c.payment_method?.type,
          })),
          pixGerado: !!pedido.qr_codes?.length,
        });
      }
      anterior.consulta = { status: d.status, pedidos, conferidoEm: new Date().toISOString() };
      fs.writeFileSync(
        "tests/pagbank-sandbox-resultado.json",
        JSON.stringify(anterior, null, 2) + "\n",
      );
      console.log(JSON.stringify(anterior.consulta));
      return;
    }
    const checkout = await banco.criar({
      id,
      centavos: 100,
      numero: "TESTE-NAO-PREPARAR",
      retorno: "/autoatendimento.html?mesa=20",
      expiraEm: Date.now() + 30 * 60000,
    });
    const resultado = {
      ambiente: "sandbox",
      criadoEm: new Date().toISOString(),
      valorTeste: 1,
      firebaseAlterado: false,
      ...respostaHttp,
      checkout,
    };
    fs.writeFileSync(
      "tests/pagbank-sandbox-resultado.json",
      JSON.stringify(resultado, null, 2) + "\n",
    );
    console.log(JSON.stringify(resultado));
  } catch (e) {
    console.log(JSON.stringify({ ambiente: "sandbox", ...respostaHttp, erro: e.message }));
    process.exitCode = 1;
  }
}
executar().catch(() => {
  console.error("Não foi possível iniciar o diagnóstico; confira a configuração privada local.");
  process.exitCode = 1;
});
