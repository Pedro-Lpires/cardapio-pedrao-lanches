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

const origemMapaCalorUI = { lat: -15.553076945525193, lng: -56.05602240360688 };
function calcularCalorEntregasUI(registros) {
  const origem = origemMapaCalorUI;
  const celulas = new Map();
  const faixas = [0, 0, 0];
  let semGps = 0;
  let total = 0;
  for (const pedido of registros) {
    if (
      pedido.tipo !== "Entrega" ||
      pedido.canalHistorico !== "Site delivery" ||
      pedido.cancelado ||
      /cancelad/i.test(pedido.status || "") ||
      (pedido.pagamentoAntecipado && !pedido.enviadoCozinhaEmMs && !pedido.pagamentoConfirmado)
    )
      continue;
    let ponto;
    try {
      const url = new URL(pedido.localizacao);
      const posicao = (url.searchParams.get("p") || url.searchParams.get("q") || "").match(
        /^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/,
      );
      if (posicao) ponto = [Number(posicao[1]), Number(posicao[2])];
    } catch {}
    if (!ponto || Math.abs(ponto[0]) > 90 || Math.abs(ponto[1]) > 180) {
      semGps++;
      continue;
    }
    const norte = (ponto[0] - origem.lat) * 111.2;
    const leste = (ponto[1] - origem.lng) * 111.2 * Math.cos((origem.lat * Math.PI) / 180);
    const raio = Math.hypot(norte, leste);
    if (raio > 200) {
      semGps++;
      continue;
    }
    const x = Math.round(leste * 2) / 2;
    const y = Math.round(norte * 2) / 2;
    const chave = `${x},${y}`;
    const grupo = celulas.get(chave) || { x, y, total: 0 };
    grupo.total++;
    celulas.set(chave, grupo);
    const km = Number(pedido.distanciaKm);
    const distancia = km > 0 ? km : raio;
    faixas[distancia <= 3 ? 0 : distancia <= 5 ? 1 : 2]++;
    total++;
  }
  return { celulas: [...celulas.values()], faixas, total, semGps };
}

