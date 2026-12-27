/* Montagem de entrega e retirada: catálogo, produto, molhos e pagamento em janelas. */
"use strict";
function pedidoEmMontagemUI(contexto) {
  return contexto === "entrega" ? pedidoEntregaAtual : pedidoRetiradaAtual;
}
function fecharJanelaPedidoUI(id) {
  const janela = document.getElementById(id)?.closest("dialog");
  if (janela?.open) janela.close("aplicar");
}
function novaJanelaPedidoUI(id, titulo, html) {
  const anterior = document.getElementById(id);
  if (anterior) return anterior;
  const conteudo = document.createElement("div");
  conteudo.id = id;
  conteudo.innerHTML = html;
  conteudo.hidden = true;
  document.body.append(conteudo);
  const janela = abrirJanelaElementoUI(conteudo, titulo);
  janela.classList.add("pedido-janela-ui");
  janela.addEventListener("close", () => conteudo.remove(), { once: true });
  return conteudo;
}
function montarPedidoAtendenteUI(contexto) {
  const pedido = pedidoEmMontagemUI(contexto);
  const area = document.getElementById(`area-${contexto}-atendente`);
  if (!pedido || !area) return;
  fecharJanelaPedidoUI("pedido-produto-painel-ui");
  fecharJanelaPedidoUI("pedido-molhos-ui");
  area.classList.remove("produto-painel-compacto-ui");
  const entrega = contexto === "entrega";
  const sufixo = entrega ? "Entrega" : "Retirada";
  const subtotal = pedido.itens.reduce(
    (n, i) => n + Number(i.subtotal || 0) + Number(i.totalMolhosPagos || 0),
    0,
  );
  area.innerHTML = `<div class="pedido-montagem-ui">
    <h3>${entrega ? "🛵 Entrega" : "📦 Retirada"}</h3>
    <section class="pedido-caixa-ui"><strong>${escaparOperacao(pedido.nome)}</strong>
      ${pedido.telefone ? `<p>${escaparOperacao(pedido.telefone)}</p>` : ""}
      ${entrega ? `<p>${escaparOperacao(pedido.endereco)}</p>` : ""}
    </section>
    <div class="pedido-secao-titulo-ui"><h4>Itens do pedido</h4><button type="button" onclick="abrirProdutosPedido${sufixo}()">＋ Adicionar item</button></div>
    <div id="itens-pedido-${contexto}" class="pedido-itens-ui">${
      pedido.itens
        .map(
          (item, index) => `
      <article class="pedido-caixa-ui">
        ${itensHtmlOperacao([item], true)}
        ${molhosAtendenteOperacao([item], false)}
        <div class="pedido-item-acoes-ui">
          ${["lanches", "combos", "batatas"].includes(item.categoria) ? `<button type="button" onclick="abrirMolhosPedido${sufixo}(${index})">Molhos</button>` : ""}
          <button type="button" onclick="editarItemPedido${sufixo}(${index})">Editar</button>
          <button type="button" onclick="excluirItemPedido${sufixo}(${index})">Excluir</button>
        </div>
      </article>`,
        )
        .join("") || '<p class="pedido-vazio-ui">Adicione os itens para começar.</p>'
    }</div>
    <section class="pedido-caixa-ui pedido-resumo-ui">
      <p>Subtotal <strong id="subtotal-pedido-${contexto}">${moedaOperacao(subtotal)}</strong></p>
      ${entrega ? `<label class="pedido-taxa-ui" for="taxa-pedido-entrega">Taxa de entrega<input type="number" id="taxa-pedido-entrega" min="0" step="0.01" inputmode="decimal" value="${Number(pedido.taxaEntrega || 0).toFixed(2)}" oninput="atualizarTotalPedidoEntrega()"></label>` : ""}
      <p class="pedido-total-ui">Total <strong id="total-pedido-${contexto}">${moedaOperacao(subtotal + (entrega ? Number(pedido.taxaEntrega || 0) : 0))}</strong></p>
    </section>
    <section class="pedido-caixa-ui pedido-pagamento-ui"><h4>Forma de pagamento</h4>
      <button type="button" id="pedido-pagamento-resumo-${contexto}" onclick="abrirPagamentoPedidoUI('${contexto}')">${escaparOperacao(resumoPagamentoPedidoUI(pedido))} <span>›</span></button>
      <input hidden type="radio" name="pagamento-${contexto}-atendente" value="${escaparOperacao(pedido.formaPagamento || "")}" ${pedido.formaPagamento ? "checked" : ""}>
    </section>
    <button class="pedido-criar-ui" type="button" onclick="salvarPedido${sufixo}Atendente(this)">Criar pedido</button>
  </div>`;
}
async function abrirCatalogoPedidoAtendenteUI(contexto) {
  if (!pedidoEmMontagemUI(contexto)) return;
  const conteudo = novaJanelaPedidoUI(
    "pedido-catalogo-ui",
    "Adicionar itens",
    `${htmlCatalogoAtendenteUI("busca-item-pedido-ui")}
    <div class="pedido-catalogo-rodape-ui"><span>Os itens ficam salvos no pedido.</span><button type="button" onclick="fecharJanelaPedidoUI('pedido-catalogo-ui')">Concluir</button></div>`,
  );
  if (conteudo.dataset.carregado) return;
  conteudo.dataset.carregado = "sim";
  await montarFiltroCatalogoAtendenteUI(conteudo, (_, produtoId) => {
    if (contexto === "entrega") {
      indiceItemEntregaEmEdicao = null;
      return abrirProdutoPedidoEntrega(produtoId);
    }
    indiceItemRetiradaEmEdicao = null;
    return abrirProdutoPedidoRetirada(produtoId);
  });
}
async function abrirLanchePersonalizadoUI(comandaId, edicao = null) {
  const conteudo = novaJanelaPedidoUI(
    "lanche-personalizado-comanda",
    edicao ? "Editar lanche" : "Criar lanche",
    `<form class="pedido-lanche-form-ui">
      <label class="pedido-lanche-pao-ui"><span><input type="checkbox" name="pao" disabled> Incluir pão</span><strong>+ ${moedaOperacao(precoPaoLanchePersonalizadoUI)}</strong></label>
      <div class="pedido-lanche-ingredientes-ui" aria-label="Ingredientes">${htmlCarregandoUI("Carregando ingredientes…")}</div>
      <label>Observação <textarea name="observacao" rows="2" maxlength="500"></textarea></label>
      <p class="pedido-lanche-status-ui" role="status"></p>
      <footer><strong>Total <output>${moedaOperacao(0)}</output></strong>
        <button type="submit" disabled>${edicao ? "Salvar lanche" : "Adicionar à comanda"}</button>
      </footer>
    </form>`,
  );
  if (conteudo.dataset.carregado) return;
  conteudo.dataset.carregado = "sim";
  const janela = conteudo.closest("dialog");
  const form = conteudo.querySelector("form");
  const botao = form.querySelector("[type=submit]");
  const lista = form.querySelector(".pedido-lanche-ingredientes-ui");
  const status = form.querySelector("[role=status]");
  const quantidades = new Map((edicao?.item.adicionais || []).map((item) => [item.id, item.qtd]));
  const adicaoId = edicao?.item.adicaoId || db.collection("comandas").doc().id;
  const pao = form.elements.pao;
  pao.checked = !!edicao && edicao.item.comPao !== false;
  form.elements.observacao.value = edicao?.item.observacao || "";
  let ingredientes;
  try {
    const snap = await buscarAdicionaisPainelUI();
    ingredientes = snap.docs
      .map(adicionalLanchePersonalizadoUI)
      .filter(Boolean)
      .sort((a, b) => a.ordem - b.ordem);
  } catch {
    lista.textContent = "Não foi possível carregar. Reabra a montagem para tentar novamente.";
    return;
  }
  if (!janela.open) return;
  if ([...quantidades.keys()].some((id) => !ingredientes.some((a) => a.id === id)))
    status.textContent =
      "Um ingrediente anterior está indisponível. Revise o lanche antes de salvar.";
  lista.innerHTML =
    ingredientes
      .map(
        (a, index) => `<article class="pedido-lanche-ingrediente-ui">
    <div><strong>${escaparOperacao(a.nome)}</strong><small>${moedaOperacao(a.preco)}</small></div>
    <div class="pedido-lanche-qtd-ui"><button type="button" data-ajuste="-1" data-indice="${index}" aria-label="Diminuir ${escaparOperacao(a.nome)}">−</button>
    <span data-quantidade="${index}">0</span><button type="button" data-ajuste="1" data-indice="${index}" aria-label="Aumentar ${escaparOperacao(a.nome)}">+</button></div>
    </article>`,
      )
      .join("") || "<p>Nenhum ingrediente disponível.</p>";
  const selecionados = () =>
    ingredientes
      .filter((a) => quantidades.get(a.id) > 0)
      .map((a) => ({ ...a, qtd: quantidades.get(a.id) }));
  const atualizar = () => {
    const itens = selecionados();
    const centavos =
      (pao.checked ? centavosOperacao(precoPaoLanchePersonalizadoUI) : 0) +
      itens.reduce((n, a) => n + centavosOperacao(a.preco) * a.qtd, 0);
    form.querySelector("output").value = moedaOperacao(centavos / 100);
    botao.disabled = !itens.length;
    lista.querySelectorAll("[data-quantidade]").forEach((el, index) => {
      el.textContent = quantidades.get(ingredientes[index].id) || 0;
    });
  };
  pao.onchange = atualizar;
  pao.disabled = false;
  lista.onclick = (evento) => {
    const controle = evento.target.closest("[data-ajuste]");
    if (!controle || form.dataset.gravando) return;
    const { id } = ingredientes[Number(controle.dataset.indice)];
    const nova = (quantidades.get(id) || 0) + Number(controle.dataset.ajuste);
    quantidades.set(id, Math.min(99, Math.max(0, nova)));
    atualizar();
  };
  janela.addEventListener("cancel", (evento) => {
    if (form.dataset.gravando) evento.preventDefault();
  });
  form.onsubmit = async (evento) => {
    evento.preventDefault();
    if (form.dataset.gravando || comandasGravandoItemUI.has(comandaId) || botao.disabled) return;
    form.dataset.gravando = "sim";
    comandasGravandoItemUI.add(comandaId);
    const controles = janela.querySelectorAll("button, input[name=pao]");
    controles.forEach((b) => (b.disabled = true));
    botao.setAttribute("aria-busy", "true");
    status.textContent = "Salvando lanche…";
    try {
      await salvarItemConfiguradoComandaUI(
        comandaId,
        {
          lanchePersonalizado: true,
          adicaoId,
          comPao: pao.checked,
          adicionais: selecionados(),
          observacao: form.elements.observacao.value,
        },
        edicao,
        () => janela.open,
      );
      janela.close("aplicar");
    } catch (erro) {
      adicionaisPainelCacheUI = null;
      status.textContent =
        erro.message || "Não foi possível salvar. Confira a comanda e tente novamente.";
    } finally {
      comandasGravandoItemUI.delete(comandaId);
      delete form.dataset.gravando;
      controles.forEach((b) => (b.disabled = false));
      botao.removeAttribute("aria-busy");
      atualizar();
    }
  };
  atualizar();
}
function obterPainelProdutoPedidoUI() {
  let painel = document.getElementById("pedido-produto-painel-ui");
  if (!painel) {
    painel = document.createElement("div");
    painel.id = "pedido-produto-painel-ui";
    painel.hidden = true;
    document.body.append(painel);
  }
  return painel;
}
function abrirJanelaProdutoPedidoUI() {
  const painel = document.getElementById("pedido-produto-painel-ui");
  if (!painel) return;
  painel.querySelector(":scope > button")?.remove();
  const editando = Number.isInteger(
    contextoPainelProduto === "entrega" ? indiceItemEntregaEmEdicao : indiceItemRetiradaEmEdicao,
  );
  const salvar = painel.querySelector("button[onclick*='adicionarProdutoConfigurado']");
  if (salvar) salvar.textContent = editando ? "Salvar alterações" : "＋ Adicionar";
  const janela = abrirJanelaElementoUI(painel, editando ? "Editar item" : "Personalizar item");
  janela.classList.add("pedido-janela-ui");
  janela.addEventListener(
    "close",
    () => {
      indiceItemEntregaEmEdicao = null;
      indiceItemRetiradaEmEdicao = null;
      painel.remove();
    },
    { once: true },
  );
}
function abrirPagamentoPedidoUI(contexto) {
  const pedido = pedidoEmMontagemUI(contexto);
  if (!pedido) return;
  const rascunho = {
    ...pedido,
    tipo: contexto === "entrega" ? "Entrega" : "Retirada",
    pagamento: pedido.formaPagamento || "Pix",
    formas: (pedido.formas || []).map((f) => ({ ...f })),
  };
  abrirPagamentoEditorUI(rascunho, 0, () => {
    pedido.formaPagamento = rascunho.pagamento;
    pedido.formas = rascunho.formas;
    const radio = document.querySelector(`input[name="pagamento-${contexto}-atendente"]`);
    radio.value = pedido.formaPagamento;
    radio.checked = true;
    document.getElementById(`pedido-pagamento-resumo-${contexto}`).innerHTML =
      escaparOperacao(resumoPagamentoPedidoUI(pedido)) + " <span>›</span>";
  });
}
function resumoPagamentoPedidoUI(pedido) {
  return pedido.formas?.length > 1
    ? pedido.formas.map((f) => `${f.forma}: ${moedaOperacao(f.valor)}`).join(" + ")
    : pedido.formaPagamento || "Escolher pagamento";
}
function validarDivisaoPedidoAtendenteUI(pedido, total) {
  const formas = pedido.formas || [];
  if (!formas.length) return true;
  if (
    formas.length < 2 ||
    formas.some(
      (f) =>
        !["Pix", "Dinheiro", "Cartão", "Débito", "Crédito"].includes(f.forma) ||
        !Number.isFinite(Number(f.valor)) ||
        Number(f.valor) <= 0,
    ) ||
    formas.reduce((n, f) => n + centavosOperacao(f.valor), 0) !== centavosOperacao(total)
  ) {
    mostrarAvisoUI(
      "O total mudou ou a divisão está incompleta. Confira os valores na forma de pagamento.",
    );
    return false;
  }
  return true;
}
function abrirMolhosPedidoUI(index) {
  const item = pedidoEmMontagemUI(contextoMolhosPedido)?.itens[index];
  if (!item) return;
  const direitos =
    Number(item.quantidade || 1) *
    (item.categoria === "combos" ? Number(item.comboQtdLanches || 1) : 1);
  const blocos = Array.from({ length: direitos }, (_, n) => {
    const i = n + 1;
    const salvo = (item.molhosGratis || []).find((m) => Number(m.unidade) === i);
    return `<section class="pedido-molho-unidade-ui"><h4>${item.categoria === "combos" ? `${i}º lanche` : `Unidade ${i}`}</h4><div class="pedido-molho-tipos-ui">${[
      ["semmolho", "Sem molho"],
      ["umdecada", "1 de cada"],
      ["doisiguais", "2 iguais"],
    ]
      .map(
        ([tipo, nome]) =>
          `<label><input type="radio" name="tipo-molho-entrega-${i}" value="${tipo}" ${(salvo?.tipo || "semmolho") === tipo ? "checked" : ""} onchange="renderizarOpcoesMolhoPedido(${index},${i})">${nome}</label>`,
      )
      .join(
        "",
      )}</div><div id="opcoes-molho-entrega-${i}" class="pedido-molho-escolhas-ui"></div></section>`;
  }).join("");
  const conteudo = novaJanelaPedidoUI(
    "pedido-molhos-ui",
    "Molhos",
    `<p><strong>${escaparOperacao(item.nome)}</strong></p>${blocos}<section class="pedido-molho-unidade-ui"><h4>Molhos extras</h4><button type="button" onclick="alternarMolhosPagosEntrega()">Adicionar molhos pagos</button><div id="area-molhos-pagos-entrega" style="display:${(item.molhosPagos || []).length ? "block" : "none"}"><p>R$ 2 por unidade</p>${montarMolhosPagosEntrega(item.molhosPagos || [])}</div><p class="pedido-molhos-total-ui">Extras <strong id="total-molhos-pagos-entrega">${moedaOperacao(item.totalMolhosPagos || 0)}</strong></p></section><button type="button" onclick="salvarMolhosPedido(${index},${direitos})">Salvar molhos</button>`,
  );
  for (let i = 1; i <= direitos; i++) renderizarOpcoesMolhoPedido(index, i);
  return conteudo;
}
function renderizarMolhoPedidoUI(index, unidade) {
  const item = pedidoEmMontagemUI(contextoMolhosPedido)?.itens[index];
  const area = document.getElementById(`opcoes-molho-entrega-${unidade}`);
  if (!item || !area) return;
  const salvo = (item.molhosGratis || []).find((m) => Number(m.unidade) === unidade);
  const tipo = document.querySelector(`input[name="tipo-molho-entrega-${unidade}"]:checked`)?.value;
  if (tipo === "semmolho") {
    area.innerHTML = "<small>Sem molho nesta unidade.</small>";
    return;
  }
  area.innerHTML = ["Maionese", "Ketchup", "Mostarda", "Barbecue"]
    .map(
      (molho) =>
        `<label><input type="${tipo === "umdecada" ? "checkbox" : "radio"}" ${tipo === "umdecada" ? `class="molho-um-entrega-${unidade}"` : `name="molho-dois-entrega-${unidade}"`} value="${molho}" ${(tipo === "umdecada" ? (salvo?.molhos || []).includes(molho) : (salvo?.molho || "Maionese") === molho) ? "checked" : ""}>${tipo === "doisiguais" ? "2 " : ""}${molho}</label>`,
    )
    .join("");
}
function molhosPagosPedidoHtmlUI(selecionados) {
  return ["Maionese", "Ketchup", "Mostarda", "Barbecue"]
    .map(
      (molho) =>
        `<div class="pedido-molho-pago-ui"><span>${molho}</span><button type="button" aria-label="Retirar ${molho}" onclick="alterarMolhoPagoEntrega('${molho}',-1)">−</button><strong id="molho-pago-${molho}">${Number(selecionados.find((m) => m.nome === molho)?.qtd || 0)}</strong><button type="button" aria-label="Adicionar ${molho}" onclick="alterarMolhoPagoEntrega('${molho}',1)">+</button></div>`,
    )
    .join("");
}
