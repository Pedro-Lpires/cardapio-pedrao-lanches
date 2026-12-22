/* Cada cobrança representa uma parte; a confirmação sempre vem do servidor. */
let modoMesaAntecipadoAtivoUI = false;
function chavePagamentoOnlineUI() {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
function atualizarPagamentoSiteUI(config) {
  const grupo = document.querySelector(".grupo-pagamento");
  if (!grupo) return;
  const modo = modoPagamentoLojaUI(config, "site"),
    online = modo !== "normal";
  if (grupo.dataset.modoPagamento === modo) return;
  grupo.dataset.modoPagamento = modo;
  grupo.hidden = online;
  grupo.style.display = online ? "none" : "";
  if (grupo.previousElementSibling?.tagName === "H3")
    grupo.previousElementSibling.id ||= "titulo-forma-pagamento-site";
  const titulo = document.getElementById("titulo-forma-pagamento-site");
  if (titulo) titulo.hidden = online;
  let aviso = document.getElementById("pagamento-online-aviso-site");
  if (!aviso) {
    aviso = document.createElement("p");
    aviso.id = "pagamento-online-aviso-site";
    grupo.before(aviso);
  }
  aviso.hidden = true;
  aviso.textContent = "";
  grupo
    .querySelectorAll(".check-pagamento")
    .forEach((i) => (i.checked = online && i.value === "Pix"));
  const b = document.querySelector('button[onclick="confirmarEEnviar()"]');
  if (b) b.textContent = online ? "Seguir para pagamento" : "🚀 ENVIAR PEDIDO PARA O WHATSAPP";
}
async function chamarPagamentoOnlineUI(acao, dados = {}, equipe = false) {
  const usuario = equipe ? await usuarioEquipeProtegidaUI() : firebase.auth().currentUser;
  const r = await fetch("/api/pagamentos-online", {
    method: "POST",
    cache: "no-store",
    credentials: globalThis.firebaseConfigPreview ? "same-origin" : "omit",
    headers: {
      "Content-Type": "application/json",
      ...(usuario ? { Authorization: "Bearer " + (await usuario.getIdToken()) } : {}),
    },
    body: JSON.stringify({ acao, ...dados, ...(equipe ? { equipe: true } : {}) }),
  });
  const d = await r.json();
  if (!r.ok) throw Error(d.erro || "Não foi possível conferir o pagamento.");
  return d;
}
function janelaPagamentoOnlineUI(titulo) {
  return janelaProducaoOperacao("pagamento-antecipado-ui", titulo);
}
function abrirPagamentoAntecipadoUI(credencial, aoPagar) {
  const box = janelaPagamentoOnlineUI("Pagamento");
  montarPagamentoAntecipadoUI(box, credencial, aoPagar);
}
function textoDinheiroPagamentoUI(p) {
  return p.mesa ? "Dinheiro no balcão" : "Dinheiro";
}
function resumoPagamentoClienteUI(p) {
  return `<div class="pagamento-online-resumo">${p.mesa ? `<strong class="pagamento-mesa">Mesa ${Number(p.mesa)}</strong>` : ""}${p.mesa && p.subtotal != null ? `<div><span>Subtotal</span><strong>${moedaOperacao(p.subtotal)}</strong></div>${p.descontoFidelidade > 0 ? `<div><span>Fidelidade aplicada</span><strong>− ${moedaOperacao(p.descontoFidelidade)}</strong></div>` : ""}${p.descontoCupom > 0 ? `<div><span>Cupom aplicado</span><strong>− ${moedaOperacao(p.descontoCupom)}</strong></div>` : ""}` : ""}<div><span>Total</span><strong>${moedaOperacao(p.total)}</strong></div>${p.recebido > 0 ? `<div><span>Pago</span><strong>${moedaOperacao(p.recebido)}</strong></div>` : ""}<div class="pagamento-saldo"><span>Falta pagar</span><strong>${moedaOperacao(p.saldo)}</strong></div>${p.dinheiroPrevisto > 0 ? `<small>${moedaOperacao(p.dinheiroPrevisto)} em ${p.mesa ? "dinheiro no balcão" : p.tipo === "Entrega" ? "dinheiro na entrega" : "dinheiro na retirada"} · ainda não recebido</small>` : ""}</div>`;
}
async function montarPagamentoAntecipadoUI(box, credencial, aoPagar, aoVoltar, opcoesMesa = {}) {
  box.classList.add("pagamento-online-ui", "pagamento-cliente-ui");
  box.textContent = "Preparando pagamento…";
  let ocupado = false,
    finalizado = false,
    pedido,
    cobranca,
    editor = null,
    dividir = false,
    assinatura = "",
    ultimaConsulta = 0,
    intervaloConsulta = 12000;
  const tentativas = new Map();
  const dinheiroPermitido = (p) =>
    p.modo === "online_dinheiro" || (!opcoesMesa.beneficiosMesa && p.modo === "opcional");
  function abrirBanco(c) {
    const url = new URL(c.url, location.href);
    if (
      url.origin === new URL(document.baseURI).origin &&
      url.pathname === "/tests/pagamentos-banco.html"
    )
      url.searchParams.set("retorno", window.top.location.href);
    window.top.location.assign(url.href);
  }
  function erroTela(e) {
    const erro =
      editor?.querySelector("[data-erro-pagamento]") || box.querySelector("[data-erro-pagamento]");
    if (erro) erro.textContent = e.message;
  }
  async function trocar() {
    if (ocupado) return;
    ocupado = true;
    box.querySelectorAll("button").forEach((b) => (b.disabled = true));
    try {
      await chamarPagamentoOnlineUI("trocarCobranca", credencial);
      tentativas.clear();
      assinatura = "";
    } catch (e) {
      erroTela(e);
    } finally {
      ocupado = false;
      box.querySelectorAll("button").forEach((b) => (b.disabled = false));
    }
    await conferir();
  }
  function incluirCupomMesa(escolhas, p) {
    if (!opcoesMesa.beneficiosMesa || p.recebido || p.dinheiroPrevisto) return;
    const detalhes = document.createElement("details");
    detalhes.className = "auto-cupom-pagamento";
    detalhes.innerHTML = `<summary>${p.codigoCupom ? "Alterar cupom" : "Tem cupom?"}</summary>
      <div class="auto-cupom-pagamento-area"><label for="cupom-pagamento-mesa">Código do cupom</label>
      <input id="cupom-pagamento-mesa" type="text" maxlength="80" autocomplete="off" value="${escaparOperacao(p.codigoCupom || "")}">
      <button type="button" data-aplicar>Aplicar cupom</button>${p.codigoCupom ? '<button type="button" data-remover>Remover cupom</button>' : ""}</div>`;
    const editar = (codigoCupom) => conferir("beneficiosMesa", { codigoCupom });
    detalhes.querySelector("[data-aplicar]").onclick = () => {
      const codigo = detalhes.querySelector("input").value.trim();
      if (!codigo) return erroTela(Error("Informe o código do cupom."));
      editar(codigo);
    };
    if (p.codigoCupom) detalhes.querySelector("[data-remover]").onclick = () => editar("");
    escolhas.append(detalhes);
  }
  function renderizar() {
    editor?.closest("dialog")?.close();
    editor = null;
    const p = pedido;
    box.innerHTML = `<div class="pagamento-boas-vindas"><img src="images/personagens-pedrao/mago-tranquilo.webp" alt=""><div><strong>Como deseja pagar?</strong></div></div>${resumoPagamentoClienteUI(p)}${p.ambiente === "sandbox" ? '<small class="pagamento-online-teste">Teste · sem cobrança real</small>' : ""}<div data-escolhas></div><p data-erro-pagamento role="status"></p>`;
    const escolhas = box.querySelector("[data-escolhas]");
    if (cobranca) {
      escolhas.innerHTML = `<div class="pagamento-cobranca-resumo"><strong>${escaparOperacao(cobranca.forma || "Pagamento online")} · ${moedaOperacao(cobranca.valor)}</strong><p>Aguardando confirmação automática do pagamento.</p></div><div class="pagamento-acoes-compactas"><button type="button" data-continuar ${cobranca.trocando ? "hidden" : ""}>Continuar pagamento</button><button type="button" data-trocar>Trocar pagamento</button></div>`;
      escolhas.querySelector("[data-continuar]").onclick = () => abrirBanco(cobranca);
      escolhas.querySelector("[data-trocar]").onclick = trocar;
      return;
    }
    if (p.dinheiroPrevisto > 0) {
      const nome = opcoesMesa.nome ? ` e o nome ${escaparOperacao(opcoesMesa.nome)}` : "";
      escolhas.innerHTML = `<p class="pagamento-regra">${p.mesa ? `Pague ${moedaOperacao(p.dinheiroPrevisto)} no balcão e informe a Mesa ${Number(p.mesa)}${nome}. O pedido segue para a cozinha após a confirmação do pagamento.` : p.tipo === "Entrega" ? "O dinheiro será recebido na entrega." : "Pague na retirada."}</p><button type="button" data-alterar-dinheiro>Trocar pagamento</button>`;
      escolhas.querySelector("[data-alterar-dinheiro]").onclick = async () => {
        if (ocupado) return;
        ocupado = true;
        try {
          await chamarPagamentoOnlineUI("balcao", { ...credencial, valor: 0 });
          assinatura = "";
        } catch (e) {
          erroTela(e);
        } finally {
          ocupado = false;
        }
        await conferir();
      };
      if ((p.saldoOnline ?? p.saldo) <= 0) return;
    }
    incluirCupomMesa(escolhas, p);
    if (!p.saldo && p.beneficiosMesaPendentes) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = "Confirmar pedido";
      b.onclick = () => conferir("quitarBeneficios");
      escolhas.append(b);
      return;
    }
    const opcoes = document.createElement("div");
    opcoes.className = "pagamento-escolha-modo";
    opcoes.innerHTML =
      '<button type="button" data-unica>Pagar tudo junto</button><button type="button" data-multipla>Mais de uma forma de pagamento</button>';
    escolhas.append(opcoes);
    const abrirFormas = (multipla) => {
      if (ocupado || editor?.closest("dialog")?.open) return;
      dividir = multipla;
      const titulo = multipla ? "Mais de uma forma" : "Pagar tudo junto";
      if (opcoesMesa.beneficiosMesa) {
        const dialog = abrirJanelaMesaAutoUI("formas-pagamento-mesa-ui", titulo, () => !ocupado);
        if (!dialog) return;
        editor = dialog.querySelector(".auto-dialogo-mesa-conteudo");
      } else editor = janelaProducaoOperacao("formas-pagamento-cliente-ui", titulo);
      editor.classList.add("pagamento-online-ui", "pagamento-cliente-ui");
      renderizarFormas();
    };
    opcoes.querySelector("[data-unica]").onclick = () => abrirFormas(false);
    opcoes.querySelector("[data-multipla]").onclick = () => abrirFormas(true);
  }
  function renderizarFormas() {
    const p = pedido,
      nomeDinheiro = textoDinheiroPagamentoUI(p);
    const formas = ["Pix", "Crédito", "Débito", ...(dinheiroPermitido(p) ? ["Dinheiro"] : [])];
    const area = document.createElement("div");
    area.innerHTML = `<div class="pagamento-formas-lista ${dividir ? "pagamento-dividido" : "pagamento-total"}">${formas
      .map((forma, i) => {
        const disponivel =
          forma === "Dinheiro" || (p.formasOnline || ["Pix", "Crédito"]).includes(forma);
        const limite = forma === "Dinheiro" ? p.saldo : (p.saldoOnline ?? p.saldo);
        const nome = forma === "Dinheiro" ? nomeDinheiro : forma;
        return `<div class="pagamento-forma-linha">${dividir ? `<label for="valor-parte-${i}">${nome}<input id="valor-parte-${i}" type="number" step="0.01" min="0.01" max="${limite}" placeholder="0,00" inputmode="decimal" data-valor="${forma}" ${disponivel ? "" : "disabled"}></label>` : ""}<button type="button" data-forma="${forma}" ${!disponivel || limite <= 0 ? "disabled" : ""}>${nome}</button>${disponivel ? "" : "<small>Indisponível</small>"}</div>`;
      })
      .join("")}</div>`;
    editor.innerHTML = resumoPagamentoClienteUI(p);
    editor.append(area);
    const erro = document.createElement("p");
    erro.dataset.erroPagamento = "";
    erro.setAttribute("role", "status");
    editor.append(erro);
    for (const botao of area.querySelectorAll("[data-forma]"))
      botao.onclick = async () => {
        if (ocupado) return;
        const forma = botao.dataset.forma,
          limite = forma === "Dinheiro" ? p.saldo : (p.saldoOnline ?? p.saldo);
        const valor = dividir
          ? Number(area.querySelector(`[data-valor="${forma}"]`).value)
          : limite;
        if (!(valor > 0 && Math.round(valor * 100) <= Math.round(limite * 100)))
          return erroTela(Error("Informe o valor desta parte, dentro do saldo disponível."));
        ocupado = true;
        box.querySelectorAll("button").forEach((b) => (b.disabled = true));
        try {
          if (forma === "Dinheiro")
            await chamarPagamentoOnlineUI("balcao", { ...credencial, valor });
          else {
            const chave = forma + "|" + Math.round(valor * 100);
            if (!tentativas.has(chave)) tentativas.set(chave, chavePagamentoOnlineUI());
            const r = await chamarPagamentoOnlineUI("criarCobranca", {
              ...credencial,
              valor,
              forma,
              chaveCobranca: tentativas.get(chave),
            });
            if (r.cobranca && box.isConnected && box.closest("dialog")?.open !== false) {
              abrirBanco(r.cobranca);
              return;
            }
          }
          assinatura = "";
        } catch (e) {
          erroTela(e);
        } finally {
          ocupado = false;
          box.querySelectorAll("button").forEach((b) => {
            const f = b.dataset.forma;
            b.disabled =
              !!f &&
              (f === "Dinheiro"
                ? p.saldo <= 0
                : (p.saldoOnline ?? p.saldo) <= 0 ||
                  !(p.formasOnline || ["Pix", "Crédito"]).includes(f));
          });
        }
        await conferir();
      };
  }
  async function conferir(acao = "estado", dados = {}) {
    if (ocupado || finalizado || !box.isConnected) return;
    ocupado = true;
    ultimaConsulta = Date.now();
    try {
      const r = await chamarPagamentoOnlineUI(acao, { ...credencial, ...dados });
      if (!box.isConnected) return;
      pedido = r.pedido;
      cobranca = r.cobranca || null;
      opcoesMesa.aoAtualizar?.(pedido);
      if (pedido.cancelado) {
        finalizado = true;
        box.textContent = "Pedido cancelado. Confira com a loja os valores já pagos.";
        return;
      }
      if (
        pedido.enviadoCozinha &&
        (pedido.quitado ||
          (pedido.tipo === "Entrega" && pedido.dinheiroPrevisto > 0 && pedido.saldoOnline === 0))
      ) {
        finalizado = true;
        box.innerHTML = `<div class="pagamento-online-sucesso"><img src="images/personagens-pedrao/mago-pedido-confirmado.webp" alt=""><h3>✓ Pedido enviado para a cozinha</h3><p>${pedido.quitado ? "Pagamento confirmado." : moedaOperacao(pedido.saldo) + " em dinheiro na entrega."}</p></div>`;
        aoPagar?.(pedido);
        return;
      }
      if (pedido.quitado && !pedido.beneficiosMesaPendentes) {
        box.textContent = "Pagamento recebido. A loja está liberando seu pedido.";
        return;
      }
      const nova = JSON.stringify([
        pedido.total,
        pedido.recebido,
        pedido.saldo,
        pedido.dinheiroPrevisto,
        pedido.codigoCupom,
        pedido.descontoCupom,
        pedido.descontoFidelidade,
        cobranca,
      ]);
      if (nova !== assinatura) {
        intervaloConsulta = 12000;
        if (!cobranca) tentativas.clear();
        assinatura = nova;
        renderizar();
      }
    } catch (e) {
      if (!box.querySelector("[data-escolhas]")) {
        box.textContent = e.message;
        const b = document.createElement("button");
        b.textContent = "Tentar novamente";
        b.onclick = () => conferir(opcoesMesa.beneficiosMesa ? "beneficiosMesa" : "estado");
        box.append(b);
      } else erroTela(e);
    } finally {
      ocupado = false;
    }
  }
  await conferir(opcoesMesa.beneficiosMesa ? "beneficiosMesa" : "estado");
  const voltar = () => {
    if (
      !document.hidden &&
      (cobranca || pedido?.dinheiroPrevisto) &&
      Date.now() - ultimaConsulta >= 4000
    )
      conferir();
  };
  const limpar = () => {
    clearInterval(timer);
    editor?.closest("dialog")?.close();
    document.removeEventListener("visibilitychange", voltar);
    window.removeEventListener("focus", voltar);
  };
  const timer = setInterval(() => {
    if (!box.isConnected || finalizado) limpar();
    else if (
      !document.hidden &&
      (cobranca || pedido?.dinheiroPrevisto) &&
      Date.now() - ultimaConsulta >= intervaloConsulta
    ) {
      intervaloConsulta = Math.min(intervaloConsulta * 2, 48000);
      conferir();
    }
  }, 12000);
  document.addEventListener("visibilitychange", voltar);
  window.addEventListener("focus", voltar);
  box.closest("dialog")?.addEventListener("close", limpar, { once: true });
}