function ruasMapaCalorUI(area, escala, tamanho) {
  const lat = (origemMapaCalorUI.lat * Math.PI) / 180;
  const circunferencia = 40075 * Math.cos(lat);
  const zoom = Math.max(3, Math.min(16, Math.floor(Math.log2((circunferencia * escala) / 256))));
  const total = 2 ** zoom;
  const xMundo = ((origemMapaCalorUI.lng + 180) / 360) * total;
  const yMundo = ((1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2) * total;
  const lado = (circunferencia * escala) / total;
  const alcance = tamanho / 2 / lado;
  const tiles = [];
  for (let x = Math.floor(xMundo - alcance); x <= Math.floor(xMundo + alcance); x++) {
    for (let y = Math.floor(yMundo - alcance); y <= Math.floor(yMundo + alcance); y++) {
      const imagem = document.createElement("img");
      imagem.alt = "";
      imagem.decoding = "async";
      imagem.referrerPolicy = "strict-origin-when-cross-origin";
      imagem.src = `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`;
      imagem.style.left = `${50 + ((x - xMundo) * lado * 100) / tamanho}%`;
      imagem.style.top = `${50 + ((y - yMundo) * lado * 100) / tamanho}%`;
      imagem.style.width = `${(lado * 100) / tamanho}%`;
      tiles.push(imagem);
    }
  }
  area.replaceChildren(...tiles);
}

function abrirMapaCalorFinanceiroUI() {
  if (!financeiroLiberado) return;
  if (!historicoPedidosFinanceiroUI)
    return avisoOperacao("Confira um período antes de abrir o mapa.");
  const { registros, periodo } = historicoPedidosFinanceiroUI;
  const { celulas, faixas, total, semGps } = calcularCalorEntregasUI(registros);
  const box = janelaProducaoOperacao("mapa-calor-financeiro", "Mapa de calor");
  box.classList.add("mapa-calor-financeiro");
  box.innerHTML = `<p><strong>${escaparOperacao(periodo.rotulo)}</strong> · Entregas do site</p>
    <div data-resumo></div><label data-seletor>Raio no mapa<select data-raio><option value="3">3 km</option><option value="5">5 km</option><option value="10" selected>10 km</option><option value="20">20 km</option><option value="0">Todas as regiões</option></select></label>
    <label class="loja-check" data-opcao-ruas><input type="checkbox" data-ruas>Mostrar ruas e bairros</label>
    <div class="mapa-calor-imagem" data-area-mapa><div data-base aria-hidden="true"></div><canvas data-mapa width="600" height="600" role="img" aria-label="Concentração de entregas em relação à loja"></canvas></div>
    <small data-creditos hidden><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a></small>
    <small data-legenda></small>`;
  const resumo = box.querySelector("[data-resumo]");
  const legenda = box.querySelector("[data-legenda]");
  if (!total) {
    resumo.textContent = semGps
      ? `As ${semGps} entregas deste período estão sem localização utilizável.`
      : "Nenhuma entrega do site neste período.";
    box.querySelector("[data-seletor]").hidden = true;
    box.querySelector("[data-area-mapa]").hidden = true;
    box.querySelector("[data-opcao-ruas]").hidden = true;
    return;
  }
  resumo.innerHTML = `<strong>${total} ${total === 1 ? "entrega com GPS" : "entregas com GPS"}</strong><ul>${["Até 3 km", "De mais de 3 a 5 km", "Acima de 5 km"].map((rotulo, i) => `<li><span>${rotulo}</span> <strong>${faixas[i]} · ${Math.round((faixas[i] / total) * 100)}%</strong></li>`).join("")}</ul>${semGps ? `<small>${semGps} sem GPS utilizável</small>` : ""}`;
  const canvas = box.querySelector("[data-mapa]");
  const seletor = box.querySelector("[data-raio]");
  const ruas = box.querySelector("[data-ruas]");
  const base = box.querySelector("[data-base]");
  const creditos = box.querySelector("[data-creditos]");
  const desenhar = () => {
    const contexto = canvas.getContext("2d");
    if (!contexto) return;
    const raio = Number(seletor.value) || Math.max(3, ...celulas.map((c) => Math.hypot(c.x, c.y)));
    const centro = canvas.width / 2;
    const escala = (centro - 28) / raio;
    const comRuas = ruas.checked && Number(seletor.value) > 0;
    ruas.disabled = !Number(seletor.value);
    creditos.hidden = !comRuas;
    if (comRuas) ruasMapaCalorUI(base, escala, canvas.width);
    else base.replaceChildren();
    contexto.clearRect(0, 0, canvas.width, canvas.height);
    contexto.fillStyle = comRuas ? "#18181877" : "#181818";
    contexto.fillRect(0, 0, canvas.width, canvas.height);
    contexto.strokeStyle = "#555";
    contexto.fillStyle = "#ccc";
    contexto.font = `${Math.round((12 * canvas.width) / (canvas.clientWidth || 360))}px sans-serif`;
    for (const distancia of [1, 3, 5, 10, 20].filter((d) => d <= raio)) {
      contexto.beginPath();
      contexto.arc(centro, centro, distancia * escala, 0, Math.PI * 2);
      contexto.stroke();
      contexto.fillText(`${distancia} km`, centro + 8, centro - distancia * escala - 4);
    }
    let exibidos = 0;
    for (const c of celulas) {
      if (Math.hypot(c.x, c.y) > raio) continue;
      exibidos += c.total;
      const lado = Math.max(5, escala / 2);
      contexto.fillStyle = `rgba(255, ${Math.max(63, 180 - 16 * c.total)}, 42, ${Math.min(0.95, 0.35 + c.total * 0.13)})`;
      contexto.fillRect(
        centro + c.x * escala - lado / 2,
        centro - c.y * escala - lado / 2,
        lado,
        lado,
      );
    }
    contexto.fillStyle = "#fff";
    contexto.beginPath();
    contexto.arc(centro, centro, 5, 0, Math.PI * 2);
    contexto.fill();
    contexto.fillText("Loja", centro + 10, centro + 20);
    legenda.textContent = `${exibidos} de ${total} entregas no mapa. As áreas de 500 m mais intensas tiveram mais pedidos.`;
  };
  seletor.onchange = desenhar;
  ruas.onchange = desenhar;
  desenhar();
}

if (typeof module !== "undefined")
  module.exports = { montarPedidosHistoricoFinanceiroUI, calcularCalorEntregasUI };
