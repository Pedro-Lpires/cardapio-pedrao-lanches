/* Fechamento manual do cardápio público. A conta continua disponível. */
"use strict";
let estadoLojaPublicaUI = "carregando";
let pararLojaPublicaUI = null;
let configLojaPublicaUI = {};
let lojaConfirmadaPeloServidorUI = false;
let catalogoConfirmadoLojaUI = "aberta";
let consultaCatalogoLojaUI;
let prazoLojaPublicaUI;
let geracaoLojaPublicaUI = 0;
function conferirHorarioLojaPublicaUI() {
  if (!lojaConfirmadaPeloServidorUI) return;
  atualizarTiposPedidoLojaUI();
  if (typeof atualizarPrecosCardapioLojaUI === "function") atualizarPrecosCardapioLojaUI();
  if (typeof atualizarPagamentoSiteUI === "function") atualizarPagamentoSiteUI(configLojaPublicaUI);
  atualizarEstadoLojaPublicaUI(
    estadoCanalLojaUI(configLojaPublicaUI, "site").aberta ? catalogoConfirmadoLojaUI : "fechada",
  );
}

function atualizarEstadoLojaPublicaUI(estado) {
  estadoLojaPublicaUI = estado;
  lojaAberta = estado === "aberta";
  document.body.classList.toggle("loja-fechada-ui", !lojaAberta);
  const faixa = document.getElementById("aviso-loja-fechada-ui");
  if (faixa) {
    faixa.hidden = lojaAberta || estado === "fechada";
    faixa.textContent =
      estado === "fechada"
        ? "Estamos fechados. Novos pedidos estão indisponíveis; sua conta continua acessível."
        : estado === "carregando"
          ? "Conferindo se a loja está aberta…"
          : "Não foi possível conferir a loja. Aguarde a conexão para fazer seu pedido.";
  }
  if (typeof atualizarHorarioFuncionamento === "function") atualizarHorarioFuncionamento();
}

function permitirPedidoLojaUI() {
  if (estadoLojaPublicaUI === "aberta") return true;
  // Um clique repetido não cria uma fila de avisos iguais.
  if (!document.querySelector("dialog.aviso-ui[open]")) {
    const fechada = estadoLojaPublicaUI === "fechada";
    mostrarAvisoUI(
      fechada
        ? "A cozinha está descansando! Volte quando a loja abrir para montar e enviar seu pedido. Você pode acessar sua conta normalmente."
        : estadoLojaPublicaUI === "carregando"
          ? "Estamos conferindo se a loja está aberta. Aguarde um instante."
          : "Não conseguimos confirmar se a loja está aberta. Tente novamente quando a conexão voltar.",
      fechada ? "lojaFechada" : "conferir",
    );
  }
  return false;
}

function atualizarTiposPedidoLojaUI() {
  document.querySelectorAll?.('input[name="tipo"]').forEach((input) => {
    const disponivel = tipoPedidoDisponivelLojaUI(configLojaPublicaUI, input.value);
    input.disabled = !disponivel;
    if (!disponivel) input.checked = false;
    const label = input.closest("label");
    label?.classList.toggle("tipo-indisponivel-ui", !disponivel);
    let aviso = label?.querySelector(".tipo-status-ui");
    if (label && !aviso) {
      aviso = document.createElement("small");
      aviso.className = "tipo-status-ui";
      aviso.textContent = "✕ Indisponível";
      label.append(aviso);
    }
    if (aviso) aviso.hidden = disponivel;
  });
}

function permitirTipoPedidoLojaUI(tipo) {
  if (tipoPedidoDisponivelLojaUI(configLojaPublicaUI, tipo)) return true;
  mostrarAvisoUI(
    "Este tipo de pedido está indisponível. Escolha outra modalidade no carrinho.",
    "conferir",
  );
  return false;
}

async function conferirLojaNaTransacaoUI(transacao, tipo, itens = []) {
  const doc = await transacao.get(db.collection("config").doc("loja"));
  if (!estadoCanalLojaUI(doc.exists ? doc.data() : {}, "site").aberta) {
    const erro = new Error("A loja fechou antes da confirmação do pedido.");
    erro.code = "LOJA_FECHADA";
    throw erro;
  }
  if (tipo && !tipoPedidoDisponivelLojaUI(doc.exists ? doc.data() : {}, tipo)) {
    const erro = new Error("Este tipo de pedido ficou indisponível. Escolha outra modalidade.");
    erro.code = "TIPO_INDISPONIVEL";
    throw erro;
  }
  const cardapio = cardapioNoiteLojaUI(doc.exists ? doc.data() : {});
  if (cardapio && itens.some((item) => !varianteNoCardapioLojaUI(item, cardapio)))
    throw new Error("O cardápio desta noite mudou. Confira os itens do carrinho.");
}

async function salvarPedidoLojaAbertaUI(ref, pedido) {
  // A leitura participa da gravação: se o ADM fechar durante o envio,
  // a transação é refeita e não grava o pedido nem consome o cupom.
  await db.runTransaction(async (t) => {
    await conferirLojaNaTransacaoUI(t, pedido.tipo, pedido.itens);
    if ((await t.get(ref)).exists) return;
    const registrarUso = await prepararUsoCupomAtomicoOperacao(
      t,
      pedido.cupomDescontoCodigo,
      pedido.clienteId,
      ref.path,
      typeof contextoCupomPedidoRankUI === "function" ? contextoCupomPedidoRankUI(pedido) : null,
    );
    const beneficio =
      typeof prepararBeneficioEntregaUI === "function"
        ? await prepararBeneficioEntregaUI(t, pedido, "reservar")
        : { patch: {}, salvar: () => {} };
    registrarUso();
    beneficio.salvar();
    t.set(
      ref,
      typeof patchIndiceFinanceiroOperacao === "function"
        ? patchIndiceFinanceiroOperacao({}, { ...pedido, ...beneficio.patch })
        : { ...pedido, ...beneficio.patch },
    );
  });
}

