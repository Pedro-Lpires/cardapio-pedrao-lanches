const { ratearRecebimento } = require("./pedido-revisao.cjs");
const crypto = require("node:crypto");
const { diasIndiceFinanceiroUI } = require("../../js/financeiro-indice.js");
const { ErroRecuperacao } = require("./recuperacao-acesso.cjs");
const { modoPagamentoLojaUI } = require("../../js/loja-regras.js");
const {
  pedidoQr,
  codigoMesa,
  conferirBeneficiosMesa,
  beneficiosIguais,
  prepararReservaMesa,
  prepararLiberacaoMesa,
} = require("./beneficios-mesa.cjs");
const hash = (v) => crypto.createHash("sha256").update(v).digest("hex");
const cents = (v) => Math.round(Number(v) * 100);
const erro = (msg, status = 409) => {
  throw new ErroRecuperacao(status, msg);
};
function criarServicoPagamentosOnline({
  db,
  pedidos,
  equipe,
  pagbank,
  pronto = () => !!pagbank,
  consumirTentativa = async () => {},
  agora = Date.now,
}) {
  const doc = (col, id) => db.collection(col).doc(id);
  const idValido = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,150}$/.test(id);
  async function funcionario(d, admin = false) {
    const { funcionario: f } = await equipe.perfil(d.authorization);
    if (admin ? !f.admin : !f.admin && !["ambos", "atendimento"].includes(f.perfil))
      erro("Acesso não autorizado.", 403);
    return f;
  }
  async function autorizar(d) {
    await consumirTentativa({ origemRede: d.origemRede, em: agora() });
    if (d.equipe === true) {
      await funcionario(d);
      if (!idValido(d.pedidoId)) erro("Pedido inválido.", 400);
      return d.pedidoId;
    }
    if (d.mesa != null) {
      if (
        !Number.isInteger(d.mesa) ||
        d.mesa < 1 ||
        d.mesa > 20 ||
        !/^[a-f0-9]{64}$/.test(d.segredo || "")
      )
        erro("Confira a visita da mesa.", 401);
      const id = "v_" + hash(d.mesa + "|" + d.segredo).slice(0, 40);
      const [s, a] = await Promise.all([
        doc("sessoesMesa", id).get(),
        doc("authVisitasMesa", id).get(),
      ]);
      if (
        !s.exists ||
        !a.exists ||
        a.data().segredoHash !== hash(d.segredo) ||
        s.data().mesaNumero !== d.mesa ||
        !s.data().pedidoId
      )
        erro("Este pedido não pertence à visita.", 403);
      return s.data().pedidoId;
    }
    const r = await pedidos.recuperar(d);
    if (!r.pedido) erro("Pedido não encontrado.", 404);
    return r.pedido.id;
  }
  function resumo(id, p) {
    const recebimentos = p.recebimentosPedido || [];
    const recebido = recebimentos.reduce((s, r) => s + cents(r.valor), 0);
    const previa = pedidoQr(p) ? p.beneficiosMesaCotados : null;
    const total = previa?.total ?? cents(p.valorTotal);
    return {
      pedidoId: id,
      numero: p.numeroDia || p.numero,
      nome: p.nome,
      mesa: p.mesa || null,
      tipo: p.tipo,
      itens: p.itens || [],
      ...(pedidoQr(p)
        ? {
            subtotal: previa ? previa.subtotal / 100 : (p.valorAntesDesconto ?? p.valorTotal),
            descontoCupom: previa ? previa.descontoCupom / 100 : p.descontoCupom || 0,
            descontoFidelidade: previa
              ? previa.descontoFidelidade / 100
              : p.descontoFidelidade || 0,
            codigoCupom: previa ? previa.codigo : p.cupomDescontoCodigo || "",
            beneficiosMesaPendentes: !!previa,
            beneficiosMesaReservados: p.beneficiosMesaReservados === true,
          }
        : {}),
      total: total / 100,
      recebido: recebido / 100,
      saldo: Math.max(0, total - recebido) / 100,
      quitado: p.pagamentoConfirmado === true,
      enviadoCozinha: !!p.enviadoCozinhaEmMs,
      cancelado: p.cancelado === true,
      modo: p.modoPagamento,
      onlineContaMesa: p.onlineContaMesa === true,
      balcao: p.aguardandoBalcao === true,
      dinheiroPrevisto:
        Math.min(Math.max(0, total - recebido), cents(p.valorDinheiroPrevisto || 0)) / 100,
      saldoOnline: Math.max(0, total - recebido - cents(p.valorDinheiroPrevisto || 0)) / 100,
      formasOnline: pagbank?.formasDisponiveis || ["Pix", "Crédito"],
      ambiente: pagbank?.ambiente || "indisponivel",
      recebimentos: recebimentos.map((r) => ({
        id: r.id,
        valor: r.valor,
        forma: r.forma,
        pagoEm: r.pagoEm,
      })),
    };
  }
  async function lerPedido(id) {
    const d = await doc("pedidos", id).get();
    if (!d.exists || !d.data().pagamentoAntecipado)
      erro("Este pedido não usa pagamento antecipado.");
    return d.data();
  }
  async function concluirCriacao(parteId, parte) {
    if (!pronto()) erro("A integração de pagamentos está indisponível.", 503);
    const criada = await pagbank.criar({
      id: parteId,
      centavos: parte.valorCentavos,
      numero: parte.numero,
      retorno: parte.retorno,
      expiraEm: parte.criadoEm + 30 * 60000,
      forma: parte.forma,
    });
    await db.runTransaction(async (t) => {
      const ref = doc("cobrancasOnline", parteId),
        atual = await t.get(ref);
      if (atual.exists && atual.data().status !== "paga")
        t.update(ref, { ...criada, status: "aguardando" });
    });
    return { ...parte, ...criada };
  }
  async function registrar(id, recebimento, parteId = null, dinheiroCentavos) {
    const soPlanejar = dinheiroCentavos !== undefined;
    recebimento ||= { id: "", valor: 0, forma: "Dinheiro", pagoEm: agora() };
    return db.runTransaction(async (t) => {
      const ref = doc("pedidos", id),
        pdoc = await t.get(ref);
      if (!pdoc.exists || !pdoc.data().pagamentoAntecipado) erro("Pedido indisponível.");
      const p = pdoc.data(),
        recebimentos = [...(p.recebimentosPedido || [])];
      const em = agora();
      const quitaBeneficios = recebimento.id === "beneficios_zero";
      if (quitaBeneficios && p.pagamentoConfirmado) return resumo(id, p);
      const reserva =
        dinheiroCentavos > 0 ||
        quitaBeneficios ||
        (recebimento.origem === "balcao" && p.onlineContaMesa)
          ? await prepararReservaMesa({ db, t, ref, pedido: p, em })
          : null;
      Object.assign(p, reserva?.patch);
      if (soPlanejar) {
        const saldo = cents(p.valorTotal) - recebimentos.reduce((s, r) => s + cents(r.valor), 0);
        if (
          p.cancelado ||
          p.pagamentoConfirmado ||
          !["online_dinheiro", "opcional"].includes(p.modoPagamento) ||
          p.cobrancaPendenteId ||
          !Number.isSafeInteger(dinheiroCentavos) ||
          dinheiroCentavos < 0 ||
          dinheiroCentavos > saldo
        )
          erro("Confira o saldo antes de escolher o pagamento em dinheiro.");
        if (p.enviadoCozinhaEmMs && dinheiroCentavos !== cents(p.valorDinheiroPrevisto || 0))
          erro("O pedido já foi enviado. Peça à loja para alterar a forma de recebimento.");
        p.valorDinheiroPrevisto = dinheiroCentavos / 100;
        p.aguardandoBalcao = dinheiroCentavos > 0;
      }
      const parteRef = parteId ? doc("cobrancasOnline", parteId) : null;
      const parte = parteRef ? await t.get(parteRef) : null;
      if (
        parteId &&
        (!parte.exists ||
          parte.data().pedidoId !== id ||
          parte.data().valorCentavos !== cents(recebimento.valor))
      )
        erro("Cobrança divergente.");
      const encerrarCobranca = parteId && p.cobrancaPendenteId === parteId;
      if (recebimentos.some((r) => r.id === recebimento.id)) {
        if (encerrarCobranca) t.update(ref, { cobrancaPendenteId: null });
        return resumo(id, p);
      }
      if (recebimento.origem === "balcao") {
        if (!p.aguardandoBalcao && !p.onlineContaMesa)
          erro("Este pedido não está aguardando o balcão.");
        if (p.cobrancaPendenteId)
          erro(
            "Há uma cobrança online em andamento. Confira o pagamento antes de receber no balcão.",
          );
      }
      if (p.cancelado && !parteId) erro("Este pedido foi cancelado.");
      const ja = recebimentos.reduce((s, r) => s + cents(r.valor), 0);
      const semCobranca =
        cents(p.valorTotal) === 0 && quitaBeneficios && cents(recebimento.valor) === 0;
      if (
        !semCobranca &&
        !soPlanejar &&
        (!Number.isSafeInteger(cents(recebimento.valor)) || cents(recebimento.valor) <= 0)
      )
        erro("Valor inválido.", 400);
      if (ja + cents(recebimento.valor) > cents(p.valorTotal) && !parteId)
        erro("O recebimento ultrapassa o saldo. Atualize o pedido.");
      const cr = p.comandaId ? doc("comandas", p.comandaId) : null;
      const comanda = cr ? await t.get(cr) : null;
      const filaRef = doc(
        "filaCozinha",
        `${cr ? "comandas" : "pedidos"}_${p.comandaId || id}_ativo`,
      );
      const fila = await t.get(filaRef);
      const r = ratearRecebimento(
        p,
        { ...recebimento, formas: [{ forma: recebimento.forma, valor: recebimento.valor }] },
        ja,
      );
      if (!semCobranca && !soPlanejar) recebimentos.push(r);
      const valorPago = (ja + cents(r.valor)) / 100;
      const quitado = cents(valorPago) >= cents(p.valorTotal);
      const dinheiroEntrega =
        p.tipo === "Entrega" &&
        p.modoPagamento === "online_dinheiro" &&
        cents(p.valorDinheiroPrevisto || 0) > 0 &&
        cents(valorPago) + cents(p.valorDinheiroPrevisto) >= cents(p.valorTotal);
      const liberar = (quitado || dinheiroEntrega) && !p.cancelado && !p.enviadoCozinhaEmMs;
      const patch = {
        ...reserva?.patch,
        ...(encerrarCobranca ? { cobrancaPendenteId: null } : {}),
        recebimentosPedido: recebimentos,
        valorPago,
        valorRecebido: valorPago,
        saldoPendente: Math.max(0, cents(p.valorTotal) - cents(valorPago)) / 100,
        pagamentoConfirmado: quitado,
        pagamentoConfirmadoEm: quitado ? r.pagoEm : null,
        pagamento: semCobranca
          ? "Benefícios"
          : [
              ...new Set([
                ...recebimentos.map((v) => v.forma),
                ...(!quitado && p.valorDinheiroPrevisto > 0 ? ["Dinheiro a receber"] : []),
              ]),
            ].join(" + "),
        aguardandoBalcao: quitado ? false : p.aguardandoBalcao === true,
        valorDinheiroPrevisto: p.valorDinheiroPrevisto || 0,
        valorADevolver: Math.max(0, cents(valorPago) - cents(p.valorTotal)) / 100,
        ...(quitado && p.fidelidadeReserva?.status === "reservado" && pedidoQr(p)
          ? { fidelidadeReserva: { ...p.fidelidadeReserva, status: "utilizado", atualizadoEm: em } }
          : {}),
        ...(p.cancelado ? { pagamentoRequerConferencia: true } : {}),
        ...(liberar
          ? {
              enviadoCozinhaEmMs: em,
              enviadoCozinhaEm: new Date(em).toISOString(),
              statusCozinha: "novo",
            }
          : {}),
      };
      patch.diasConsultaFinanceiro = diasIndiceFinanceiroUI({ ...p, ...patch });
      reserva?.salvar();
      t.update(ref, patch);
      if (cr && comanda.exists)
        t.update(cr, {
          diasConsultaFinanceiro: diasIndiceFinanceiroUI({
            ...comanda.data(),
            recebimentosPedido: recebimentos,
          }),
          pagamentos: recebimentos.map((v) => {
            const { forma, ...r } = v;
            return { ...r, valorPago: v.valor };
          }),
          valorPago,
          pagamentoConfirmado: quitado,
          valorDinheiroPrevisto: p.valorDinheiroPrevisto || 0,
          aguardandoBalcao: !quitado && p.aguardandoBalcao === true,
          ...camposBeneficiosComanda(p),
          valorTotal: p.valorTotal,
          ...(liberar ? { itensEnviadosCozinha: p.itens, enviadoCozinhaEmMs: em } : {}),
        });
      if (liberar && !fila.exists)
        t.set(filaRef, {
          origemColecao: cr ? "comandas" : "pedidos",
          origemId: p.comandaId || id,
          numero: p.numero,
          numeroDia: p.numeroDia,
          diaOperacional: p.diaOperacional,
          mesa: p.mesa || null,
          cliente: p.nome,
          itens: p.itens,
          status: "aguardando",
          criadoEmMs: em,
          confirmadoPor: quitado ? "Pagamento confirmado" : "Entrega · dinheiro a receber",
          dinheiroAReceber: quitado ? 0 : Math.max(0, cents(p.valorTotal) - cents(valorPago)) / 100,
        });
      if (parteRef) t.update(parteRef, { status: "paga", recebimentoId: r.id, confirmadoEm: em });
      return resumo(id, { ...p, ...patch });
    });
  }
  function camposBeneficiosComanda(p) {
    if (!p.beneficiosMesaReservados) return {};
    return {
      valorTotal: p.valorTotal,
      valorAntesDesconto: p.valorAntesDesconto,
      descontoCupom: p.descontoCupom,
      descontoFidelidade: p.descontoFidelidade,
      cupomDescontoCodigo: p.cupomDescontoCodigo,
    };
  }
  async function estadoPedido(id, p) {
    const parte = p.cobrancaPendenteId
      ? await doc("cobrancasOnline", p.cobrancaPendenteId).get()
      : null;
    const dadosParte = parte?.exists ? parte.data() : null;
    if (dadosParte?.status === "criando" && !dadosParte.url) {
      const criada = await concluirCriacao(p.cobrancaPendenteId, dadosParte);
      return {
        pedido: resumo(id, p),
        cobranca: {
          id: p.cobrancaPendenteId,
          url: criada.url,
          valor: criada.valorCentavos / 100,
        },
      };
    }
    return {
      pedido: resumo(id, p),
      ...(parte?.exists && dadosParte.url && !["paga", "substituida"].includes(dadosParte.status)
        ? {
            cobranca: {
              id: parte.id || p.cobrancaPendenteId,
              url: dadosParte.url,
              valor: dadosParte.valorCentavos / 100,
              forma: dadosParte.forma || null,
              trocando: dadosParte.status === "trocando",
            },
          }
        : {}),
    };
  }
  const recebimentoBeneficios = () => ({
    id: "beneficios_zero",
    valor: 0,
    forma: "Benefícios",
    pagoEm: agora(),
    confirmadoPor: "Sistema",
  });
  async function registrarOrdemPagBank(ordem, parteId, parte) {
    for (const c of ordem.charges || []) {
      if (c.status !== "PAID") continue;
      if (
        !/^CHAR_[A-Za-z0-9-]+$/.test(c.id || "") ||
        c.amount?.currency !== "BRL" ||
        c.amount?.value !== parte.valorCentavos ||
        c.amount?.summary?.paid !== parte.valorCentavos ||
        Number(c.amount?.summary?.refunded || 0) > 0
      )
        erro("O valor confirmado não corresponde à cobrança.");
      const forma = { PIX: "Pix", CREDIT_CARD: "Crédito", DEBIT_CARD: "Débito" }[
        c.payment_method?.type
      ];
      if (!forma) erro("Forma de pagamento não reconhecida.");
      if (parte.forma && parte.forma !== forma) erro("A forma paga não corresponde à cobrança.");
      const pagoEm = Date.parse(c.paid_at);
      if (!Number.isFinite(pagoEm)) erro("Data do pagamento inválida.");
      await registrar(
        parte.pedidoId,
        {
          id: c.id,
          valor: parte.valorCentavos / 100,
          forma,
          pagoEm,
          confirmadoPor: "PagBank",
          origem: "pagbank",
          ambiente: pagbank.ambiente,
        },
        parteId,
      );
    }
  }

  return {
    origem: pedidos.origem,
    async config() {
      return { disponivel: pronto(), ambiente: pagbank?.ambiente || "indisponivel" };
    },
    async configurar(d) {
      await funcionario(d, true);
      if (
        !d.modos ||
        !["site", "mesa"].every((c) =>
          ["normal", "opcional", "online_dinheiro", "somente_online"].includes(d.modos[c]),
        )
      )
        erro("Escolha os modos de pagamento.", 400);
      if (Object.values(d.modos).some((m) => m !== "normal") && !pronto())
        erro("Configure e homologue o PagBank antes de ativar pagamentos online.");
      for (const canal of ["site", "mesa"]) {
        if (d.modos[canal] !== "normal") continue;
        const pendentes = await db
          .collection("pedidos")
          .where("pagamentoAntecipado", "==", true)
          .where("pagamentoConfirmado", "==", false)
          .where("canalPagamento", "==", canal)
          .where("cancelado", "==", false)
          .limit(1)
          .get();
        if (!pendentes.empty)
          erro(
            "Há pedido aguardando pagamento neste canal. Quite ou cancele esse pedido antes de voltar ao modo normal.",
          );
      }
      await db.runTransaction(async (t) => {
        const r = doc("config", "loja"),
          s = await t.get(r);
        t.set(r, { ...(s.exists ? s.data() : {}), pagamentos: d.modos });
      });
      return { salvo: true };
    },
    async desocuparMesa(d) {
      const f = await funcionario(d);
      if (!idValido(d.mesaId)) erro("Mesa inválida.", 400);
      return db.runTransaction(async (t) => {
        const ref = doc("mesas", d.mesaId),
          ms = await t.get(ref);
        if (!ms.exists) erro("Mesa não encontrada.", 404);
        const mesa = ms.data();
        const abertas = await db
          .collection("comandas")
          .where("mesa", "==", mesa.numero)
          .where("status", "==", "Aberta")
          .get();
        const lidas = await Promise.all(abertas.docs.map((c) => t.get(doc("comandas", c.id))));
        for (const c of lidas) {
          if (
            c.data()?.status === "Aberta" &&
            (!c.data().pagamentoAntecipado || !c.data().pagamentoConfirmado)
          )
            erro("Há comanda pendente. Confira e quite os pedidos antes de desocupar a mesa.");
        }
        const em = agora();
        for (const c of lidas)
          if (c.data()?.status === "Aberta")
            t.update(doc("comandas", c.id), {
              status: "Fechada",
              fechadoEm: em,
              encerradaPor: f.nome,
            });
        t.update(ref, {
          ocupada: false,
          rodadaAutoatendimento: (mesa.rodadaAutoatendimento || 0) + 1,
          desocupadaEm: em,
          desocupadaPor: f.nome,
        });
        return { livre: true };
      });
    },
    async beneficiosMesa(d) {
      if (d.mesa == null || d.equipe) erro("Confira a visita da mesa.", 401);
      const id = await autorizar(d);
      const p = await db.runTransaction(async (t) => {
        const ref = doc("pedidos", id);
        const s = await t.get(ref);
        const p = s.data();
        if (!s.exists || !pedidoQr(p) || !p.pagamentoAntecipado || p.cancelado)
          erro("O pedido não está disponível para conferir benefícios.");
        const atual = p.beneficiosMesaCotados?.codigo ?? p.cupomDescontoCodigo ?? "";
        const codigo = d.codigoCupom === undefined ? atual : codigoMesa(d.codigoCupom);
        if (
          p.pagamentoConfirmado ||
          p.cobrancaPendenteId ||
          p.aguardandoBalcao ||
          p.beneficiosMesaReservados ||
          p.recebimentosPedido?.length
        ) {
          if (codigo !== atual) erro("Os benefícios deste pedido já foram definidos no pagamento.");
          return p;
        }
        if (!codigo && !p.clienteId && !p.beneficiosMesaCotados) return p;
        const { cotacao } = await conferirBeneficiosMesa({ db, t, pedido: p, codigo, em: agora() });
        if (beneficiosIguais(p.beneficiosMesaCotados, cotacao)) return p;
        const beneficiosMesaCotados =
          cotacao.descontoCupom || cotacao.descontoFidelidade ? cotacao : null;
        if (beneficiosMesaCotados || p.beneficiosMesaCotados)
          t.update(ref, { beneficiosMesaCotados });
        return { ...p, beneficiosMesaCotados };
      });
      return estadoPedido(id, p);
    },
    async quitarBeneficios(d) {
      if (d.mesa == null || d.equipe) erro("Confira a visita da mesa.", 401);
      const id = await autorizar(d);
      return { pedido: await registrar(id, recebimentoBeneficios()) };
    },
    async liberarBeneficiosMesa(d) {
      if (d.mesa == null || d.equipe) erro("Confira a visita da mesa.", 401);
      const id = await autorizar(d);
      return db.runTransaction(async (t) => {
        const ref = doc("pedidos", id);
        const s = await t.get(ref);
        const p = s.data();
        if (!s.exists || !pedidoQr(p) || p.cancelado) erro("Pedido indisponível.");
        if (p.pagamentoConfirmado || p.cobrancaPendenteId || p.recebimentosPedido?.length)
          erro("Este pedido tem uma cobrança ou pagamento. Peça à equipe para conferir.");
        const cr = p.comandaId ? doc("comandas", p.comandaId) : null;
        const [liberacao, c] = await Promise.all([
          prepararLiberacaoMesa({ db, t, ref, pedido: p }),
          cr ? t.get(cr) : null,
        ]);
        const patch = { ...liberacao.patch, aguardandoBalcao: false, valorDinheiroPrevisto: 0 };
        liberacao.salvar();
        t.update(ref, patch);
        if (c?.exists) {
          const {
            valorTotal,
            valorAntesDesconto,
            descontoCupom,
            descontoFidelidade,
            cupomDescontoCodigo,
          } = liberacao.patch;
          t.update(cr, {
            aguardandoBalcao: false,
            valorDinheiroPrevisto: 0,
            ...(p.beneficiosMesaReservados
              ? {
                  valorTotal,
                  valorAntesDesconto,
                  descontoCupom,
                  descontoFidelidade,
                  cupomDescontoCodigo,
                }
              : {}),
          });
        }
        return { pedido: resumo(id, { ...p, ...patch }) };
      });
    },
    async estado(d) {
      const id = await autorizar(d),
        p = await lerPedido(id);
      if (cents(p.valorTotal) === 0 && !p.pagamentoConfirmado && !p.cancelado && !pedidoQr(p))
        return { pedido: await registrar(id, recebimentoBeneficios()) };
      return estadoPedido(id, p);
    },
    async balcao(d) {
      const id = await autorizar(d);
      if (d.valor !== undefined) {
        return { pedido: await registrar(id, null, null, cents(d.valor)) };
      }
      const atual = await lerPedido(id);
      if (pedidoQr(atual) && atual.beneficiosMesaCotados)
        return { pedido: await registrar(id, null, null, atual.beneficiosMesaCotados.total) };
      if (atual.tipo === "Entrega" && atual.modoPagamento === "online_dinheiro") {
        const saldo =
          cents(atual.valorTotal) -
          (atual.recebimentosPedido || []).reduce((s, r) => s + cents(r.valor), 0);
        return { pedido: await registrar(id, null, null, saldo) };
      }
      await db.runTransaction(async (t) => {
        const ref = doc("pedidos", id),
          s = await t.get(ref),
          p = s.data();
        if (
          !s.exists ||
          !p.pagamentoAntecipado ||
          !["online_dinheiro", "opcional"].includes(p.modoPagamento) ||
          p.cancelado ||
          p.pagamentoConfirmado
        )
          erro("Este pedido não está disponível para pagamento no balcão.");
        if (p.cobrancaPendenteId)
          erro(
            "Há um pagamento online em andamento. Conclua ou aguarde a expiração antes de mudar para o balcão.",
          );
        t.update(ref, { aguardandoBalcao: true });
      });
      return { pedido: resumo(id, await lerPedido(id)) };
    },
    async pendentes(d) {
      await funcionario(d);
      const cfg = (await doc("config", "loja").get()).data() || {};
      if (!["site", "mesa"].some((c) => modoPagamentoLojaUI(cfg, c) !== "normal"))
        return { pedidos: [] };
      const s = await db
        .collection("pedidos")
        .where("aguardandoBalcao", "==", true)
        .limit(100)
        .get();
      return {
        pedidos: s.docs
          .filter((d) => !d.data().pagamentoConfirmado && !d.data().cancelado)
          .map((d) => resumo(d.id, d.data())),
      };
    },
    async confirmarBalcao(d) {
      const f = await funcionario(d);
      if (
        !idValido(d.pedidoId) ||
        !/^[a-f0-9]{32,64}$/.test(d.chaveRecebimento || "") ||
        !["Dinheiro", "Pix", "Débito", "Crédito"].includes(d.forma)
      )
        erro("Confira o recebimento.", 400);
      return {
        pedido: await registrar(d.pedidoId, {
          id: "balcao_" + d.chaveRecebimento,
          valor: Number(d.valor),
          forma: d.forma,
          pagoEm: agora(),
          confirmadoPor: f.nome,
          confirmadoUid: f.id,
          origem: "balcao",
        }),
      };
    },
    async trocarCobranca(d) {
      const id = await autorizar(d),
        ref = doc("pedidos", id);
      const p = await lerPedido(id);
      if (!p.cobrancaPendenteId) return { trocada: true };
      const parteId = p.cobrancaPendenteId,
        parteRef = doc("cobrancasOnline", parteId);
      let parte = (await parteRef.get()).data();
      if (!parte?.checkoutId) parte = await concluirCriacao(parteId, parte);
      if (typeof pagbank.prepararTroca !== "function")
        erro("A troca de pagamento ainda não está disponível.");
      await db.runTransaction(async (t) => {
        const s = await t.get(parteRef);
        if (!["paga", "substituida"].includes(s.data()?.status))
          t.update(parteRef, { status: "trocando" });
      });
      const encerramento = await pagbank.prepararTroca(parte.checkoutId);
      if (encerramento?.encerrada !== true) erro("Aguarde a confirmação do banco antes de trocar.");
      await db.runTransaction(async (t) => {
        const [ps, cs] = await Promise.all([t.get(ref), t.get(parteRef)]);
        if (cs.data()?.status === "paga" || ps.data()?.cobrancaPendenteId !== parteId) return;
        t.update(parteRef, { status: "substituida", substituidaEm: agora() });
        t.update(ref, { cobrancaPendenteId: null });
      });
      return { trocada: true };
    },
    async criarCobranca(d) {
      if (!pronto()) erro("Os pagamentos online ainda estão em configuração.", 503);
      const id = await autorizar(d),
        ref = doc("pedidos", id);
      const valor = cents(d.valor);
      if (d.forma && !(pagbank.formasDisponiveis || ["Pix", "Crédito"]).includes(d.forma))
        erro("Esta forma de pagamento online está indisponível.", 400);
      if (!Number.isSafeInteger(valor) || valor <= 0 || valor > 10000000)
        erro("Informe um valor válido.", 400);
      if (!/^[a-f0-9]{32,64}$/.test(d.chaveCobranca || ""))
        erro("Confirmação de cobrança inválida.", 400);
      const parteId = "pg_" + hash(id + "|" + d.chaveCobranca).slice(0, 48),
        parteRef = doc("cobrancasOnline", parteId);
      const parte = await db.runTransaction(async (t) => {
        const [ps, cs] = await Promise.all([t.get(ref), t.get(parteRef)]),
          p = ps.data();
        if (!ps.exists || !p.pagamentoAntecipado || p.cancelado || p.pagamentoConfirmado)
          erro("Este pedido não pode receber uma nova cobrança.");
        if (cs.exists) {
          if (["substituida", "trocando"].includes(cs.data().status))
            erro("Esta cobrança foi encerrada. Escolha a forma novamente.");
          if (cs.data().valorCentavos !== valor)
            erro("Esta confirmação já foi usada com outro valor.");
          if ((cs.data().forma || null) !== (d.forma || null))
            erro("A forma desta cobrança já foi definida.");
          return cs.data();
        }
        if (p.cobrancaPendenteId)
          erro(
            "Já existe uma cobrança em andamento. Use o link disponível ou aguarde a confirmação.",
          );
        const reserva = await prepararReservaMesa({ db, t, ref, pedido: p, em: agora() });
        Object.assign(p, reserva.patch);
        const cr = p.beneficiosMesaReservados && p.comandaId ? doc("comandas", p.comandaId) : null;
        const c = Object.keys(reserva.patch).length && cr ? await t.get(cr) : null;
        const saldo =
          cents(p.valorTotal) -
          (p.recebimentosPedido || []).reduce((s, r) => s + cents(r.valor), 0);
        if (valor > saldo - cents(p.valorDinheiroPrevisto || 0))
          erro("O valor ultrapassa o saldo online. Confira a parte em dinheiro.");
        const nova = {
          pedidoId: id,
          valorCentavos: valor,
          numero: p.numeroDia || p.numero,
          status: "criando",
          ...(d.forma ? { forma: d.forma } : {}),
          criadoEm: agora(),
          retorno: p.mesa ? "/autoatendimento.html?mesa=" + p.mesa : "/index.html",
        };
        reserva.salvar();
        t.set(parteRef, nova);
        t.update(ref, { ...reserva.patch, cobrancaPendenteId: parteId });
        if (c?.exists) t.update(cr, camposBeneficiosComanda(p));
        return nova;
      });
      if (parte.status === "paga") return { pedido: resumo(id, await lerPedido(id)) };
      if (parte.url) return { cobranca: { id: parteId, url: parte.url, valor: valor / 100 } };
      const criada = await concluirCriacao(parteId, parte);
      return { cobranca: { id: parteId, url: criada.url, valor: valor / 100 } };
    },
    // O aviso de teste só indica qual checkout consultar. Nenhum pagamento vem do aviso.
    async reconciliarCheckoutSandbox({ parteId, ordemId }) {
      if (!pronto() || pagbank.ambiente !== "sandbox")
        erro("Reconciliação disponível apenas no Sandbox.", 403);
      if (
        !/^pg_[a-f0-9]{48}$/.test(parteId || "") ||
        !/^ORDE_[A-Za-z0-9-]{1,100}$/.test(ordemId || "")
      )
        erro("Referência de pagamento inválida.", 400);
      const parte = (await doc("cobrancasOnline", parteId).get()).data();
      if (!parte) return { recebido: true };
      if (!parte.checkoutId) erro("Aguarde o vínculo com o checkout.", 503);
      const checkout = await pagbank.consultarCheckout(parte.checkoutId);
      if (
        checkout.id !== parte.checkoutId ||
        checkout.reference_id !== parteId ||
        !Array.isArray(checkout.orders) ||
        !checkout.orders.some((pedido) => pedido.id === ordemId)
      )
        erro("O pedido não pertence ao checkout registrado.", 409);
      const ordem = await pagbank.consultarPedido(ordemId);
      if (ordem.id !== ordemId || ordem.reference_id !== parteId)
        erro("Referência de pagamento inválida.", 400);
      await registrarOrdemPagBank(ordem, parteId, parte);
      return { recebido: true };
    },
    async notificar({ raw, assinatura }) {
      if (!pronto() || !pagbank.verificarAssinatura(raw, assinatura))
        erro("Notificação não autenticada.", 401);
      const entrada = JSON.parse(raw);
      if (!/^ORDE_/.test(entrada.id || "")) return { recebido: true };
      const ordem = await pagbank.consultarPedido(entrada.id);
      if (ordem.id !== entrada.id || !/^pg_[a-f0-9]{48}$/.test(ordem.reference_id || ""))
        erro("Referência de pagamento inválida.", 400);
      const parteId = ordem.reference_id,
        parteDoc = await doc("cobrancasOnline", parteId).get();
      if (!parteDoc.exists) erro("Cobrança não encontrada.", 404);
      const parte = parteDoc.data();
      await registrarOrdemPagBank(ordem, parteId, parte);
      return { recebido: true };
    },
  };
}
module.exports = { criarServicoPagamentosOnline };
