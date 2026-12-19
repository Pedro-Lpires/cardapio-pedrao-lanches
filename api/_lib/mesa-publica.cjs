const crypto = require("node:crypto");
const { diasIndiceFinanceiroUI } = require("../../js/financeiro-indice.js");
const {
  estadoCanalLojaUI,
  modoPagamentoLojaUI,
  precosNoiteLojaUI,
  turnosCardapioLojaUI,
} = require("../../js/loja-regras.js");
const { ErroRecuperacao } = require("./recuperacao-acesso.cjs");
const { diaPedido } = require("./pedido-publico.cjs");
const { recebimentosRevisados } = require("./pedido-revisao.cjs");
const hash = (v) => crypto.createHash("sha256").update(v).digest("hex");
const centavos = (v) => Math.round(Number(v || 0) * 100);
const anteciparMesa = (modo) => ["online_dinheiro", "somente_online"].includes(modo);

function resumirPedidoMesa(id, p) {
  return {
    id,
    numero: p.numeroDia ?? p.numero ?? null,
    itens: (p.itens || []).map(({ nome, quantidade, qtd, subtotal }) => ({
      nome,
      quantidade: quantidade || qtd || 1,
      subtotal: subtotal || 0,
    })),
    valorTotal: centavos(p.valorTotal) / 100,
    valorPago: centavos(p.valorPago) / 100,
    saldoPendente: Math.max(0, centavos(p.valorTotal) - centavos(p.valorPago)) / 100,
    pagamentoConfirmado: p.pagamentoConfirmado === true,
    enviadoCozinhaEmMs: p.enviadoCozinhaEmMs || null,
    aguardandoBalcao: p.aguardandoBalcao === true,
    onlineContaMesa: p.onlineContaMesa === true,
  };
}
function criarServicoMesaPublica({
  db,
  auth,
  pedidos,
  consumirTentativa,
  onlinePronto = () => true,
  agora = Date.now,
}) {
  const numero = (v) => {
    if (!Number.isInteger(v) || v < 1 || v > 20)
      throw new ErroRecuperacao(400, "Escaneie o QR Code de uma das mesas.");
    return v;
  };
  function credencial(d) {
    numero(d.mesa);
    if (typeof d.segredo !== "string" || !/^[a-f0-9]{64}$/.test(d.segredo))
      throw new ErroRecuperacao(401, "Escaneie o QR Code para iniciar seu atendimento.");
    return { id: "v_" + hash(d.mesa + "|" + d.segredo).slice(0, 40), hash: hash(d.segredo) };
  }
  async function limitar(d) {
    await consumirTentativa({ origemRede: d.origemRede, em: agora() });
  }
  async function mesaRef(n, comDocumento = false) {
    const encontrados = await db
      .collection("mesas")
      .where("numero", "==", numero(n))
      .limit(2)
      .get();
    if (encontrados.docs.length > 1)
      throw new ErroRecuperacao(409, "A mesa precisa ser conferida pelo atendente.");
    const documento = encontrados.docs[0];
    const ref = documento?.ref || db.collection("mesas").doc("mesa-" + n);
    return comDocumento ? { ref, documento } : ref;
  }
  async function lerVisita(t, d) {
    const c = credencial(d),
      sr = db.collection("sessoesMesa").doc(c.id),
      ar = db.collection("authVisitasMesa").doc(c.id);
    const [s, a] = await Promise.all([t.get(sr), t.get(ar)]);
    if (!s.exists || !a.exists) return null;
    if (a.data().segredoHash !== c.hash || s.data().mesaNumero !== d.mesa)
      throw new ErroRecuperacao(403, "Esta visita pertence a outra mesa.");
    const sessao = { ...s.data(), id: c.id },
      mr = db.collection("mesas").doc(sessao.mesaId);
    const cr = sessao.comandaId ? db.collection("comandas").doc(sessao.comandaId) : null;
    const [m, comanda] = await Promise.all([t.get(mr), cr ? t.get(cr) : null]);
    const rascunhoExpirado =
      !sessao.pedidoEnviado && diaPedido(sessao.criadoEmMs) !== diaPedido(agora());
    const encerrada =
      sessao.status !== "ativa" ||
      !m.exists ||
      (sessao.pedidoEnviado
        ? !comanda?.exists ||
          comanda.data().status !== "Aberta" ||
          comanda.data().sessaoAutoatendimentoId !== c.id ||
          m.data().ocupada !== true
        : rascunhoExpirado ||
          (sessao.rodadaAutoatendimento ?? 0) !== (m.data().rodadaAutoatendimento ?? 0));
    return {
      sessao,
      sr,
      mr,
      cr,
      mesa: m.data(),
      comanda: comanda?.data(),
      encerrada,
      rascunhoExpirado,
    };
  }
  async function resposta(v, assinar = true) {
    if (!v) return { sessao: null };
    if (v.encerrada)
      return { sessaoEncerrada: true, ...(v.rascunhoExpirado ? { rascunhoExpirado: true } : {}) };
    const uid = v.sessao.visitaAuthUid;
    const { chavesEnvioMesa, pedidosAnterioresMesa = [], ...sessao } = v.sessao;
    const pedidosMesa = v.comanda
      ? [...pedidosAnterioresMesa, resumirPedidoMesa(sessao.pedidoId, v.comanda)]
      : pedidosAnterioresMesa;
    return {
      sessao: {
        ...sessao,
        modoPagamento: sessao.modoPagamento || "normal",
        pedidosMesa,
        saldoMesa: pedidosMesa.reduce((s, p) => s + centavos(p.saldoPendente), 0) / 100,
        totalPagoMesa: pedidosMesa.reduce((s, p) => s + centavos(p.valorPago), 0) / 100,
      },
      ...(assinar && v.sessao.pedidoEnviado
        ? {
            visitaUid: uid,
            token: await auth.createCustomToken(uid, {
              visitaMesa: true,
              sessaoMesaId: v.sessao.id,
              mesaId: v.sessao.mesaId,
            }),
          }
        : {}),
    };
  }
  async function estado(d, conferirLimite = true) {
    if (conferirLimite) await limitar(d);
    const [{ ref, documento }, loja] = await Promise.all([
      mesaRef(d.mesa, true),
      db.collection("config").doc("loja").get(),
    ]);
    const doc = documento || (await ref.get());
    const config = loja.data() || {};
    const modo = modoPagamentoLojaUI(config, "mesa");
    const precos = precosNoiteLojaUI(config, agora()).produtos;
    const turnosCardapio = turnosCardapioLojaUI(config, agora());
    return {
      mesa: { id: ref.id, numero: d.mesa, ocupada: doc.exists && doc.data().ocupada === true },
      aceitaPedidos: estadoCanalLojaUI(config, "mesa", agora()).aberta,
      ...(config.versaoCatalogo ? { versaoCatalogo: config.versaoCatalogo } : {}),
      ...(precos ? { precosProdutos: precos } : {}),
      ...(turnosCardapio.length ? { turnosCardapio } : {}),
      ...(modo !== "normal" ? { modoPagamento: modo } : {}),
      ...(anteciparMesa(modo) ? { pagamentoAntecipado: true } : {}),
    };
  }
  async function retomar(d, conferirLimite = true) {
    if (conferirLimite) await limitar(d);
    const v = await db.runTransaction(async (t) => {
      const v = await lerVisita(t, d);
      if (v?.encerrada && v.sessao.status === "ativa")
        t.update(v.sr, { status: "encerrada", encerradaEmMs: agora() });
      return v;
    });
    return resposta(v);
  }
  async function abrir(d) {
    await limitar(d);
    const [mesa, visita] = await Promise.all([
      estado(d, false),
      d.segredo ? retomar(d, false) : Promise.resolve({ sessao: null }),
    ]);
    return { ...mesa, ...visita };
  }
  async function minhaMesa(d) {
    await limitar(d);
    const visita = await db.runTransaction((t) => lerVisita(t, d));
    return resposta(visita, false);
  }
  async function prepararConta(d) {
    if (!onlinePronto())
      throw new ErroRecuperacao(
        503,
        "O pagamento online está indisponível. Peça a conta ao atendente.",
      );
    await limitar(d);
    const v = await db.runTransaction(async (t) => {
      const visita = await lerVisita(t, d);
      if (!visita || visita.encerrada || !visita.cr || !visita.sessao.pedidoId)
        throw new ErroRecuperacao(410, "Confira o atendimento desta mesa.");
      const ref = db.collection("pedidos").doc(visita.sessao.pedidoId);
      const doc = await t.get(ref);
      const pedido = doc.data();
      if (
        !doc.exists ||
        pedido.cancelado ||
        pedido.modoPagamento !== "opcional" ||
        pedido.pagamentoConfirmado
      )
        throw new ErroRecuperacao(409, "Esta comanda não está disponível para pagar online.");
      if (pedido.onlineContaMesa) return visita;
      if (
        !pedido.enviadoCozinhaEmMs ||
        visita.comanda.pagamentoAntecipado ||
        centavos(visita.comanda.valorPago) ||
        visita.comanda.pagamentos?.length ||
        centavos(pedido.valorPago) ||
        pedido.recebimentosPedido?.length ||
        centavos(pedido.valorTotal) !== centavos(visita.comanda.valorTotal)
      )
        throw new ErroRecuperacao(
          409,
          "Peça ao atendente para concluir o pagamento desta comanda.",
        );
      const patch = {
        onlineContaMesa: true,
        pagamentoAntecipado: true,
        modoPagamento: "opcional",
        pagamentoConfirmado: false,
      };
      t.update(ref, { ...patch, canalPagamento: "mesa", recebimentosPedido: [] });
      t.update(visita.cr, patch);
      return { ...visita, comanda: { ...visita.comanda, ...patch } };
    });
    return resposta(v, false);
  }
  async function iniciar(d) {
    await limitar(d);
    const c = credencial(d);
    const [ref, cliente] = await Promise.all([
      mesaRef(d.mesa),
      d.authorization ? pedidos.clienteParaMesa(d) : null,
    ]);
    const nome = String(cliente?.nome || d.nome || "").trim();
    if (!/^[\p{L}\p{M}\p{N} .'-]{2,100}$/u.test(nome))
      throw new ErroRecuperacao(400, "Informe como podemos te chamar.");
    const v = await db.runTransaction(async (t) => {
      const anterior = await lerVisita(t, d);
      if (anterior) return anterior;
      const [m, loja] = await Promise.all([t.get(ref), t.get(db.collection("config").doc("loja"))]);
      if (!estadoCanalLojaUI(loja.exists ? loja.data() : {}, "mesa", agora()).aberta)
        throw new ErroRecuperacao(409, "Estamos fechados para novos pedidos.");
      const modo = modoPagamentoLojaUI(loja.exists ? loja.data() : {}, "mesa");
      if (m.exists && m.data().ocupada === true && modo === "normal")
        throw new ErroRecuperacao(409, "Esta mesa já está em atendimento. Chame o atendente.");
      const em = agora(),
        sessao = {
          mesaId: ref.id,
          mesaNumero: d.mesa,
          nome,
          nomeTemporario: nome,
          status: "ativa",
          pedidoEnviado: false,
          rodadaAutoatendimento: m.data()?.rodadaAutoatendimento ?? 0,
          comandaId: null,
          clienteId: cliente?.telefone || null,
          clienteAuthUid: cliente?.authUid || null,
          clienteLogado: !!cliente,
          clienteNome: cliente?.nome || null,
          clienteAvatar: cliente?.avatar || null,
          criadoEmMs: em,
          criadoEm: new Date(em).toISOString(),
          visitaAuthUid: "visita_" + hash(c.id + c.hash).slice(0, 40),
          sessaoProtegida: 1,
          ...(modo !== "normal" ? { modoPagamento: modo } : {}),
          ...(anteciparMesa(modo) ? { pagamentoAntecipado: true } : {}),
        };
      if (!m.exists) t.set(ref, { numero: d.mesa, ocupada: false });
      t.set(db.collection("sessoesMesa").doc(c.id), sessao);
      t.set(db.collection("authVisitasMesa").doc(c.id), {
        segredoHash: c.hash,
        mesaId: ref.id,
        criadoEmMs: em,
      });
      return { sessao: { ...sessao, id: c.id } };
    });
    return resposta(v);
  }
  async function enviar(d, revisar = false) {
    await limitar(d);
    credencial(d);
    const chave = d.chaveEnvio;
    if (chave != null && (typeof chave !== "string" || !/^[a-f0-9]{24,64}$/.test(chave)))
      throw new ErroRecuperacao(400, "Identificador do envio inválido.");
    const [cliente, preparar] = await Promise.all([
      d.authorization ? pedidos.clienteParaMesa(d) : null,
      pedidos.prepararItens(d.itens),
    ]);
    const dia = diaPedido(agora());
    const lojaRef = db.collection("config").doc("loja");
    const v = await db.runTransaction(async (t) => {
      const [v, loja] = await Promise.all([lerVisita(t, d), t.get(lojaRef)]);
      if (!v || v.encerrada)
        throw new ErroRecuperacao(
          410,
          "Este atendimento foi encerrado. Escaneie o QR Code novamente.",
        );
      const chaves = v.sessao.chavesEnvioMesa || [];
      if (!revisar && (chaves.includes(chave) || (v.sessao.pedidoEnviado && !chave))) return v;
      if (v.sessao.clienteAuthUid && v.sessao.clienteAuthUid !== cliente?.authUid)
        throw new ErroRecuperacao(401, "Entre novamente na sua conta antes de enviar o pedido.");
      if (revisar) {
        const pr = db.collection("pedidos").doc(v.sessao.pedidoId || "invalido"),
          ps = await t.get(pr),
          p = ps.data();
        if (
          !ps.exists ||
          !p.pagamentoAntecipado ||
          p.cancelado ||
          p.enviadoCozinhaEmMs ||
          p.pagamentoConfirmado
        )
          throw new ErroRecuperacao(
            409,
            "Este pedido já foi enviado à cozinha. Use Pedir novamente.",
          );
        if (p.cobrancaPendenteId || p.beneficiosMesaReservados)
          throw new ErroRecuperacao(
            409,
            "Encerre a cobrança anterior antes de atualizar os itens.",
          );
        const itens = await preparar(t, loja.data() || {}, p.dataMs || agora(), p.itens),
          valorTotal = itens.reduce((s, i) => s + Math.round(i.subtotal * 100), 0) / 100;
        const recebido =
          (p.recebimentosPedido || []).reduce((s, r) => s + Math.round(r.valor * 100), 0) / 100;
        if (Math.round(Number(d.valorTotalEsperado) * 100) !== Math.round(valorTotal * 100))
          throw new ErroRecuperacao(409, "Um preço mudou. Confira os itens novamente.");
        if (recebido > 0 && valorTotal <= recebido)
          throw new ErroRecuperacao(
            409,
            "Este pedido já tem valores pagos. Para reduzir até esse valor, chame o atendente.",
          );
        const recebimentosPedido = recebimentosRevisados(
          { ...p, itens, valorTotal },
          p.recebimentosPedido,
        );
        const patch = {
          itens,
          valorTotal,
          valorAntesDesconto: valorTotal,
          recebimentosPedido,
          valorPago: recebido,
          valorRecebido: recebido,
          saldoPendente: Math.max(0, valorTotal - recebido),
          valorDinheiroPrevisto: 0,
          aguardandoBalcao: false,
          atualizadoEmMs: agora(),
          revisaoPedido: Number(p.revisaoPedido || 0) + 1,
          beneficiosMesaCotados: null,
          descontoCupom: 0,
          descontoFidelidade: 0,
          cupomDescontoCodigo: "",
        };
        t.update(pr, patch);
        t.update(v.cr, {
          ...patch,
          pagamentos: recebimentosPedido.map(({ forma, ...r }) => ({ ...r, valorPago: r.valor })),
        });
        return { ...v, comanda: { ...v.comanda, ...patch } };
      }
      const modo = v.sessao.pedidoEnviado
        ? v.sessao.modoPagamento || "normal"
        : modoPagamentoLojaUI(loja.exists ? loja.data() : {}, "mesa");
      const antecipado = anteciparMesa(modo);
      if (!estadoCanalLojaUI(loja.exists ? loja.data() : {}, "mesa", agora()).aberta)
        throw new ErroRecuperacao(409, "Estamos fechados para novos pedidos.");
      // Visitas abertas antes da atualização não registraram a rodada da mesa.
      if (v.mesa.ocupada === true && v.sessao.rodadaAutoatendimento == null)
        throw new ErroRecuperacao(
          409,
          "A mesa entrou em atendimento. Chame o atendente antes de enviar.",
        );

      if (chaves.length >= 24)
        throw new ErroRecuperacao(409, "Peça ajuda ao atendente para continuar nesta mesa.");
      const atualRef = v.sessao.pedidoId ? db.collection("pedidos").doc(v.sessao.pedidoId) : null;
      const atual = atualRef ? (await t.get(atualRef)).data() : null;
      if (v.sessao.pedidoEnviado && (!atual || atual.cancelado))
        throw new ErroRecuperacao(409, "Este pedido não está disponível. Chame o atendente.");
      const quitado = atual?.pagamentoConfirmado === true;
      if (atual && !quitado && atual.pagamentoAntecipado)
        throw new ErroRecuperacao(409, "Conclua o pagamento atual antes de enviar outro pedido.");
      const contador =
        !atual || quitado ? db.collection("config").doc("contadorPedidos_" + dia) : null;
      const [itens, cd] = await Promise.all([
        preparar(t, loja.data() || {}),
        contador ? t.get(contador) : null,
      ]);
      const valorTotal = itens.reduce((s, i) => s + centavos(i.subtotal), 0) / 100;
      if (
        !Number.isFinite(d.valorTotalEsperado) ||
        centavos(d.valorTotalEsperado) !== centavos(valorTotal)
      )
        throw new ErroRecuperacao(
          409,
          "Um preço mudou. Reabra os itens do carrinho antes de enviar.",
        );
      const em = agora();
      if (atual && !quitado) {
        const todos = [...(v.comanda.itens || []), ...itens];
        if (todos.length > 120)
          throw new ErroRecuperacao(409, "A comanda está cheia. Peça ajuda ao atendente.");
        const lote = db
          .collection("filaCozinha")
          .doc(v.cr.id + "_lote_" + hash(chave).slice(0, 24));
        const totalComanda = (centavos(v.comanda.valorTotal) + centavos(valorTotal)) / 100;
        const patchComanda = {
          itens: todos,
          itensEnviadosCozinha: [...(v.comanda.itensEnviadosCozinha || []), ...itens],
          valorTotal: totalComanda,
          atualizadoEmMs: em,
        };
        const sessaoPatch = { chavesEnvioMesa: [...chaves, chave], atualizadoEmMs: em };
        const loteNovo = {
          origemColecao: "comandas",
          origemId: v.cr.id,
          numero: atual.numero,
          numeroDia: atual.numeroDia,
          diaOperacional: dia,
          mesa: d.mesa,
          cliente: v.sessao.nome,
          itens,
          status: "aguardando",
          criadoEmMs: em,
          confirmadoPor: "Autoatendimento",
        };
        t.update(v.cr, patchComanda);
        t.update(atualRef, {
          itens: todos,
          valorTotal: totalComanda,
          valorAntesDesconto: totalComanda,
          statusCozinha: "novo",
          atualizadoEmMs: em,
        });
        t.update(v.sr, sessaoPatch);
        t.set(lote, loteNovo);
        return {
          ...v,
          comanda: { ...atual, ...v.comanda, ...patchComanda },
          sessao: { ...v.sessao, ...sessaoPatch },
        };
      }
      const ultimo = cd.exists ? cd.data().ultimoNumero : await pedidos.numeracaoInicialMesa(dia);
      if (!Number.isSafeInteger(ultimo) || ultimo < 0) throw Error("Confira a numeração.");
      const numero = ultimo + 1;
      const data = new Date(em).toISOString();
      const comandaId = "auto_" + v.sessao.id + (quitado ? "_" + hash(chave).slice(0, 24) : ""),
        pedidoId = comandaId;
      const vinculo = {
        diasConsultaFinanceiro: diasIndiceFinanceiroUI({ criadoEmMs: em }),
        clienteId: v.sessao.clienteId,
        clienteAuthUid: v.sessao.clienteAuthUid,
        clienteLogado: v.sessao.clienteLogado,
      };
      const comandaNova = {
        ...vinculo,
        cliente: v.sessao.nome,
        mesa: d.mesa,
        mesaId: v.sessao.mesaId,
        status: "Aberta",
        origem: "autoatendimento",
        sessaoAutoatendimentoId: v.sessao.id,
        pedidoOrigemId: pedidoId,
        atendenteId: null,
        atendenteNome: "Autoatendimento",
        itens,
        itensEnviadosCozinha: antecipado ? [] : itens,
        valorTotal,
        valorPago: 0,
        ...(antecipado
          ? { pagamentoAntecipado: true, modoPagamento: modo, pagamentoConfirmado: false }
          : {}),
        criadoEm: em,
        criadoEmIso: data,
        numero,
        modoPagamento: modo,
        enviadoCozinhaEmMs: antecipado ? null : em,
      };
      t.set(db.collection("comandas").doc(comandaId), comandaNova);
      t.set(db.collection("pedidos").doc(pedidoId), {
        ...vinculo,
        id: pedidoId,
        numero,
        numeroDia: numero,
        diaOperacional: dia,
        nome: v.sessao.nome,
        telefone: "",
        telefoneLimpo: "",
        tipo: "Local",
        mesa: d.mesa,
        mesaId: v.sessao.mesaId,
        comandaId,
        sessaoAutoatendimentoId: v.sessao.id,
        origem: "autoatendimento",
        itens,
        valorTotal,
        valorAntesDesconto: valorTotal,
        taxaEntrega: 0,
        descontoFidelidade: 0,
        descontoCupom: 0,
        cupomDescontoCodigo: "",
        pagamento: "Pendente",
        cancelado: false,
        data,
        dataMs: em,
        statusCozinha: antecipado ? "aguardando_pagamento" : "novo",
        modoPagamento: modo,
        ...(antecipado
          ? {
              pagamentoAntecipado: true,
              canalPagamento: "mesa",
              modoPagamento: modo,
              pagamentoConfirmado: false,
              recebimentosPedido: [],
              aguardandoBalcao: false,
            }
          : { enviadoCozinhaEm: data, enviadoCozinhaEmMs: em }),
      });
      if (!antecipado)
        t.set(db.collection("filaCozinha").doc(comandaId), {
          origemColecao: "comandas",
          origemId: comandaId,
          numero,
          numeroDia: numero,
          diaOperacional: dia,
          mesa: d.mesa,
          cliente: v.sessao.nome,
          itens,
          status: "aguardando",
          criadoEmMs: em,
          confirmadoPor: "Autoatendimento",
        });
      t.set(contador, { ultimoNumero: numero });
      t.update(v.mr, { ocupada: true, ultimaComandaAbertaId: comandaId });
      const patch = {
        pedidoEnviado: true,
        pagamentoAntecipado: antecipado,
        modoPagamento: modo,
        ...(chave ? { chavesEnvioMesa: [...chaves, chave] } : {}),
        ...(quitado
          ? {
              pedidosAnterioresMesa: [
                ...(v.sessao.pedidosAnterioresMesa || []),
                resumirPedidoMesa(atualRef.id, atual),
              ],
            }
          : {}),
        comandaId,
        pedidoId,
        atualizadoEm: data,
        atualizadoEmMs: em,
      };
      t.update(v.sr, patch);
      return { ...v, comanda: comandaNova, sessao: { ...v.sessao, ...patch } };
    });
    return resposta(v);
  }
  async function vincular(d) {
    await limitar(d);
    const cliente = d.sair === true ? null : (await pedidos.perfil(d)).cliente;
    const v = await db.runTransaction(async (t) => {
      const v = await lerVisita(t, d);
      if (!v || v.encerrada) throw new ErroRecuperacao(410, "Atendimento encerrado.");
      if (d.sair && v.sessao.pedidoEnviado) return v;
      const pr = v.sessao.pedidoId ? db.collection("pedidos").doc(v.sessao.pedidoId) : null;
      if (pr) await t.get(pr);
      const patch = {
        nome: cliente?.nome || v.sessao.nomeTemporario,
        clienteId: cliente?.telefone || null,
        clienteAuthUid: cliente?.authUid || null,
        clienteLogado: !!cliente,
        clienteNome: cliente?.nome || null,
        clienteAvatar: cliente?.avatar || null,
        atualizadoEmMs: agora(),
      };
      t.update(v.sr, patch);
      if (v.cr)
        t.update(v.cr, {
          cliente: patch.nome,
          clienteId: patch.clienteId,
          clienteAuthUid: patch.clienteAuthUid,
          clienteLogado: patch.clienteLogado,
          clienteNomeCadastro: patch.clienteNome,
        });
      if (pr)
        t.update(pr, {
          nome: patch.nome,
          clienteId: patch.clienteId,
          clienteAuthUid: patch.clienteAuthUid,
          clienteLogado: patch.clienteLogado,
        });
      return { ...v, sessao: { ...v.sessao, ...patch } };
    });
    return resposta(v);
  }
  async function chamar(d) {
    numero(d.mesa);
    if (!["atendente", "conta"].includes(d.tipo))
      throw new ErroRecuperacao(400, "Escolha o tipo de chamado.");
    if (!d.segredo && d.tipo === "conta")
      throw new ErroRecuperacao(410, "Confira o atendimento desta mesa.");
    await limitar(d);
    const refPublica = d.segredo ? null : await mesaRef(d.mesa);
    const novo = db.collection("chamadosMesa").doc();
    return db.runTransaction(async (t) => {
      const v = d.segredo ? await lerVisita(t, d) : null;
      if ((d.segredo && (!v || v.encerrada)) || (d.tipo === "conta" && !v?.sessao.pedidoEnviado))
        throw new ErroRecuperacao(410, "Confira o atendimento desta mesa.");
      const ref = v?.mr || refPublica;
      const mesa = v ? v.mesa : (await t.get(ref)).data();
      if (
        !mesa ||
        (mesa.ocupada !== true && !(d.tipo === "atendente" && v?.sessao && !v.encerrada))
      )
        throw new ErroRecuperacao(409, "Esta mesa não está em atendimento.");
      const atualRef = mesa.chamadoAutoId
        ? db.collection("chamadosMesa").doc(mesa.chamadoAutoId)
        : null;
      const atual = atualRef ? await t.get(atualRef) : null;
      if (
        atual?.exists &&
        atual.data().status === "aberto" &&
        diaPedido(atual.data().criadoEmMs) === diaPedido(agora())
      ) {
        if (d.tipo === "conta" && atual.data().tipo === "atendente") {
          t.update(atualRef, {
            tipo: "conta",
            sessaoAutoatendimentoId: v.sessao.id,
            comandaId: v.sessao.comandaId,
            cliente: v.sessao.nome,
          });
          return { repetido: false, tipo: "conta" };
        }
        return { repetido: true, tipo: atual.data().tipo };
      }
      const em = agora();
      t.set(novo, {
        mesaId: ref.id,
        mesaNumero: d.mesa,
        sessaoAutoatendimentoId: v?.sessao.id || null,
        comandaId: v?.sessao.comandaId || null,
        cliente: v?.sessao.nome || "Cliente da mesa",
        tipo: d.tipo,
        origem: "autoatendimento",
        status: "aberto",
        criadoEm: new Date(em).toISOString(),
        criadoEmMs: em,
      });
      t.update(ref, { chamadoAutoId: novo.id });
      return { repetido: false, tipo: d.tipo };
    });
  }
  return {
    origem: pedidos.origem,
    abrir,
    estado,
    iniciar,
    retomar,
    minhaMesa,
    prepararConta,
    enviar,
    revisar: (d) => enviar(d, true),
    vincular,
    chamar,
  };
}
module.exports = { criarServicoMesaPublica };