function interromperAcompanhamentoLojaPublicaUI() {
  geracaoLojaPublicaUI++;
  clearTimeout(prazoLojaPublicaUI);
  pararLojaPublicaUI?.();
  pararLojaPublicaUI = null;
  lojaConfirmadaPeloServidorUI = false;
}
function acompanharLojaPublicaUI() {
  if (pararLojaPublicaUI) return;
  const geracao = ++geracaoLojaPublicaUI;
  prazoLojaPublicaUI = setTimeout(() => {
    if (geracao === geracaoLojaPublicaUI && !lojaConfirmadaPeloServidorUI)
      atualizarEstadoLojaPublicaUI("indisponivel");
  }, 8000);
  pararLojaPublicaUI = db
    .collection("config")
    .doc("loja")
    .onSnapshot(
      { includeMetadataChanges: true },
      (doc) => {
        if (geracao !== geracaoLojaPublicaUI) return;
        if (doc.metadata?.fromCache) {
          if (lojaConfirmadaPeloServidorUI) atualizarEstadoLojaPublicaUI("indisponivel");
          lojaConfirmadaPeloServidorUI = false;
          return;
        }
        clearTimeout(prazoLojaPublicaUI);
        lojaConfirmadaPeloServidorUI = doc.exists;
        if (!doc.exists) return atualizarEstadoLojaPublicaUI("indisponivel");
        configLojaPublicaUI = doc.data();
        if (typeof atualizarCatalogoSiteUI === "function") {
          const carga = atualizarCatalogoSiteUI(configLojaPublicaUI.versaoCatalogo);
          if (carga && carga !== consultaCatalogoLojaUI) {
            consultaCatalogoLojaUI = carga;
            catalogoConfirmadoLojaUI = "carregando";
            void carga.then((confirmado) => {
              if (consultaCatalogoLojaUI !== carga) return;
              catalogoConfirmadoLojaUI = confirmado ? "aberta" : "indisponivel";
              conferirHorarioLojaPublicaUI();
            });
          }
        }
        conferirHorarioLojaPublicaUI();
        if (typeof atualizarDestaquesLojaUI === "function")
          atualizarDestaquesLojaUI(configLojaPublicaUI);
      },
      () => {
        if (geracao !== geracaoLojaPublicaUI) return;
        interromperAcompanhamentoLojaPublicaUI();
        atualizarEstadoLojaPublicaUI("indisponivel");
        if (!consultaCatalogoLojaUI && typeof atualizarCatalogoSiteUI === "function")
          atualizarCatalogoSiteUI("inicial", false);
      },
    );
}
document.addEventListener("DOMContentLoaded", () => {
  if (!document.getElementById("tela-inicio")) return;
  const faixa = document.createElement("p");
  faixa.id = "aviso-loja-fechada-ui";
  faixa.setAttribute("role", "status");
  document.querySelector(".abas-navegacao").before(faixa);
  atualizarEstadoLojaPublicaUI("carregando");
  acompanharLojaPublicaUI();
  setInterval(() => {
    if (["aberta", "fechada"].includes(estadoLojaPublicaUI)) conferirHorarioLojaPublicaUI();
  }, 15000);
  const areasCompra =
    "#tela-inicio, #tela-finalizar, #busca-produto, .abas-navegacao, .header-loja a, " +
    '.menu-inferior button:not([onclick*="perfil"]), #modal-produto, #modal-carrinho, ' +
    "#modal-molhos, #checkout-entrega-ui, .janela-acrescimos-ui";
  const bloquear = (evento) => {
    if (estadoLojaPublicaUI === "aberta" || ["Escape", "Tab"].includes(evento.key)) return;
    if (
      evento.target.closest?.(
        '.ui-x, .ui-voltar, [aria-label^="Fechar"], button[onclick^="fechar"], a[data-privacidade-ui]',
      )
    )
      return;
    if (!evento.target.closest?.(areasCompra)) return;
    evento.preventDefault();
    evento.stopImmediatePropagation();
    permitirPedidoLojaUI();
  };
  document.addEventListener("click", bloquear, true);
  document.addEventListener("keydown", bloquear, true);
  document.addEventListener("submit", bloquear, true);
  document.addEventListener("beforeinput", bloquear, true);
});
function retomarAcompanhamentoLojaPublicaUI() {
  if (!document.getElementById("tela-inicio")) return;
  interromperAcompanhamentoLojaPublicaUI();
  atualizarEstadoLojaPublicaUI("carregando");
  acompanharLojaPublicaUI();
}
window.addEventListener("pagehide", interromperAcompanhamentoLojaPublicaUI);
window.addEventListener("offline", () => {
  if (!document.getElementById("tela-inicio")) return;
  interromperAcompanhamentoLojaPublicaUI();
  atualizarEstadoLojaPublicaUI("indisponivel");
});
window.addEventListener("online", retomarAcompanhamentoLojaPublicaUI);
window.addEventListener("pageshow", (evento) => {
  if (evento.persisted) retomarAcompanhamentoLojaPublicaUI();
});
