function dadosLiberacaoMesaOperacao(mesa) {
  return { ocupada: false, rodadaAutoatendimento: (mesa.rodadaAutoatendimento ?? 0) + 1 };
}
async function desocuparMesaOperacao(mesaId) {
  if (typeof equipeProtegidaAtivaUI === "function" && equipeProtegidaAtivaUI()) {
    return chamarPagamentoOnlineUI("desocuparMesa", { mesaId }, true);
  }
  const ref = db.collection("mesas").doc(mesaId);
  return db.runTransaction(async (t) => {
    const ms = await t.get(ref);
    if (!ms.exists) throw Error("Mesa não encontrada.");
    const mesa = ms.data();
    const abertas = await db
      .collection("comandas")
      .where("mesa", "==", mesa.numero)
      .where("status", "==", "Aberta")
      .get();
    const lidas = await Promise.all(
      abertas.docs.map((c) => t.get(db.collection("comandas").doc(c.id))),
    );
    if (
      lidas.some(
        (c) =>
          c.exists &&
          c.data().status === "Aberta" &&
          (!c.data().pagamentoAntecipado || !c.data().pagamentoConfirmado),
      )
    )
      throw Error("Há comanda pendente. Quite os pedidos antes de desocupar a mesa.");
    const em = Date.now();
    for (const c of lidas)
      if (c.exists && c.data().status === "Aberta")
        t.update(db.collection("comandas").doc(c.id), { status: "Fechada", fechadoEm: em });
    t.update(ref, { ...dadosLiberacaoMesaOperacao(mesa), desocupadaEm: em });
    return { livre: true };
  });
}
async function desocuparMesaAtendenteUI(mesaId) {
  try {
    await desocuparMesaOperacao(mesaId);
    if (typeof abrirConsumoLocal === "function") await abrirConsumoLocal();
    else await abrirMesasOcupacaoUI();
  } catch (erro) {
    mostrarAvisoUI(erro.message, "conferir");
  }
}
async function abrirSelecaoDesocuparMesaUI() {
  return abrirMesasOcupacaoUI(true);
}
async function abrirMesasOcupacaoUI(selecionar = false) {
  const box = janelaProducaoOperacao(
    selecionar ? "selecionar-mesa-desocupar-ui" : "mesas-ocupacao-ui",
    selecionar ? "Selecione a mesa para desocupar" : "Mesas",
  );
  box.textContent = "Carregando mesas…";
  try {
    const [docs, loja] = await Promise.all([
      typeof lerDadosMesaAtendenteUI === "function"
        ? lerDadosMesaAtendenteUI("mesas", () => db.collection("mesas").orderBy("numero"))
        : db
            .collection("mesas")
            .get()
            .then((snap) => snap.docs),
      selecionar ? db.collection("config").doc("loja").get() : null,
    ]);
    if (loja && !exigePagamentoAntecipadoLojaUI(loja.data() || {}, "mesa"))
      throw Error(
        "Desocupar mesa está disponível nos modos Online + dinheiro e Somente online das mesas.",
      );
    box.replaceChildren();
    const grade = document.createElement("div");
    grade.className = "mesas-ocupacao-grade-ui";
    for (let numero = 1; numero <= 20; numero++) {
      const d = docs.find((d) => Number(d.data().numero) === numero),
        ocupada = d?.data().ocupada === true;
      const b = document.createElement("button");
      b.className = ocupada ? "mesa-ocupada-ui" : "mesa-livre-ui";
      b.textContent = `Mesa ${numero} · ${ocupada ? "Ocupada" : "Livre"}`;
      b.disabled = selecionar && !ocupada;
      b.onclick = async () => {
        if (!ocupada) return;
        if (selecionar) {
          if (b.disabled) return;
          b.disabled = true;
          const encerrarCarregamento = iniciarCarregamentoUI("Desocupando mesa…");
          try {
            await desocuparMesaOperacao(d.id);
            encerrarCarregamento();
            if (typeof areaConsumoLocalRecarregar === "function")
              await areaConsumoLocalRecarregar();
            await abrirMesasOcupacaoUI(true);
          } catch (erro) {
            encerrarCarregamento();
            mostrarAvisoUI(erro.message, "conferir");
            b.disabled = false;
          }
          return;
        }
        const detalhe = janelaProducaoOperacao("mesa-ocupacao-detalhe-ui", `Mesa ${numero}`);
        detalhe.classList.add("pagamento-online-ui");
        detalhe.textContent = "Conferindo pedidos…";
        try {
          const comandas = await db
            .collection("comandas")
            .where("mesa", "==", numero)
            .where("status", "==", "Aberta")
            .get();
          detalhe.replaceChildren();
          for (const c of comandas.docs) {
            const p = document.createElement("p"),
              v = c.data();
            p.textContent = `${v.cliente || "Cliente"} · ${v.pagamentoConfirmado ? "Pago" : "Pagamento pendente"} · ${moedaOperacao(v.valorTotal)}`;
            detalhe.append(p);
          }
          const liberar = document.createElement("button");
          liberar.textContent = "Desocupar mesa";
          liberar.onclick = async () => {
            if (liberar.disabled) return;
            liberar.disabled = true;
            const encerrarCarregamento = iniciarCarregamentoUI("Desocupando mesa…");
            try {
              await desocuparMesaOperacao(d.id);
              encerrarCarregamento();
              detalhe.textContent = "✓ Mesa livre. Histórico preservado.";
              await abrirMesasOcupacaoUI();
            } catch (erro) {
              encerrarCarregamento();
              mostrarAvisoUI(erro.message, "conferir");
              liberar.disabled = false;
            }
          };
          if (typeof modoMesaAntecipadoAtivoUI !== "undefined" && modoMesaAntecipadoAtivoUI)
            detalhe.append(liberar);
        } catch (erro) {
          detalhe.textContent = erro.message;
        }
      };
      grade.append(b);
    }
    box.append(grade);
  } catch (erro) {
    box.textContent = erro.message;
  }
}

