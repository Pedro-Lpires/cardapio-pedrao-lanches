/* Histórico de consulta: separado dos recebimentos e sem ações de edição. */
let historicoPedidosFinanceiroUI = null;
function invalidarHistoricoFinanceiroUI() {
  historicoPedidosFinanceiroUI = null;
}
function montarPedidosHistoricoFinanceiroUI(pedidos, comandas, periodo) {
  const timestamp = (r) => {
    const v = r.criadoEmMs || r.dataMs || r.criadoEm || r.data;
    return v?.toMillis ? v.toMillis() : typeof v === "number" ? v : Date.parse(v || "");
  };
  const mesas = new Map(comandas.map((c) => [c.id, c]));
  const origens = new Map(pedidos.map((p) => [p.id, p]));
  const vinculados = new Set(comandas.map((c) => c.pedidoOrigemId).filter(Boolean));
  const registros = [
    ...pedidos.filter(
      (p) => !vinculados.has(p.id) && !mesas.has(p.comandaId || p.vinculadoComanda),
    ),
    ...comandas.map((c) => {
      const original = origens.get(c.pedidoOrigemId);
      return {
        ...c,
        origem: original?.origem || c.origem,
        dataHistorico: original ? timestamp(original) : timestamp(c),
        tipo: "Consumo no local",
        colecao: "comandas",
      };
    }),
  ]
    .map((r) => {
      const tempo = r.dataHistorico || timestamp(r);
      const origem =
        /autoatendimento/i.test(r.origem || "") ||
        r.sessaoAutoatendimentoId ||
        r.atendenteNome === "Autoatendimento"
          ? "Autoatendimento"
          : /site|delivery/i.test(r.origem || "")
            ? "Site delivery"
            : r.colecao === "comandas" || r.origem === "atendente"
              ? "Atendimento"
              : "Origem não registrada";
      return {
        ...r,
        tipo: /^(local|consumo no local)$/i.test(r.tipo || "") ? "Consumo no local" : r.tipo,
        tempo,
        canalHistorico: origem,
      };
    })
    .filter((r) => r.tempo >= periodo.inicio && r.tempo < periodo.fim)
    .sort((a, b) => a.tempo - b.tempo);
  return { registros, periodo };
}
function prepararPedidosHistoricoFinanceiroUI(pedidosDocs, comandasDocs, periodo) {
  historicoPedidosFinanceiroUI = montarPedidosHistoricoFinanceiroUI(
    pedidosDocs.map((d) => ({ ...d.data(), id: d.id, colecao: "pedidos" })),
    comandasDocs.map((d) => ({ ...d.data(), id: d.id })),
    periodo,
  );
}
function abrirPedidosHistoricoFinanceiroUI() {
  if (!financeiroLiberado) return;
  if (!historicoPedidosFinanceiroUI)
    return avisoOperacao("Confira um período antes de abrir os pedidos.");
  const { registros, periodo } = historicoPedidosFinanceiroUI;
  const box = janelaProducaoOperacao("historico-pedidos-financeiro", "Pedidos · " + periodo.rotulo);
  box.classList.add("historico-financeiro-ui");
  const contagens = registros.reduce((s, r) => {
    s[r.canalHistorico] = (s[r.canalHistorico] || 0) + 1;
    return s;
  }, {});
  box.innerHTML = `<div class="historico-contagens-ui"><strong>${registros.length} atendimento(s)</strong>${Object.entries(
    contagens,
  )
    .map(([c, n]) => `<p>${escaparOperacao(c)}: <strong>${n}</strong></p>`)
    .join(
      "",
    )}</div><label>Buscar cliente ou atendente<input type="search" data-busca placeholder="Nome, mesa, número do pedido…"></label><label>Tipo<select data-tipo><option value="">Todos</option><option>Entrega</option><option>Retirada</option><option>Consumo no local</option></select></label><div data-lista></div>`;
  const renderizar = () => {
    const termo = box.querySelector("[data-busca]").value.toLocaleLowerCase("pt-BR");
    const tipo = box.querySelector("[data-tipo]").value;
    const area = box.querySelector("[data-lista]");
    area.replaceChildren();
    const filtrados = registros.filter(
      (r) =>
        (!tipo || (r.tipo || "") === tipo) &&
        `${r.nome || r.cliente || ""} ${r.atendenteNome || ""} ${r.mesa || ""} ${r.numeroDia || r.numero || r.id}`
          .toLocaleLowerCase("pt-BR")
          .includes(termo),
    );
    for (const r of filtrados) {
      const card = document.createElement("article");
      const cancelado = r.cancelado || /cancelad/i.test(r.status || "");
      card.innerHTML = `<h3>${escaparOperacao(r.tipo || (r.mesa ? "Consumo no local" : "Pedido"))}${r.mesa ? " · Mesa " + escaparOperacao(r.mesa) : ""}</h3><strong>${escaparOperacao(r.nome || r.cliente || "Cliente não informado")}</strong><p>${new Date(r.tempo).toLocaleString("pt-BR", { timeZone: "America/Cuiaba" })} · ${moedaOperacao(r.valorTotal || r.valorFinal || 0)}</p><p>${escaparOperacao(r.canalHistorico)} · ${cancelado ? "Cancelado" : escaparOperacao(r.status || "Registrado")}</p><p>Atendente: ${escaparOperacao(r.atendenteNome || "Não registrado")}</p>`;
      const abrir = document.createElement("button");
      abrir.type = "button";
      abrir.textContent = "Ver pedido";
      abrir.onclick = () => abrirDetalheHistoricoFinanceiroUI(r);
      card.append(abrir);
      area.append(card);
    }
    if (!filtrados.length) area.textContent = "Nenhum pedido neste filtro.";
  };
  box.querySelector("[data-busca]").oninput = renderizar;
  box.querySelector("[data-tipo]").onchange = renderizar;
  renderizar();
}
function abrirDetalheHistoricoFinanceiroUI(r) {
  const box = janelaProducaoOperacao(
    "detalhe-pedido-financeiro",
    "Pedido · " + (r.nome || r.cliente || "Cliente"),
  );
  box.classList.add("historico-financeiro-ui");
  const recebimentos =
    r.colecao === "comandas" ? r.pagamentos || [] : recebimentosPedidoOperacao(r);
  box.innerHTML = `<p>${escaparOperacao(r.tipo || "Consumo no local")}${r.mesa ? " · Mesa " + escaparOperacao(r.mesa) : ""}</p><p>Origem: ${escaparOperacao(r.canalHistorico)}</p><p>Atendente: ${escaparOperacao(r.atendenteNome || "Não registrado")}</p><p>Total do pedido: <strong>${moedaOperacao(r.valorTotal || r.valorFinal || 0)}</strong></p>${itensHtmlOperacao(r.itens || [], true)}${r.observacao ? `<p>Obs. geral: ${escaparOperacao(r.observacao)}</p>` : ""}<h3>Recebimentos registrados</h3>${recebimentos.map((p) => `<article><strong>${moedaOperacao(p.valorPago ?? p.valor ?? 0)}</strong><p>${escaparOperacao((p.formas || []).map((f) => f.forma + ": " + moedaOperacao(f.valor)).join(" · ") || p.forma || "Forma não registrada")}</p></article>`).join("") || "<p>Nenhum pagamento registrado.</p>"}`;
}
if (typeof module !== "undefined") module.exports = { montarPedidosHistoricoFinanceiroUI };