async function consultarIntegracaoPagamentoOnlineUI(fetchHttp = fetch) {
  try {
    const r = await fetchHttp("/api/pagamentos-online", { cache: "no-store" });
    if (!r.ok)
      return {
        disponivel: false,
        pagamentosOnline: false,
        aviso:
          r.status === 404
            ? "Nesta prévia local, você pode conhecer os modos. Para configurar os pagamentos, abra o sistema pelo servidor do projeto."
            : "Não foi possível conferir os pagamentos agora. Os modos estão disponíveis para consulta; tente novamente para configurar.",
      };
    const dados = await r.json();
    if (typeof dados?.disponivel !== "boolean" || typeof dados.pagamentosOnline !== "boolean")
      throw Error("Resposta inválida");
    return dados;
  } catch {
    return {
      disponivel: false,
      pagamentosOnline: false,
      aviso:
        "Não foi possível conectar ao serviço de pagamentos nesta página. Você pode conhecer os modos abaixo; a ativação aguarda a configuração e a conexão com o PagBank.",
    };
  }
}
function abrirAjudaModosPagamentoUI(avisoIntegracao) {
  const box = janelaProducaoOperacao("ajuda-modos-pagamento-ui", "Como funcionam os pagamentos");
  box.classList.add("pagamento-online-ui");
  box.innerHTML =
    '<p>Escolha um modo para o site e outro para o QR das mesas. As duas configurações são independentes.</p><div class="pagamento-online-resumo"><strong>Normal</strong><p>Recebimento pelo funcionário, como hoje.</p></div><div class="pagamento-online-resumo"><strong>Online opcional</strong><p>O cliente escolhe pagar online ou com o funcionário.</p></div><div class="pagamento-online-resumo"><strong>Online + dinheiro</strong><p>O cliente paga pelo celular ou escolhe dinheiro. Na entrega, o dinheiro fica a receber pelo entregador: quando a parte online estiver paga, o pedido pode ir à cozinha. Na retirada e no QR, o preparo aguarda receber no balcão. O funcionário pode registrar a forma realmente usada.</p></div><div class="pagamento-online-resumo"><strong>Somente online</strong><p>O cliente precisa pagar pelo celular antes do preparo.</p></div><p>Pagamentos por partes reduzem o saldo somente após a confirmação. Escolher dinheiro não registra recebimento.</p><p>Pagar não desocupa a mesa. Use “Desocupar mesa” no painel quando os clientes saírem; o histórico é preservado.</p>';
  if (avisoIntegracao) {
    const aviso = document.createElement("p");
    aviso.textContent = avisoIntegracao;
    box.append(aviso);
  }
}
async function abrirConfiguracaoPagamentosUI() {
  const box = janelaProducaoOperacao("config-pagamentos-ui", "Pagamentos");
  box.classList.add("pagamento-online-ui");
  box.textContent = "Carregando…";
  try {
    const [integracao, loja] = await Promise.allSettled([
      consultarIntegracaoPagamentoOnlineUI(),
      db.collection("config").doc("loja").get(),
    ]);
    if (!box.isConnected) return;
    const dados =
        integracao.status === "fulfilled"
          ? integracao.value
          : { disponivel: false, pagamentosOnline: false },
      config = loja.status === "fulfilled" ? loja.value.data() || {} : {},
      podeSalvar = dados.disponivel === true && loja.status === "fulfilled",
      avisoIntegracao =
        dados.aviso ||
        (dados.pagamentosOnline
          ? dados.ambiente === "sandbox"
            ? "PagBank em testes. Nenhuma cobrança real."
            : "PagBank configurado para pagamentos reais."
          : "PagBank ainda não configurado. Os modos online serão liberados após a configuração e os testes.");
    box.innerHTML = `<div class="pagamento-modos-titulo-ui"><strong>Modos de pagamento</strong><button type="button" class="pagamento-modos-ajuda-ui" data-ajuda-modos aria-label="Entender os modos de pagamento" aria-haspopup="dialog">?</button></div><p role="status">${dados.aviso ? "Serviço de pagamentos indisponível nesta página." : dados.pagamentosOnline ? (dados.ambiente === "sandbox" ? "PagBank em testes · sem cobrança real" : "PagBank conectado") : "PagBank não configurado"}</p>${loja.status === "rejected" ? '<p role="status">Não foi possível carregar os modos salvos da loja. Confira sua conexão e reabra esta janela antes de fazer alterações.</p>' : ""}<form>${[
      ["site", "Site · entrega, retirada e local"],
      ["mesa", "Autoatendimento · QR das mesas"],
    ]
      .map(
        ([canal, nome]) =>
          `<label>${nome}<select data-canal="${canal}" ${loja.status === "rejected" ? "disabled" : ""}>${[
            ["normal", "Normal"],
            ["opcional", "Online opcional"],
            ["online_dinheiro", "Online + dinheiro"],
            ["somente_online", "Somente online"],
          ]
            .map(
              ([v, texto]) =>
                `<option value="${v}" ${modoPagamentoLojaUI(config, canal) === v ? "selected" : ""} ${!dados.pagamentosOnline && v !== "normal" ? "disabled" : ""}>${texto}</option>`,
            )
            .join("")}</select></label>`,
      )
      .join(
        "",
      )}<button type="submit" ${podeSalvar ? "" : "disabled"}>Salvar modos de pagamento</button></form><p data-status role="status"></p>`;
    box.querySelector("[data-ajuda-modos]").onclick = () =>
      abrirAjudaModosPagamentoUI(avisoIntegracao);
    box.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      if (!podeSalvar) return;
      const b = box.querySelector('button[type="submit"]');
      b.disabled = true;
      try {
        const modos = Object.fromEntries(
          [...box.querySelectorAll("[data-canal]")].map((s) => [s.dataset.canal, s.value]),
        );
        await chamarPagamentoOnlineUI("configurar", { modos }, true);
        box.querySelector("[data-status]").textContent = "Modos de pagamento atualizados.";
      } catch (erro) {
        box.querySelector("[data-status]").textContent = erro.message;
      } finally {
        b.disabled = false;
      }
    };
  } catch {
    box.textContent =
      "Não foi possível conferir a integração de pagamentos. Reabra esta janela para tentar novamente.";
  }
}
async function abrirPagamentosPendentesUI() {
  const box = janelaProducaoOperacao("pagamentos-pendentes-ui", "Pagamentos pendentes");
  if (box.getAttribute("aria-busy") === "true") return;
  box.setAttribute("aria-busy", "true");
  box.classList.add("pagamento-online-ui");
  box.innerHTML = htmlCarregandoUI("Carregando pedidos…");
  try {
    const { pedidos } = await chamarPagamentoOnlineUI("pendentes", {}, true);
    box.replaceChildren();
    const ajuda = document.createElement("p");
    ajuda.textContent =
      "Valores ainda não recebidos: balcão ou dinheiro na entrega. Confirme somente depois de receber.";
    box.append(ajuda);
    if (!pedidos.length) ajuda.textContent = "Nenhum pagamento pendente.";
    for (const p of pedidos) {
      const b = document.createElement("button");
      b.textContent = `#${p.numero} · ${p.nome}${p.mesa ? " · Mesa " + p.mesa : " · " + p.tipo} · ${p.tipo === "Entrega" ? "Receber na entrega " : "Receber "}${moedaOperacao(p.saldo)}`;
      b.onclick = () => abrirRecebimentoAntecipadoUI(p);
      box.append(b);
    }
    const atualizar = document.createElement("button");
    atualizar.textContent = "Atualizar pedidos";
    atualizar.onclick = abrirPagamentosPendentesUI;
    box.append(atualizar);
  } catch (erro) {
    box.textContent = erro.message;
  } finally {
    box.removeAttribute("aria-busy");
  }
}
async function abrirResumoPedidoAntecipadoUI(pedidoId) {
  const box = janelaProducaoOperacao("resumo-antecipado-ui", "Pedido com pagamento antecipado");
  box.classList.add("pagamento-online-ui");
  box.textContent = "Conferindo pedido…";
  try {
    const { pedido: p } = await chamarPagamentoOnlineUI("estado", { pedidoId }, true);
    box.innerHTML = `<div class="pagamento-online-resumo"><strong>Pedido #${escaparOperacao(p.numero)} · ${escaparOperacao(p.nome)}</strong><span>Total ${moedaOperacao(p.total)}</span><span>Confirmado ${moedaOperacao(p.recebido)}</span><strong>${p.quitado ? "✓ Pago · enviado à cozinha" : "Falta receber " + moedaOperacao(p.saldo)}</strong></div><div data-itens></div>`;
    for (const i of p.itens) {
      const linha = document.createElement("p");
      linha.textContent = `${i.quantidade || i.qtd || 1} × ${i.nome}`;
      box.querySelector("[data-itens]").append(linha);
    }
    if ((p.balcao || p.onlineContaMesa) && !p.quitado) {
      const b = document.createElement("button");
      b.textContent = "Receber no balcão";
      b.onclick = () => abrirRecebimentoAntecipadoUI(p);
      box.append(b);
    } else if (!p.quitado) {
      const texto = document.createElement("p");
      texto.textContent = "Aguardando o cliente concluir o pagamento ou escolher dinheiro.";
      box.append(texto);
    }
  } catch (erro) {
    box.textContent = erro.message;
  }
}
function abrirRecebimentoAntecipadoUI(p) {
  const box = janelaProducaoOperacao("receber-antecipado-ui", `Receber pedido #${p.numero}`);
  box.classList.add("pagamento-online-ui");
  let chave = chavePagamentoOnlineUI();
  box.innerHTML = `<div class="pagamento-online-resumo"><strong>${escaparOperacao(p.nome)}${p.mesa ? " · Mesa " + p.mesa : ""}</strong><span>Total ${moedaOperacao(p.total)}</span><strong>Falta receber ${moedaOperacao(p.saldo)}</strong></div><div data-itens></div><button type="button" data-dinheiro>Dinheiro</button><button type="button" data-outra>Outra forma</button><form><label data-forma-label hidden>Forma recebida<select data-forma><option>Dinheiro</option><option>Pix</option><option>Débito</option><option>Crédito</option></select></label><label>Valor recebido (R$)<input data-valor type="number" min="0.01" step="0.01" inputmode="decimal" max="${p.saldo}" value="${p.saldo}" required></label><p>Confirme somente depois de receber. Pix e cartão no balcão são conferidos por você.</p><button type="submit">Confirmar recebimento em dinheiro</button></form><p role="status" data-status></p>`;
  for (const i of p.itens) {
    const linha = document.createElement("p");
    linha.textContent = `${i.quantidade || i.qtd || 1} × ${i.nome}`;
    box.querySelector("[data-itens]").append(linha);
  }
  const select = box.querySelector("[data-forma]"),
    submit = box.querySelector('button[type="submit"]');
  const atualizar = () => {
    if (!submit.disabled) submit.textContent = "Confirmar recebimento · " + select.value;
  };
  box.querySelector("[data-dinheiro]").onclick = () => {
    select.value = "Dinheiro";
    box.querySelector("[data-forma-label]").hidden = true;
    atualizar();
  };
  box.querySelector("[data-outra]").onclick = () => {
    box.querySelector("[data-forma-label]").hidden = false;
    select.focus();
  };
  select.onchange = atualizar;
  box.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    submit.setAttribute("aria-busy", "true");
    submit.textContent = "Registrando recebimento…";
    box.querySelector("[data-status]").textContent = submit.textContent;
    try {
      const { pedido } = await chamarPagamentoOnlineUI(
        "confirmarBalcao",
        {
          pedidoId: p.pedidoId,
          chaveRecebimento: chave,
          valor: Number(box.querySelector("[data-valor]").value),
          forma: select.value,
        },
        true,
      );
      chave = chavePagamentoOnlineUI();
      if (pedido.quitado)
        box.innerHTML =
          '<div class="pagamento-online-sucesso">✓ Recebimento confirmado. Pedido enviado para a cozinha.</div>';
      else abrirRecebimentoAntecipadoUI(pedido);
    } catch (erro) {
      box.querySelector("[data-status]").textContent = erro.message;
      submit.disabled = false;
      submit.removeAttribute("aria-busy");
      atualizar();
    }
  };
}
async function acompanharBotoesPagamentoOnlineUI() {
  if (!document.querySelector("[data-pagamentos-pendentes]")) return;
  if (typeof inicializacaoEquipeProtegidaUI !== "undefined") await inicializacaoEquipeProtegidaUI;
  if (document.body?.classList.contains("ambiente-local-pagina-ui")) return;
  db.collection("config")
    .doc("loja")
    .onSnapshot((s) => {
      const c = s.data() || {},
        ativo = ["site", "mesa"].some((canal) => modoPagamentoLojaUI(c, canal) !== "normal");
      modoMesaAntecipadoAtivoUI = modoPagamentoLojaUI(c, "mesa") !== "normal";
      document
        .querySelectorAll("[data-desocupar-mesa]")
        .forEach((b) => (b.hidden = !modoMesaAntecipadoAtivoUI));
      document.querySelectorAll("[data-pagamentos-pendentes]").forEach((b) => (b.hidden = !ativo));
    });
}
document.addEventListener("DOMContentLoaded", acompanharBotoesPagamentoOnlineUI);