async function liberarMesaSemComandasAbertasOperacao(mesaId, numero) {
  if (!mesaId) return;
  const ref = db.collection("mesas").doc(mesaId);
  await db.runTransaction(async (t) => {
    // Cada nova comanda atualiza a mesa junto com a abertura, fazendo o fechamento reler a fila.
    const mesa = (await t.get(ref)).data();
    if (!mesa?.ocupada || Number(mesa.numero) !== Number(numero)) return;
    const abertas = await db
      .collection("comandas")
      .where("mesa", "==", numero)
      .where("status", "==", "Aberta")
      .limit(1)
      .get({ source: "server" });
    if (abertas.empty) t.update(ref, dadosLiberacaoMesaOperacao(mesa));
  });
}

/* Cancelamento sem finalizar venda. Pagamentos existentes continuam no histórico. */
async function cancelarComandasMesasOperacao({
  comandaId = "",
  pagamentosConfirmados = false,
  comandaConferida = null,
} = {}) {
  const refAlvo = comandaId ? db.collection("comandas").doc(comandaId) : null;
  const alvo =
    refAlvo && (comandaConferida?.id === comandaId ? comandaConferida : await refAlvo.get());
  if (comandaId && (!alvo.exists || alvo.data().status !== "Aberta"))
    throw Error("Esta comanda não está mais aberta.");
  const numeroAlvo = alvo ? Number(alvo.data().mesa) : null;
  const temMesaAlvo = Number.isInteger(numeroAlvo) && numeroAlvo >= 1 && numeroAlvo <= 20;
  const mesas =
    alvo && !temMesaAlvo
      ? { docs: [] }
      : await (
          alvo ? db.collection("mesas").where("numero", "==", numeroAlvo) : db.collection("mesas")
        ).get();
  return db.runTransaction(async (t) => {
    // Ler as mesas primeiro faz o envio concorrente de um novo pedido invalidar a operação.
    const [mesasLidas, alvoAtual] = await Promise.all([
      Promise.all(mesas.docs.map((d) => t.get(db.collection("mesas").doc(d.id)))),
      refAlvo && t.get(refAlvo),
    ]);
    if (refAlvo && (!alvoAtual.exists || alvoAtual.data().status !== "Aberta"))
      throw Error("Esta comanda não está mais aberta.");
    if (refAlvo && String(alvoAtual.data().mesa ?? "") !== String(alvo.data().mesa ?? ""))
      throw Error("A mesa da comanda mudou. Reabra a comanda antes de cancelar.");
    const consultaAbertas = db.collection("comandas").where("status", "==", "Aberta");
    const abertas = alvo
      ? temMesaAlvo
        ? {
            docs: (
              await Promise.all(
                [numeroAlvo, String(numeroAlvo)].map((numero) =>
                  consultaAbertas.where("mesa", "==", numero).get(),
                ),
              )
            ).flatMap((s) => s.docs),
          }
        : { docs: [] }
      : await consultaAbertas.get();
    const comandas = await Promise.all(
      abertas.docs
        .filter((d) => d.id !== comandaId)
        .map((d) => t.get(db.collection("comandas").doc(d.id))),
    );
    if (alvoAtual) comandas.push(alvoAtual);
    const cancelar = comandas.filter(
      (d) => d.exists && d.data().status === "Aberta" && (!comandaId || d.id === comandaId),
    );
    const pagas = cancelar.filter((d) => (d.data().pagamentos || []).length > 0);
    if (pagas.length && !pagamentosConfirmados)
      throw Error(
        "Há pagamento registrado. Confirme novamente para cancelar; o pagamento será mantido no histórico.",
      );
    const ids = new Set(cancelar.map((d) => d.id));
    const numeros = new Set(cancelar.map((d) => Number(d.data().mesa)));
    const liberar = mesasLidas.filter(
      (d) =>
        d.exists &&
        (!comandaId || numeros.has(Number(d.data().numero))) &&
        !comandas.some(
          (c) =>
            c.exists &&
            c.data().status === "Aberta" &&
            Number(c.data().mesa) === Number(d.data().numero) &&
            !ids.has(c.id),
        ),
    );
    const mesaIds = new Set(liberar.map((d) => d.id));
    const [filas, sessoes, chamados, consultasPedidos] = await Promise.all([
      Promise.all(
        cancelar.map((d) => db.collection("filaCozinha").where("origemId", "==", d.id).get()),
      ),
      alvo
        ? Promise.all(
            [...mesaIds].map((id) =>
              db
                .collection("sessoesMesa")
                .where("mesaId", "==", id)
                .where("status", "==", "ativa")
                .get(),
            ),
          ).then((ss) => ({ docs: ss.flatMap((s) => s.docs) }))
        : db.collection("sessoesMesa").where("status", "==", "ativa").get(),
      alvo
        ? Promise.all(
            [...mesaIds].map((id) =>
              db
                .collection("chamadosMesa")
                .where("mesaId", "==", id)
                .where("status", "==", "aberto")
                .get(),
            ),
          ).then((ss) => ({ docs: ss.flatMap((s) => s.docs) }))
        : db.collection("chamadosMesa").where("status", "==", "aberto").get(),
      Promise.all(
        cancelar.map((d) => db.collection("pedidos").where("comandaId", "==", d.id).get()),
      ),
    ]);
    const auxiliares = [
      ...filas.flatMap((s) =>
        s.docs
          .filter((d) => d.data().origemColecao === "comandas")
          .map((d) => ["filaCozinha", d.id]),
      ),
      ...sessoes.docs.filter((d) => mesaIds.has(d.data().mesaId)).map((d) => ["sessoesMesa", d.id]),
      ...chamados.docs
        .filter((d) => mesaIds.has(d.data().mesaId))
        .map((d) => ["chamadosMesa", d.id]),
    ];
    // O QR e o vínculo do site mantêm um pedido além da comanda. Cancelar os dois
    // na mesma transação impede que uma cobrança pendente libere preparo depois.
    const pedidosVinculados = new Map();
    cancelar.forEach((c, indice) => {
      for (const p of consultasPedidos[indice].docs) {
        pedidosVinculados.set(p.id, { comandaId: c.id, origem: false });
      }
      const origem = c.data().pedidoOrigemId;
      if (typeof origem === "string" && origem && !origem.includes("/"))
        pedidosVinculados.set(origem, { comandaId: c.id, origem: true });
    });
    const [documentos, pedidosLidos] = await Promise.all([
      Promise.all(
        auxiliares.map(async ([colecao, id]) => {
          const ref = db.collection(colecao).doc(id);
          return { colecao, ref, doc: await t.get(ref) };
        }),
      ),
      Promise.all(
        [...pedidosVinculados].map(async ([id, vinculo]) => {
          const ref = db.collection("pedidos").doc(id);
          return { vinculo, ref, doc: await t.get(ref) };
        }),
      ),
    ]);
    for (const { doc, vinculo } of pedidosLidos) {
      if (doc.exists && doc.data().comandaId && doc.data().comandaId !== vinculo.comandaId)
        throw Error("O vínculo do pedido mudou. Reabra a comanda antes de cancelar.");
    }
    const salvarRank =
      typeof prepararRankMensalUI === "function"
        ? await prepararRankMensalUI(
            t,
            cancelar.flatMap((d) =>
              lancamentosComandaRankMensalUI(d.id, { ...d.data(), status: "Cancelada" }),
            ),
          )
        : () => {};
    const agora = Date.now();
    const alteracoes = cancelar.map((d) => ({
      ref: db.collection("comandas").doc(d.id),
      dados: {
        status: "Cancelada",
        canceladoEm: agora,
        motivoCancelamento: comandaId ? "cancelamento_atendente" : "limpeza_mesas",
        pagamentosPreservados: (d.data().pagamentos || []).length > 0,
      },
    }));
    for (const { doc, ref, vinculo } of pedidosLidos) {
      if (!doc.exists || (!vinculo.origem && doc.data().comandaId !== vinculo.comandaId)) continue;
      alteracoes.push({
        ref,
        dados: {
          cancelado: true,
          status: "Cancelado",
          statusCozinha: "cancelado",
          canceladoEm: agora,
          motivoCancelamento: comandaId ? "cancelamento_atendente" : "limpeza_mesas",
        },
      });
    }
    for (const mesa of liberar) {
      alteracoes.push({
        ref: db.collection("mesas").doc(mesa.id),
        dados: { ...dadosLiberacaoMesaOperacao(mesa.data()), limpaEm: agora },
      });
    }
    for (const { colecao, ref, doc } of documentos) {
      if (!doc.exists) continue;
      const r = doc.data();
      if (
        colecao === "filaCozinha" &&
        ids.has(r.origemId) &&
        !["pronto", "concluido", "retirado", "entregue", "cancelado"].includes(r.status)
      )
        alteracoes.push({ ref, dados: { status: "cancelado", canceladoEm: agora } });
      if (colecao === "sessoesMesa" && r.status === "ativa" && mesaIds.has(r.mesaId))
        alteracoes.push({
          ref,
          dados: {
            status: "encerrada",
            motivoEncerramento: "limpeza_mesa",
            encerradaEmMs: agora,
            encerradaEm: new Date(agora).toISOString(),
          },
        });
      if (colecao === "chamadosMesa" && r.status === "aberto" && mesaIds.has(r.mesaId))
        alteracoes.push({
          ref,
          dados: { status: "cancelado", canceladoEmMs: agora, motivoCancelamento: "limpeza_mesa" },
        });
    }
    if (alteracoes.length > 450)
      throw Error(
        "Há muitos registros para limpar de uma vez. Cancele algumas comandas e tente novamente.",
      );
    for (const { ref, dados } of alteracoes) t.update(ref, dados);
    salvarRank();
    return { comandas: cancelar.length, comPagamento: pagas.length, mesas: liberar.length };
  });
}

let limpandoMesasAtendenteUI = false;
async function limparTodasMesasAtendente() {
  if (limpandoMesasAtendenteUI) return;
  limpandoMesasAtendenteUI = true;
  let encerrarCarregamento = () => {};
  try {
    const confirmou = await confirmarOperacao(
      "Limpar todas as mesas? As comandas abertas serão canceladas, sem finalizar vendas. Pedidos pendentes sairão da cozinha e as sessões da mesa serão encerradas. Se houver pagamentos registrados, eles permanecerão no histórico.",
    );
    if (!confirmou) return;
    encerrarCarregamento = iniciarCarregamentoUI("Limpando mesas…");
    const resultado = await cancelarComandasMesasOperacao({ pagamentosConfirmados: true });
    await abrirConsumoLocal();
    encerrarCarregamento();
    alert(
      `Mesas limpas. ${resultado.comandas} comanda(s) cancelada(s), sem finalização.${resultado.comPagamento ? " Os pagamentos já registrados foram mantidos no histórico." : ""}`,
    );
  } catch (erro) {
    encerrarCarregamento();
    alert("Não foi possível limpar as mesas: " + erro.message);
  } finally {
    encerrarCarregamento();
    limpandoMesasAtendenteUI = false;
  }
}
