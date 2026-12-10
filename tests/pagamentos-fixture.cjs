/* Servidor de ensaio local: mesmos serviços do projeto, banco e PagBank fictícios. */
const crypto = require("node:crypto");
const { fixture } = require("./pedido-publico.test.cjs");
const { criarServicoMesaPublica } = require("../api/_lib/mesa-publica.cjs");
const { criarServicoPagamentosOnline } = require("../api/_lib/pagamentos-online.cjs");
const { criarHandlerPedidoPublico } = require("../api/pedido-publico.js");
const ensaios = new Map();
function criarEnsaio() {
  const f = fixture({ agora: Date.now });
  f.registros.set("config/loja", {
    aberta: true,
    pagamentos: { site: "online_dinheiro", mesa: "online_dinheiro" },
  });
  f.registros.set("config/beneficios", {});
  Object.assign(f.registros.get("clientes/65999999999"), {
    nome: "Cliente Teste",
    fidelidadeAtiva: false,
    bonusDisponivel: 0,
    nivelCliente: "Sem nível",
    rankMensal: { importadoEm: 1, meses: {} },
    enderecos: [],
  });
  for (const [categoria, prefixo, preco] of [
    ["lanches", "lanche", 25],
    ["bebidas", "bebida", 5],
    ["batatas", "batata", 15],
    ["combos", "combo", 40],
  ])
    for (let i = 1; i <= 8; i++)
      f.registros.set("produtos/" + prefixo + i, {
        nome: prefixo[0].toUpperCase() + prefixo.slice(1) + " teste " + i,
        categoria,
        preco,
        ativo: true,
        ...(categoria === "lanches" ? { precoIndustrial: 18, tipoBase: "hamburguer" } : {}),
        ...(categoria === "combos"
          ? {
              comboQtdLanches: 3,
              comboComponentes: [{ nome: "Lanche teste", categoria: "lanches", quantidade: 3 }],
            }
          : {}),
      });
  for (const [id, nome, preco] of [
    ["cheddar", "Cheddar", 3],
    ["alface", "Alface", 2],
    ["calabresa", "Calabresa", 5],
  ])
    f.registros.set("adicionais/" + id, { nome, preco, ativo: true });
  const ordens = new Map();
  const encerradas = new Set();
  const assinatura = (raw) =>
    crypto
      .createHash("sha256")
      .update("ensaio-local|" + raw)
      .digest("hex");
  const pg = {
    ambiente: "sandbox",
    formasDisponiveis: ["Pix", "Crédito", "Débito"],
    verificarAssinatura: (raw, a) => a === assinatura(raw),
    consultarPedido: async (id) => ordens.get(id),
    prepararTroca: async (id) => {
      const ordemId = "ORDE_" + id.replace(/^CHEC_/, "");
      const ordem = ordens.get(ordemId);
      if (!ordem || ordem.charges.some((c) => ["PAID", "IN_ANALYSIS"].includes(c.status)))
        throw Object.assign(Error("Pagamento em confirmação. Aguarde."), { status: 409 });
      encerradas.add(ordemId);
      return { encerrada: true };
    },
    criar: async ({ id, centavos, forma }) => {
      const ordemId = "ORDE_" + id,
        tipo = { Pix: "PIX", Crédito: "CREDIT_CARD", Débito: "DEBIT_CARD" }[forma] || "PIX";
      if (!ordens.has(ordemId))
        ordens.set(ordemId, {
          id: ordemId,
          reference_id: id,
          charges: [
            {
              id: "CHAR_" + id.replace(/_/g, "-"),
              status: "WAITING",
              amount: { currency: "BRL", value: centavos, summary: { paid: 0, refunded: 0 } },
              payment_method: { type: tipo },
            },
          ],
        });
      return {
        checkoutId: "CHEC_" + id,
        url: pg.origem + "/tests/pagamentos-banco.html?teste=" + pg.teste + "&ordem=" + ordemId,
        expiraEm: Date.now() + 1800000,
      };
    },
  };
  const equipe = {
    perfil: async () => ({
      funcionario: { id: "teste", nome: "Atendente Teste", admin: true, perfil: "atendimento" },
    }),
  };
  const pagamentos = criarServicoPagamentosOnline({
    db: f.db,
    pedidos: f.servico,
    equipe,
    pagbank: pg,
  });
  const mesas = criarServicoMesaPublica({
    db: f.db,
    pedidos: f.servico,
    auth: { createCustomToken: async (uid) => "visita:" + uid },
    consumirTentativa: async () => {},
  });
  return { ...f, pg, pagamentos, mesas, ordens, assinatura, encerradas };
}
async function corpo(req) {
  const partes = [];
  let tamanho = 0;
  for await (const p of req) {
    tamanho += p.length;
    if (tamanho > 131072) throw Error("Corpo muito grande");
    partes.push(p);
  }
  return JSON.parse(Buffer.concat(partes).toString("utf8") || "{}");
}
async function atenderPagamentosFixture(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  try {
    const url = new URL(req.url, "http://" + req.headers.host),
      partes = url.pathname.split("/");
    const id = partes[3],
      rota = partes[4];
    if (!/^[a-f0-9-]{20,64}$/.test(id || "")) throw Error("Ensaio inválido");
    if (!ensaios.has(id)) {
      if (ensaios.size > 50) throw Error("Reinicie o servidor de testes");
      ensaios.set(id, criarEnsaio());
    }
    const f = ensaios.get(id);
    f.pg.origem = url.origin;
    f.pg.teste = id;
    const enviar = (d) => res.end(JSON.stringify(d));
    if (rota === "loja") {
      if (req.method === "POST") {
        const d = await corpo(req);
        const patch = {};
        for (const k of ["aberta", "canais", "pagamentos", "tiposPedido", "horarios", "excecoes"])
          if (d[k] !== undefined) patch[k] = d[k];
        f.registros.set("config/loja", { ...f.registros.get("config/loja"), ...patch });
      }
      return enviar(f.registros.get("config/loja"));
    }
    if (rota === "banco") {
      const ordem = f.ordens.get(url.searchParams.get("ordem"));
      if (!ordem) throw Error("Cobrança de teste não encontrada");
      if (f.encerradas.has(ordem.id))
        throw Error("Esta cobrança foi encerrada. Volte ao pedido para escolher outra forma.");
      if (req.method === "POST") {
        const d = await corpo(req);
        if (!["aprovar", "recusar"].includes(d.acao)) throw Error("Ação inválida");
        const c = ordem.charges[0];
        if (c.status !== "PAID") {
          c.status = d.acao === "aprovar" ? "PAID" : "DECLINED";
          if (c.status === "PAID") {
            c.paid_at = new Date().toISOString();
            c.amount.summary.paid = c.amount.value;
          }
        }
        const raw = JSON.stringify({ id: ordem.id });
        await f.pagamentos.notificar({ raw, assinatura: f.assinatura(raw) });
      }
      return enviar({
        valor: ordem.charges[0].amount.value / 100,
        forma: ordem.charges[0].payment_method.type,
        status: ordem.charges[0].status,
      });
    }
    if (rota === "acesso-equipe" || rota === "recuperacao-acesso")
      return enviar({ disponivel: false });
    const servico =
      rota === "pedido-publico"
        ? f.servico
        : rota === "mesa-publica"
          ? f.mesas
          : rota === "pagamentos-online"
            ? f.pagamentos
            : rota === "acesso-cliente"
              ? { perfil: (d) => f.servico.perfil(d) }
              : null;
    if (!servico) {
      res.statusCode = 404;
      return enviar({ erro: "Rota de teste inexistente" });
    }
    return criarHandlerPedidoPublico({
      estaConfigurado: () => true,
      obterServico: () => ({ ...servico, origem: url.origin }),
      acoes: Object.keys(servico).filter((k) => typeof servico[k] === "function"),
      camposExtras: [
        "valor",
        "forma",
        "modos",
        "equipe",
        "pedidoId",
        "chaveCobranca",
        "chaveEnvio",
        "chaveRecebimento",
        "codigoCupom",
        "mesaId",
      ],
      informacoes: () => ({ pagamentosOnline: true, ambiente: "sandbox" }),
    })(req, res);
  } catch (e) {
    res.statusCode = e.status || 400;
    res.end(JSON.stringify({ erro: e.message }));
  }
}
module.exports = { atenderPagamentosFixture, criarEnsaio };
