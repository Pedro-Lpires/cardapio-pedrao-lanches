/**
 * Administração: pedidos, clientes, cardápio, cupons e cadastros. As funções são chamadas pelos botões de admin.html.
 *
 * Organização e caminhos: consulte GUIA-DO-CODIGO.md.
 */

let vendasFirebase = [];
let periodoAtualAdmin = "hoje";
const firebaseConfig = globalThis.firebaseConfigPreview ?? {
  apiKey: "AIzaSyD2ZQbBk5zTlkwh91cQ3HF-ZBpXzFE3IQk",
  authDomain: "pedrao-lanches.firebaseapp.com",
  projectId: "pedrao-lanches",
  storageBucket: "pedrao-lanches.firebasestorage.app",
  messagingSenderId: "642954187872",
  appId: "1:642954187872:web:38efbecf53357e57b0df05",
};

firebase.initializeApp(firebaseConfig);
const db = typeof dbEquipeProtegidaUI === "function" ? dbEquipeProtegidaUI() : firebase.firestore();

let pararPedidosAdmin = null;
let chaveConsultaPedidosAdmin = "";
let viradaPedidosAdmin = null;
let versaoConsultaPedidosAdmin = 0;
async function consultarPedidosPeriodoAdmin(periodo = "hoje") {
  const versao = ++versaoConsultaPedidosAdmin;
  if (typeof inicializacaoEquipeProtegidaUI !== "undefined") await inicializacaoEquipeProtegidaUI;
  if (versao !== versaoConsultaPedidosAdmin) return;
  if (
    typeof equipeProtegidaAtivaUI === "function" &&
    equipeProtegidaAtivaUI() &&
    (typeof perfilEquipeProtegidaUI === "undefined" || perfilEquipeProtegidaUI?.admin !== true)
  )
    return;
  const agora = new Date();
  const janela = janelaOperacionalOperacao();
  let inicio = janela.inicio;
  if (periodo === "semana") {
    const data = new Date(janela.inicio);
    data.setDate(data.getDate() - data.getDay());
    inicio = data.getTime();
  } else if (periodo === "mes") {
    const data = new Date(janela.inicio);
    data.setDate(1);
    inicio = data.getTime();
  }
  const chave = periodo + ":" + inicio;
  if (chave === chaveConsultaPedidosAdmin && pararPedidosAdmin) return;
  pararPedidosAdmin?.();
  clearTimeout(viradaPedidosAdmin);
  chaveConsultaPedidosAdmin = chave;
  pararPedidosAdmin = db
    .collection("pedidos")
    .where("dataMs", ">=", inicio)
    .onSnapshot(
      (snapshot) => {
        vendasFirebase = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
        aplicarNumerosDiariosOperacao(vendasFirebase);
        listarPedidosAdmin(periodoAtualAdmin);
      },
      (erro) => {
        pararPedidosAdmin = null;
        chaveConsultaPedidosAdmin = "";
        clearTimeout(viradaPedidosAdmin);
        const box = document.getElementById("lista-pedidos-admin");
        if (box) {
          box.textContent = "Não foi possível carregar os pedidos. ";
          const repetir = document.createElement("button");
          repetir.textContent = "Tentar novamente";
          repetir.onclick = () => consultarPedidosPeriodoAdmin(periodoAtualAdmin);
          box.append(repetir);
        }
      },
    );
  viradaPedidosAdmin = setTimeout(
    () => consultarPedidosPeriodoAdmin(periodoAtualAdmin),
    Math.max(1000, janela.fim - Date.now() + 100),
  );
}
window.addEventListener("pagehide", () => {
  versaoConsultaPedidosAdmin++;
  pararPedidosAdmin?.();
  pararPedidosAdmin = null;
  clearTimeout(viradaPedidosAdmin);
});
window.addEventListener("pageshow", (evento) => {
  if (evento.persisted) consultarPedidosPeriodoAdmin(periodoAtualAdmin);
});

let produtoEditandoId = null;

function processar(periodo) {
  if (typeof aplicarNumerosDiariosOperacao === "function")
    aplicarNumerosDiariosOperacao(vendasFirebase);
  periodoAtualAdmin = periodo;
  consultarPedidosPeriodoAdmin(periodo);
  listarPedidosAdmin(periodo);
}

window.onload = () => processar("hoje");

async function toggleLoja() {
  return abrirControleLojaUI();
}
function limparTelefoneAdmin(valor) {
  return valor.replace(/\D/g, "");
}

async function buscarClienteAdmin(chave = null) {
  const busca = (
    typeof chave === "string" ? chave : document.getElementById("admin-busca-cliente").value
  ).trim();
  const box = document.getElementById("resultado-cliente-admin");

  if (!busca) return alert("Digite telefone, nome ou código.");

  const telefone = busca.replace(/\D/g, "");

  let doc = null;
  let telefoneFinal = "";

  if (telefone.length >= 10) {
    doc = await db.collection("clientes").doc(telefone).get();
    telefoneFinal = telefone;
  }

  if ((!doc || !doc.exists) && telefone.length < 10) {
    const snapCodigo = await db
      .collection("clientes")
      .where("codigoAtivacao", "==", busca)
      .limit(1)
      .get();

    if (!snapCodigo.empty) {
      doc = snapCodigo.docs[0];
      telefoneFinal = doc.id;
    }
  }

  if ((!doc || !doc.exists) && /\p{L}/u.test(busca)) {
    const normalizar = (v) =>
      String(v || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLocaleLowerCase("pt-BR")
        .trim();
    const termo = normalizar(busca);
    const lista = await db.collection("clientes").limit(200).get();
    const encontrados = lista.docs.filter((d) =>
      [d.data().nome, d.data().nomeReal].some((n) => normalizar(n).includes(termo)),
    );
    if (encontrados.length > 1) {
      box.replaceChildren();
      const titulo = document.createElement("p");
      titulo.textContent = "Escolha o cliente:";
      box.append(titulo);
      for (const encontrado of encontrados) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "cliente-resultado-busca-ui";
        b.textContent = `${encontrado.data().nomeReal || encontrado.data().nome || "Cliente"} · ${encontrado.id}`;
        b.onclick = () => window.buscarClienteAdmin(encontrado.id);
        box.append(b);
      }
      return;
    }
    if (encontrados.length === 1) {
      doc = encontrados[0];
      telefoneFinal = doc.id;
    }
  }

  if (!doc || !doc.exists) {
    box.innerHTML = "<p>Cliente não encontrado.</p>";
    return;
  }

  const c =
    !doc.data().rankMensal?.importadoEm && typeof sincronizarRankMensalClienteUI === "function"
      ? (await sincronizarRankMensalClienteUI(telefoneFinal)) || doc.data()
      : doc.data();

  box.innerHTML = `
        <div class="card-admin-cliente">
            <div class="topo-cliente-admin">
                <h3>${escaparOperacao(c.nomeReal || c.nome || "Cliente sem nome")}</h3>
                <button type="button" onclick="ativarEdicaoClienteAdmin()">Editar</button>
            </div>

            <div class="dados-cliente-admin">
                <p><strong>Nome usado no site:</strong> ${escaparOperacao(c.nome || "-")}</p>
                <p><strong>Nome real:</strong> ${escaparOperacao(c.nomeReal || "-")}</p>
                <p><strong>Telefone:</strong> ${escaparOperacao(c.telefone || telefoneFinal)}</p>
                <p><strong>Fidelidade:</strong> ${c.fidelidadeAtiva ? "Ativa" : "Inativa"}</p>
                <p><strong>Total geral gasto:</strong> ${moedaOperacao(c.totalGasto)}</p>
                ${typeof htmlRankMensalUI === "function" ? htmlRankMensalUI(c) : ""}
                <p><strong>Total fidelidade:</strong> ${moedaOperacao(c.totalFidelidade)}</p>
                <p><strong>Bônus disponível:</strong> ${moedaOperacao(c.bonusDisponivel)}</p>
                <p><strong>Bônus gerado total:</strong> ${moedaOperacao(c.bonusGeradoTotal)}</p>
                <p><strong>Código:</strong> ${escaparOperacao(c.codigoAtivacao || "Sem código")}</p>
                <p><strong>Ativado em:</strong> ${c.ativadoEm ? new Date(c.ativadoEm).toLocaleString("pt-BR") : "Não ativado"}</p>
            </div>

            <div id="form-edicao-cliente-admin" style="display:none;">
                <label>Nome usado no site</label>
                <input type="text" id="admin-nome-cliente" value="${escaparOperacao(c.nome || "")}">

                <label>Nome real</label>
                <input type="text" id="admin-nome-real-cliente" value="${escaparOperacao(c.nomeReal || "")}">

                <label>Telefone</label>
                <input type="text" id="admin-telefone-editar" value="${escaparOperacao(c.telefone || telefoneFinal)}">

                <label>Código de ativação</label>
                <div class="linha-codigo-admin">
                    <input type="text" id="admin-codigo-cliente" value="${escaparOperacao(c.codigoAtivacao || "")}">
                    <button type="button" onclick="gerarCodigoCliente()">Gerar código</button>
                </div>

                <label>Total geral gasto</label>
                <input type="number" id="admin-total-gasto" value="${Number(c.totalGasto || 0)}">

                <label>Total fidelidade</label>
                <input type="number" id="admin-total-fidelidade" value="${Number(c.totalFidelidade || 0)}">

                <label>Bônus disponível</label>
                <input type="number" id="admin-bonus-disponivel" value="${Number(c.bonusDisponivel || 0)}">

                <label>Rank do cliente</label>
                <select id="admin-nivel-cliente">${opcoesRankAdminUI(c)}</select>
                <small>A escolha manual vale neste mês. Na próxima virada, volta a avaliação pelas compras pagas.</small>

                <button type="button" onclick="salvarClienteAdmin('${telefoneFinal}')">Salvar alterações</button>
            </div>

            <button type="button" onclick="alternarFidelidadeAdmin('${telefoneFinal}', ${!c.fidelidadeAtiva})">
                ${c.fidelidadeAtiva ? "Desativar fidelidade" : "Ativar fidelidade"}
            </button>

            <button type="button" onclick="listarPedidosClienteAdmin('${telefoneFinal}')">
                Ver pedidos anteriores
            </button>

            <div id="pedidos-cliente-admin" style="display:none;"></div>
        </div>
    `;
  if (typeof abrirRecuperacaoClienteAdminUI === "function") {
    const recuperar = document.createElement("button");
    recuperar.type = "button";
    recuperar.textContent = "Redefinir acesso";
    recuperar.onclick = () =>
      abrirRecuperacaoClienteAdminUI({ nome: c.nome, telefone: telefoneFinal });
    box.querySelector(".card-admin-cliente").append(recuperar);
  }
}

async function salvarClienteAdmin(telefoneAntigo) {
  const nome = document.getElementById("admin-nome-cliente").value.trim();
  const nomeReal = document.getElementById("admin-nome-real-cliente").value.trim();
  const telefoneNovo = document.getElementById("admin-telefone-editar").value.replace(/\D/g, "");
  const codigo = document.getElementById("admin-codigo-cliente").value.trim();

  const totalGasto = Number(document.getElementById("admin-total-gasto").value) || 0;
  const totalFidelidade = Number(document.getElementById("admin-total-fidelidade").value) || 0;
  const bonusDisponivel = Number(document.getElementById("admin-bonus-disponivel").value) || 0;

  if (!nome) return alert("Nome usado no site é obrigatório.");
  if (telefoneNovo.length !== 11) return alert("Informe os 11 dígitos do celular com DDD.");
  if (codigo && !/^\d{4}$/.test(codigo)) return alert("O CDA deve ter exatamente 4 números.");

  const refAntigo = db.collection("clientes").doc(telefoneAntigo);
  const docAntigo = await refAntigo.get();

  if (!docAntigo.exists) return alert("Cliente não encontrado.");

  const dados = docAntigo.data();

  const bonusGeradoTotal = bonusAcumuladoFidelidadeOperacao(dados, totalFidelidade);

  const novosDados = {
    ...dados,
    nome,
    nomeReal,
    telefone: telefoneNovo,
    codigoAtivacao: codigo,
    totalGasto,
    totalFidelidade,
    bonusDisponivel,
    bonusGeradoTotal,
    rankManual: ajusteRankAdminUI(document.getElementById("admin-nivel-cliente").value),
  };
  novosDados.nivelCliente = nivelFidelidadeOperacao(novosDados);
  if (dados.authUid && telefoneNovo !== telefoneAntigo)
    return alert(
      "Esta conta já tem senha. Mantenha o celular de acesso; o telefone de contato do pedido pode ser corrigido na edição do pedido.",
    );

  await db.collection("clientes").doc(telefoneNovo).set(novosDados);

  if (telefoneNovo !== telefoneAntigo) {
    await refAntigo.delete();
  }

  alert("Cliente atualizado!");
  document.getElementById("form-edicao-cliente-admin")?.closest("dialog.interface-janela")?.close();
  document.getElementById("admin-busca-cliente").value = telefoneNovo;
  buscarClienteAdmin();
}

async function alternarFidelidadeAdmin(telefone, novoStatus) {
  const dadosAtualizacao = {
    fidelidadeAtiva: novoStatus,
  };

  if (!novoStatus) {
    dadosAtualizacao.codigoAtivacao = "";
  }

  const ref = db.collection("clientes").doc(telefone);
  await db.runTransaction(async (t) => {
    const doc = await t.get(ref);
    if (!doc.exists) throw Error("Cliente não encontrado.");
    if (novoStatus) dadosAtualizacao.nivelCliente = nivelFidelidadeOperacao(doc.data(), true);
    t.update(ref, dadosAtualizacao);
  });

  alert(novoStatus ? "Fidelidade ativada!" : "Fidelidade desativada e código removido!");
  buscarClienteAdmin();
}

function listarPedidosAdmin(periodo = "hoje") {
  const box = document.getElementById("lista-pedidos-admin");
  if (!box) return;

  const agora = new Date();

  const pedidosFiltrados = vendasFirebase
    .filter((p) => {
      if (p.cancelado) return false;

      const dataPedido = new Date(p.dataMs || p.data);
      if (isNaN(dataPedido)) return false;

      if (periodo === "hoje") {
        const janela = janelaOperacionalOperacao();
        return dataPedido.getTime() >= janela.inicio && dataPedido.getTime() < janela.fim;
      }

      if (periodo === "semana") {
        const inicioSemana = new Date(janelaOperacionalOperacao().inicio);
        inicioSemana.setUTCDate(inicioSemana.getUTCDate() - inicioSemana.getUTCDay());
        return (
          dataPedido.getTime() >= inicioSemana.getTime() &&
          dataPedido.getTime() < inicioSemana.getTime() + 7 * 86400000
        );
      }

      if (periodo === "mes") {
        const dia = new Date(janelaOperacionalOperacao().inicio);
        return (
          dataPedido.getTime() >= Date.UTC(dia.getUTCFullYear(), dia.getUTCMonth(), 1, 14) &&
          dataPedido.getTime() < Date.UTC(dia.getUTCFullYear(), dia.getUTCMonth() + 1, 1, 14)
        );
      }

      return true;
    })
    .sort((a, b) => {
      const dataA = a.dataMs || new Date(a.data || 0).getTime();
      const dataB = b.dataMs || new Date(b.data || 0).getTime();
      return dataA - dataB;
    });

  if (pedidosFiltrados.length === 0) {
    box.innerHTML = "<p>Nenhum pedido nesse período.</p>";
    return;
  }

  let html = `<p><strong>Total de pedidos no período:</strong> ${pedidosFiltrados.length}</p>`;

  pedidosFiltrados
    .slice()
    .reverse()
    .forEach((pedido, indexReverso) => {
      const numeroPeriodo = pedido.numeroDia || pedido.numero || "-";

      const itens = (pedido.itens || []).map((i) => formatarItemPedidoAdmin(i)).join("<br><br>");
      const valorAdicionais = (pedido.itens || []).reduce((total, item) => {
        return (
          total +
          (item.adicionais || []).reduce((soma, a) => {
            return soma + (Number(a.preco) || 0) * (Number(a.qtd) || 1);
          }, 0)
        );
      }, 0);

      const valorMolhos = (pedido.itens || []).reduce((total, item) => {
        return total + Number(item.totalMolhosPagos || 0);
      }, 0);
      const valorItens = (pedido.itens || []).reduce((total, item) => {
        const valorBase = (Number(item.preco) || 0) * (Number(item.quantidade) || 1);

        const valorMolhos = Number(item.totalMolhosPagos || 0);

        return total + valorBase + valorMolhos;
      }, 0);
      const idDetalhes = `pedido-detalhes-${pedido.id}`;
      html += `
<div class="pedido-admin ${pedido.cancelado ? "pedido-cancelado" : ""} ${pedidoContaFidelidade(pedido) ? "pedido-fidelidade" : ""}">

   <div class="pedido-topo-admin">

    <div>

        <strong>
            Pedido #${numeroPeriodo}
        </strong>

        <br>

        <small>
            ${escaparOperacao(pedido.nome || "-")}
        </small>

    </div>

    <div class="pedido-total-admin">

        R$ ${Number(pedido.valorTotal || 0).toFixed(2)}

    </div>

</div>

<div class="pedido-info-admin">

    ${escaparOperacao(pedido.tipo || "-")}

    •

    ${escaparOperacao(pedido.pagamento || "-")}

</div>

<br>

<button
    type="button"
    onclick="togglePedidoAdmin('${idDetalhes}')"
>
    ▼ Ver detalhes
</button>

    <div
        id="${idDetalhes}"
        data-entrega="${/entrega/i.test(pedido.tipo || "")}"
        style="display:none; margin-top:10px;"
    >

        <small>
            ${pedido.data ? new Date(pedido.data).toLocaleString("pt-BR") : ""}
        </small><br>

        ${pedido.clienteId ? `<span class="tag-login">Login</span>` : `<span class="tag-sem-login">Sem login</span>`}
        ${pedidoContaFidelidade(pedido) ? `<span class="tag-fidelidade">Fidelidade</span>` : ""}

        <p><b>Cliente:</b> ${escaparOperacao(pedido.nome || "-")}</p>
        <p><b>Telefone:</b> ${escaparOperacao(pedido.telefone || "-")}</p>
        <p><b>Tipo:</b> ${escaparOperacao(pedido.tipo === "Local" ? "Consumir no local" : pedido.tipo || "-")}</p>
        <p><b>Pagamento:</b> ${escaparOperacao(pedido.pagamento || "-")}</p>
        <p><b>Código cliente:</b> ${escaparOperacao(pedido.codigoCliente || "-")}</p>

        <p><b>Total do pedido:</b> R$ ${Number(pedido.valorTotal || 0).toFixed(2)}</p>
        <p><b>Recebido:</b> ${moedaOperacao(recebimentosPedidoOperacao(pedido).reduce((s, r) => s + Number(r.valor || 0), 0))}</p>

        <p><b>Valor itens:</b> R$ ${valorItens.toFixed(2)}</p>
<p><b>Acréscimos:</b> R$ ${valorAdicionais.toFixed(2)}</p>

<p><b>Molhos pagos:</b> R$ ${valorMolhos.toFixed(2)}</p>
        <p><b>Taxa entrega:</b> R$ ${Number(pedido.taxaEntrega || 0).toFixed(2)}</p>

        <p><b>Valor antes do desconto:</b> R$ ${Number(pedido.valorAntesDesconto || pedido.valorTotal || 0).toFixed(2)}</p>

        <p><b>Desconto fidelidade:</b> R$ ${Number(pedido.descontoFidelidade || 0).toFixed(2)}</p>

        <p><b>Cupom desconto:</b> ${escaparOperacao(pedido.cupomDescontoCodigo || "-")} | R$ ${Number(pedido.descontoCupom || 0).toFixed(2)}</p>

        <p>${itens}</p>

        ${
          pedido.cancelado
            ? `<span class="tag-cancelado">Cancelado</span>`
            : `
                <button type="button" onclick="editarPedidoAdmin('${pedido.id}')">
                    Editar pedido
                </button>

                <button type="button" onclick="cancelarPedidoAdmin('${pedido.id}')">
                    Cancelar pedido
                </button>
            `
        }

    </div>

</div>
`;
    });

  box.innerHTML = html;
}

function formatarItemPedidoAdmin(i) {
  let texto = `<strong>${Number(i.quantidade || 1)} ${escaparOperacao(i.nome)}</strong>`;

  if (i.adicionais && i.adicionais.length > 0) {
    const adicionais = i.adicionais
      .map((a) => `• ${Number(a.qtd)} ${escaparOperacao(a.nome)}`)
      .join("<br>");

    texto += `<br>➕ <b>Acréscimos:</b><br>${adicionais}`;

    const totalAdicionais = i.adicionais.reduce((t, a) => {
      return t + (Number(a.preco) || 0) * (Number(a.qtd) || 1);
    }, 0);

    texto += `<br>💵 <b>Valor acréscimos:</b> R$ ${totalAdicionais.toFixed(2)}`;
  }

  if (i.observacao) {
    texto += `<br>📝 <b>Obs:</b> ${escaparOperacao(i.observacao)}`;
  }

  if (i.molhosGratis && i.molhosGratis.length > 0) {
    const molhosGratis = i.molhosGratis
      .map((m) => `• ${Number(m.unidade)}º Lanche: ${escaparOperacao(m.texto)}`)
      .join("<br>");

    texto += `<br>🍶 <b>Molhos grátis:</b><br>${molhosGratis}`;
  }

  if (i.molhosPagos && i.molhosPagos.length > 0) {
    const molhosPagos = i.molhosPagos
      .map((m) => `• ${Number(m.qtd)} ${escaparOperacao(m.nome)}`)
      .join("<br>");

    texto += `<br>💰 <b>Molhos pagos:</b><br>${molhosPagos}`;

    if (i.totalMolhosPagos) {
      texto += `<br>💵 <b>Valor molhos:</b> R$ ${Number(i.totalMolhosPagos).toFixed(2)}`;
    }
  }

  return texto;
}

async function cancelarPedidoAdmin(idPedido) {
  return cancelarPedidoPerfilUI(idPedido);
}

function togglePedidosRecentes() {
  const box = document.getElementById("lista-pedidos-admin");

  if (!box) return;

  box.style.display = box.style.display === "none" ? "block" : "none";
}
function gerarCodigoCliente() {
  const codigo = Math.floor(1000 + Math.random() * 9000);
  document.getElementById("admin-codigo-cliente").value = codigo;
  document
    .getElementById("admin-codigo-cliente")
    .dispatchEvent(new Event("input", { bubbles: true }));
}
function ativarEdicaoClienteAdmin() {
  const form = document.getElementById("form-edicao-cliente-admin");
  if (!form) return;

  const janela = form.parentElement?.matches("dialog.interface-janela") ? form.parentElement : null;
  if (janela) return janela.close();
  abrirJanelaElementoUI(form, "Editar cliente");
}

async function listarPedidosClienteAdmin(telefone) {
  const box = document.getElementById("pedidos-cliente-admin");
  if (!box) return;

  box.style.display = box.style.display === "none" ? "block" : "none";
  if (box.style.display === "none") return;

  const telefoneLimpo = telefone.replace(/\D/g, "");

  const snapshotCliente = await db
    .collection("pedidos")
    .where("clienteId", "==", telefoneLimpo)
    .get();
  const pedidosCliente = snapshotCliente.docs
    .map((doc) => ({ id: doc.id, ...doc.data() }))
    .sort((a, b) => {
      const dataA = a.dataMs || new Date(a.data || 0).getTime();
      const dataB = b.dataMs || new Date(b.data || 0).getTime();
      return dataA - dataB;
    });

  if (pedidosCliente.length === 0) {
    box.innerHTML = "<p>Nenhum pedido encontrado para este cliente.</p>";
    return;
  }

  let html = "<h4>Pedidos anteriores</h4>";

  pedidosCliente
    .slice()
    .reverse()
    .forEach((p, indexReverso) => {
      const numeroCliente = pedidosCliente.length - indexReverso;

      const itens = (p.itens || []).map((i) => `${i.quantidade} ${i.nome}`).join("<br>");

      html += `
                <div class="pedido-cliente-admin ${p.cancelado ? "pedido-cancelado" : ""} ${pedidoContaFidelidade(p) ? "pedido-fidelidade" : ""}">
                    <strong>Pedido #${numeroCliente}</strong><br>
                    <small>${p.data ? new Date(p.data).toLocaleString("pt-BR") : ""}</small>

                    <p><strong>Total do pedido:</strong> R$ ${Number(p.valorTotal || 0).toFixed(2)}</p>
                    <p><strong>Desconto:</strong> R$ ${Number(p.descontoFidelidade || 0).toFixed(2)}</p>
                    <p>${itens}</p>

                    ${
                      p.cancelado
                        ? "<span>Cancelado</span>"
                        : `
                        <button type="button" onclick="editarPedidoAdmin('${p.id}')">Editar pedido</button>
                        <button type="button" onclick="cancelarPedidoAdmin('${p.id}')">Cancelar pedido</button>
                    `
                    }
                </div>
            `;
    });

  box.innerHTML = html;
}
function pedidoUsouBonus(pedido) {
  return Number(pedido.descontoFidelidade || 0) > 0;
}

function pedidoContaFidelidade(pedido) {
  return pedido.clienteId && pedido.fidelidadeAtivaNoPedido === true;
}
async function editarPedidoAdmin(idPedido) {
  return abrirEditorPedidoUI(idPedido, { modo: "admin", aoSalvar: () => listarPedidosAdmin() });
}
async function editarMolhosPagosPedidoAdmin(idPedido, pedidoAntigo) {
  const ref = db.collection("pedidos").doc(idPedido);
  const doc = await ref.get();

  if (!doc.exists) return alert("Pedido não encontrado.");

  const pedido = doc.data();
  const itens = pedido.itens || [];

  let textoItens = "Escolha o item para alterar os molhos pagos:\n\n";

  itens.forEach((item, index) => {
    textoItens += `${index + 1}. ${item.quantidade} ${item.nome}\n`;
  });

  const numeroItem = Number(await solicitarTextoUI(textoItens));

  if (!numeroItem || numeroItem < 1 || numeroItem > itens.length) {
    return alert("Item inválido.");
  }

  const item = itens[numeroItem - 1];

  const maionese =
    Number(await solicitarTextoUI("Quantidade de Maionese:", buscarQtdMolho(item, "Maionese"))) ||
    0;
  const ketchup =
    Number(await solicitarTextoUI("Quantidade de Ketchup:", buscarQtdMolho(item, "Ketchup"))) || 0;
  const mostarda =
    Number(await solicitarTextoUI("Quantidade de Mostarda:", buscarQtdMolho(item, "Mostarda"))) ||
    0;
  const barbecue =
    Number(await solicitarTextoUI("Quantidade de Barbecue:", buscarQtdMolho(item, "Barbecue"))) ||
    0;

  const molhosPagos = [];

  [
    { nome: "Maionese", qtd: maionese },
    { nome: "Ketchup", qtd: ketchup },
    { nome: "Mostarda", qtd: mostarda },
    { nome: "Barbecue", qtd: barbecue },
  ].forEach((m) => {
    if (m.qtd > 0) {
      molhosPagos.push({
        nome: m.nome,
        qtd: m.qtd,
        preco: 2,
      });
    }
  });

  item.molhosPagos = molhosPagos;

  item.totalMolhosPagos = molhosPagos.reduce((total, m) => {
    return total + Number(m.qtd) * Number(m.preco);
  }, 0);

  item.preco =
    Number(item.precoBase || item.preco || 0) +
    (item.adicionais || []).reduce((total, a) => {
      return total + (Number(a.preco) || 0) * (Number(a.qtd) || 1);
    }, 0);
  await ref.update({
    itens,
    editadoEm: new Date().toISOString(),
  });

  await recalcularPedidoAdmin(idPedido, pedidoAntigo);

  alert("Molhos pagos atualizados!");
}
function buscarQtdMolho(item, nomeMolho) {
  const molho = (item.molhosPagos || []).find((m) => m.nome === nomeMolho);
  return molho ? Number(molho.qtd || 0) : 0;
}
async function recalcularPedidoAdmin(idPedido, pedidoAntigo = null) {
  const ref = db.collection("pedidos").doc(idPedido);
  const doc = await ref.get();

  if (!doc.exists) return;

  const pedido = doc.data();

  const subtotalItens = (pedido.itens || []).reduce((total, item) => {
    const valorItem = (Number(item.preco) || 0) * (Number(item.quantidade) || 1);

    const valorMolhos = Number(item.totalMolhosPagos || 0);

    const valorAdicionais = (item.adicionais || []).reduce((soma, a) => {
      return soma + (Number(a.preco) || 0) * (Number(a.qtd) || 1);
    }, 0);

    return total + valorItem + valorMolhos + valorAdicionais;
  }, 0);

  const taxa = Number(pedido.taxaEntrega || 0);
  const descontoFidelidade = Number(pedido.descontoFidelidade || 0);
  const descontoCupom = Number(pedido.descontoCupom || 0);

  const valorAntesDesconto = subtotalItens + taxa;

  let valorTotal = valorAntesDesconto - descontoFidelidade - descontoCupom;
  if (valorTotal < 0) valorTotal = 0;

  await ref.update({
    valorAntesDesconto,
    valorTotal,
    editadoEm: new Date().toISOString(),
  });

  const docNovo = await ref.get();
  const pedidoNovo = docNovo.data();

  if (pedidoAntigo && typeof ajustarFidelidadeAposEditarPedido === "function") {
    await ajustarFidelidadeAposEditarPedido(pedidoAntigo, pedidoNovo);
  }
}
async function criarCupomDesconto() {
  const nome = document.getElementById("cupom-nome").value.trim();
  const codigo = document.getElementById("cupom-codigo").value.trim().toUpperCase();
  const tipo = document.getElementById("cupom-tipo").value;
  const modo = document.getElementById("cupom-modo").value;
  const itemGeral = document.getElementById("cupom-item-geral")?.checked || false;
  const itemGeralTipo = document.getElementById("cupom-item-geral-tipo")?.value || "";
  const itemGeralModo = document.getElementById("cupom-item-geral-modo")?.value || "";

  const itemGeralValor = Number(document.getElementById("cupom-item-geral-valor")?.value) || 0;
  const valor = Number(document.getElementById("cupom-valor").value) || 0;
  const kmGratis = Number(document.getElementById("cupom-km-gratis")?.value) || 0;

  const itemNome = document.getElementById("cupom-item-nome")?.value.trim() || "";
  const itemPrecoPromocional =
    Number(document.getElementById("cupom-item-preco-promocional")?.value) || 0;

  const temPedidoMinimo = document.getElementById("cupom-tem-minimo")?.checked || false;
  const pedidoMinimo = Number(document.getElementById("cupom-pedido-minimo")?.value) || 0;

  let rankRegra;
  try {
    rankRegra = typeof lerRegraCupomRankAdminUI === "function" ? lerRegraCupomRankAdminUI() : null;
  } catch (e) {
    return alert(e.message);
  }
  const porRank = !!rankRegra?.descontoPorRank;

  if (!nome) return alert("Digite o nome do cupom.");
  if (!/^[A-Z0-9_-]{3,30}$/.test(codigo))
    return alert("Use um código de 3 a 30 letras ou números, sem espaços.");
  if (!tipo) return alert("Escolha o tipo do cupom.");
  if (
    !porRank &&
    tipo !== "item" &&
    !(tipo === "taxa" ? ["valor", "porcentagem", "gratis"] : ["valor", "porcentagem"]).includes(
      modo,
    )
  )
    return alert("Escolha o tipo de desconto.");

  if (temPedidoMinimo && pedidoMinimo <= 0) {
    return alert("Digite o valor mínimo do pedido.");
  }

  if (!porRank && tipo !== "item" && !(tipo === "taxa" && modo === "gratis")) {
    if (valor <= 0) return alert("Digite o valor do desconto.");
  }

  if (tipo === "item") {
    // ITEM ÚNICO
    if (!itemGeral) {
      if (!itemNome) return alert("Digite o nome do item.");
      if (
        !porRank &&
        (document.getElementById("cupom-item-preco-promocional").value === "" ||
          !Number.isFinite(itemPrecoPromocional) ||
          itemPrecoPromocional < 0)
      ) {
        return alert("Digite o preço promocional. Use zero para oferecer o item grátis.");
      }
    }

    // GRUPO DE LANCHES
    else {
      if (!itemGeralTipo) {
        return alert("Escolha o grupo do cupom.");
      }

      if (!porRank && !itemGeralModo) {
        return alert("Escolha o modo do desconto.");
      }

      if (!porRank && itemGeralValor <= 0) {
        return alert("Digite o valor do desconto.");
      }
    }
  }

  if (!porRank && tipo === "taxa" && modo === "gratis" && kmGratis <= 0) {
    return alert("Digite até quantos km a taxa grátis vale.");
  }

  const dados = {
    nome,
    codigo,
    tipo,
    modo,
    valor,
    kmGratis,
    itemNome,
    itemPrecoPromocional,
    temPedidoMinimo,
    pedidoMinimo,
    itemGeral,
    itemGeralTipo,
    itemGeralModo,
    itemGeralValor,
    ativo: true,
    uso: document.getElementById("cupom-uso")?.value === "unico" ? "unico" : "diversos",
    editadoEm: new Date().toISOString(),
    rankRegra,
  };

  const botao = document.getElementById("cupom-salvar-ui");
  if (botao?.disabled) return;
  if (botao) botao.disabled = true;
  try {
    const ref = db.collection("cuponsDesconto").doc(codigo);
    await db.runTransaction(async (t) => {
      const atual = await t.get(ref);
      if (typeof cupomEmEdicaoUI !== "undefined" && cupomEmEdicaoUI) {
        if (cupomEmEdicaoUI !== codigo || !atual.exists)
          throw Error("Cupom não encontrado para edição.");
        if (atual.data().usadoEm)
          throw Error("Este cupom já foi utilizado e não pode ser alterado.");
        t.update(ref, { ...dados, ativo: atual.data().ativo });
      } else {
        if (atual.exists) throw Error("Já existe um cupom com este código.");
        t.set(ref, { ...dados, criadoEm: new Date().toISOString() });
      }
    });
    await finalizarSalvarCupomUI();
  } catch (erro) {
    const status = document.getElementById("cupom-salvar-status");
    if (status) status.textContent = erro.message;
    else avisoOperacao(erro.message);
  } finally {
    if (botao) botao.disabled = false;
  }
}

async function listarCuponsDesconto() {
  return alternarListaCuponsAdminUI();
}

async function alternarCupomDesconto(codigo, status) {
  try {
    const ref = db.collection("cuponsDesconto").doc(codigo);
    await db.runTransaction(async (t) => {
      const doc = await t.get(ref);
      if (!doc.exists) throw Error("Cupom não encontrado.");
      if (doc.data().usadoEm) throw Error("Este cupom já foi utilizado e não pode ser reativado.");
      t.update(ref, { ativo: status });
    });
    await carregarListaCuponsAdminUI();
  } catch (e) {
    avisoOperacao(e.message);
  }
}
async function excluirCupomDesconto(codigo) {
  if (!(await confirmarOperacao("Excluir este cupom?"))) return;
  const ref = db.collection("cuponsDesconto").doc(codigo);
  try {
    await db.runTransaction(async (t) => {
      const doc = await t.get(ref);
      if (doc.exists && doc.data().usadoEm)
        throw Error("Cupons utilizados permanecem no histórico e não podem ser excluídos.");
      t.delete(ref);
    });
    await carregarListaCuponsAdminUI();
  } catch (e) {
    avisoOperacao(e.message);
  }
}

async function editarCupomDesconto(codigo) {
  return abrirEditorCupomAdminUI(codigo);
}

function arredondarPagamento(valor) {
  const inteiro = Math.floor(valor);
  const centavos = valor - inteiro;

  if (centavos < 0.3) {
    return inteiro;
  }

  return inteiro + 1;
}

function normalizarBuscaAdmin(texto) {
  return normalizarBuscaUI(texto);
}

function buscarItensAdmin(termo) {
  const busca = normalizarBuscaAdmin(termo);

  const todos = [
    ...lanches.map((i) => ({ ...i, categoria: "Lanches" })),
    ...listaCombos.map((i) => ({ ...i, categoria: "Combos" })),
    ...bebidas.map((i) => ({ ...i, categoria: "Bebidas" })),
    ...batatas.map((i) => ({ ...i, categoria: "Batatas" })),
  ];

  return todos.filter((item) => {
    const nome = normalizarBuscaAdmin(item.nome);
    const desc = normalizarBuscaAdmin(item.desc);

    return nome.includes(busca) || desc.includes(busca);
  });
}
async function aplicarCupomPedidoAdmin(idPedido, pedidoAntigo) {
  const codigoCupom = await solicitarTextoUI("Digite o código do cupom do pedido:");
  if (!codigoCupom) return;

  const codigo = codigoCupom.toUpperCase().trim();

  const cupomRef = db.collection("cuponsDesconto").doc(codigo);
  const cupomDoc = await cupomRef.get();

  if (!cupomDoc.exists) return alert("Cupom não encontrado.");

  const cupom = cupomDoc.data();

  if (!cupom.ativo) return alert("Cupom está desativado.");

  const ref = db.collection("pedidos").doc(idPedido);
  const doc = await ref.get();

  if (!doc.exists) return alert("Pedido não encontrado.");

  const pedido = doc.data();

  const base = Number(pedido.valorAntesDesconto || pedido.valorTotal || 0);

  let desconto = 0;

  if (cupom.modo === "valor") {
    desconto = Number(cupom.valor || 0);
  } else if (cupom.modo === "porcentagem") {
    const totalComDesconto = arredondarPagamento(base - base * (Number(cupom.valor || 0) / 100));

    desconto = base - totalComDesconto;
  }

  if (cupom.rankRegra) {
    if (pedido.clienteId && typeof sincronizarRankMensalClienteUI === "function")
      await sincronizarRankMensalClienteUI(pedido.clienteId);
    const clienteDoc = pedido.clienteId
      ? await db.collection("clientes").doc(String(pedido.clienteId)).get()
      : null;
    const efetivo = resolverCupomRankUI(cupom, clienteDoc?.exists ? clienteDoc.data() : null);
    desconto = calcularCupomRankUI(efetivo, contextoCupomPedidoRankUI(pedido)).desconto;
  }
  if (desconto < 0) desconto = 0;
  if (desconto > base) desconto = base;

  await db.runTransaction(async (t) => {
    const registrarUso = await prepararUsoCupomAtomicoOperacao(
      t,
      codigo,
      pedido.clienteId,
      ref.path,
      typeof contextoCupomPedidoRankUI === "function"
        ? { ...contextoCupomPedidoRankUI(pedido), desconto }
        : null,
    );
    t.update(ref, {
      descontoCupomPedido: desconto,
      cupomPedidoCodigo: cupom.codigo,
      cupomPedidoNome: cupom.nome,

      // compatibilidade com o campo antigo
      descontoCupom: desconto,
      cupomDescontoCodigo: cupom.codigo,
      cupomDescontoNome: cupom.nome,

      editadoEm: new Date().toISOString(),
    });
    registrarUso();
  });

  await recalcularPedidoAdmin(idPedido, pedidoAntigo);

  alert("Cupom do pedido aplicado!");
}

async function aplicarCupomItemAdmin(idPedido, pedidoAntigo) {
  alert("Função de cupom de item ainda será criada.");
}

async function removerCupomAdmin(idPedido, pedidoAntigo, tipoCupom) {
  alert("Função de remover cupom ainda será criada.");
}
function atualizarCamposCupomAdmin() {
  for (const id of ["cupom-item-geral-modo", "cupom-item-geral-valor"]) {
    const campo = document.getElementById(id);
    if (campo) campo.style.display = "";
  }
  const tipo = document.getElementById("cupom-tipo")?.value;
  const modo = document.getElementById("cupom-modo")?.value;
  const temMinimo = document.getElementById("cupom-tem-minimo")?.checked;
  const itemGeral = document.getElementById("cupom-item-geral")?.checked;

  const boxModo = document.getElementById("box-modo-cupom");

  const campoValor = document.getElementById("cupom-valor");
  const campoKm = document.getElementById("campo-km-gratis");

  const campoItem = document.getElementById("campo-item-cupom");
  const campoMinimo = document.getElementById("campo-pedido-minimo");

  const campoItemNome = document.getElementById("cupom-item-nome");
  const campoPrecoPromo = document.getElementById("cupom-item-preco-promocional");

  const campoItemGeral = document.getElementById("campo-item-geral-tipo");

  const campoItemGeralModo = document.getElementById("campo-item-geral-modo");
  const campoItemGeralValor = document.getElementById("campo-item-geral-valor");
  const campoItemGeralCheck = document.getElementById("campo-item-geral-check");
  if (campoItemGeralCheck) {
    campoItemGeralCheck.style.display = tipo === "item" ? "block" : "none";
  }
  if (tipo !== "item") {
    const checkItemGeral = document.getElementById("cupom-item-geral");

    if (checkItemGeral) {
      checkItemGeral.checked = false;
    }

    if (campoItemGeral) campoItemGeral.style.display = "none";
    if (campoItemGeralModo) campoItemGeralModo.style.display = "none";
    if (campoItemGeralValor) campoItemGeralValor.style.display = "none";
  }

  // tipo
  boxModo.style.display = tipo && tipo !== "item" ? "block" : "none";

  campoItem.style.display = tipo === "item" ? "block" : "none";

  // taxa grátis
  if (tipo === "taxa") {
    document.querySelector('#cupom-modo option[value="gratis"]').style.display = "block";
    document.querySelector('#cupom-modo option[value="gratis"]').disabled = false;
  } else {
    document.querySelector('#cupom-modo option[value="gratis"]').style.display = "none";
    document.querySelector('#cupom-modo option[value="gratis"]').disabled = true;

    if (modo === "gratis") {
      document.getElementById("cupom-modo").value = "";
    }
  }

  campoKm.style.display = tipo === "taxa" && modo === "gratis" ? "block" : "none";

  // VALOR normal
  campoValor.style.display =
    tipo && tipo !== "item" && modo && !(tipo === "taxa" && modo === "gratis") ? "block" : "none";

  // pedido mínimo
  campoMinimo.style.display = temMinimo ? "block" : "none";

  // ITEM GERAL
  if (tipo === "item" && itemGeral) {
    // esconde item único
    if (campoItemNome) campoItemNome.style.display = "none";

    if (campoPrecoPromo) campoPrecoPromo.style.display = "none";

    // mostra grupo
    if (campoItemGeral) campoItemGeral.style.display = "block";

    if (campoItemGeralModo) campoItemGeralModo.style.display = "block";

    if (campoItemGeralValor) campoItemGeralValor.style.display = "block";
  } else {
    // item único
    if (campoItemNome) campoItemNome.style.display = "block";

    if (campoPrecoPromo) campoPrecoPromo.style.display = tipo === "item" ? "block" : "none";

    // esconde grupo
    if (campoItemGeral) campoItemGeral.style.display = "none";

    if (campoItemGeralModo) campoItemGeralModo.style.display = "none";

    if (campoItemGeralValor) campoItemGeralValor.style.display = "none";
  }
  if (typeof atualizarCamposRankCupomAdminUI === "function") atualizarCamposRankCupomAdminUI();
  document.querySelectorAll("#cupons-editor-corpo .cupom-campo-ui").forEach((label) => {
    const campo = document.getElementById(label.htmlFor);
    label.hidden = !!campo && campo.style.display === "none";
  });
}

function textoCompletoProduto(itemCarrinho) {
  const produto = buscarProdutoAtual(itemCarrinho.nome);
  return normalizarTextoCupomComTipo(`${itemCarrinho.nome} ${produto?.desc || ""}`);
}
let clienteMensagensAdminAtualUI = null;
async function listarMensagensAdmin(clienteId = clienteMensagensAdminAtualUI) {
  const box = document.getElementById("lista-mensagens-admin");
  box.innerHTML = "<p>Buscando mensagens...</p>";

  if (!clienteId) {
    box.textContent = "Selecione um cliente para consultar as mensagens antigas.";
    return;
  }
  clienteMensagensAdminAtualUI = clienteId;
  const clienteDoc = await db.collection("clientes").doc(clienteId).get();
  const clientesSnap = { docs: clienteDoc.exists ? [clienteDoc] : [] };

  let html = "";

  for (const clienteDoc of clientesSnap.docs) {
    const cliente = clienteDoc.data();

    const msgSnap = await db
      .collection("clientes")
      .doc(clienteDoc.id)
      .collection("mensagens")
      .orderBy("data", "desc")
      .limit(50)
      .get();

    msgSnap.forEach((doc) => {
      const m = doc.data();

      html += `
                <div class="card-mensagem-admin">
                    <strong>${escaparOperacao(cliente.nome || "Cliente")}</strong>
                    <p><b>Telefone:</b> ${escaparOperacao(cliente.telefone || clienteDoc.id)}</p>
                    <p><b>Tipo:</b> ${m.tipo}</p>
                    <p>${m.texto}</p>
                   <small>
    ${new Date(m.data).toLocaleString("pt-BR")}
    ${m.remetente === "admin" ? (m.lida ? " • visualizada" : " • enviada") : ""}
</small>

                    <br><br>

                    <button type="button" onclick="responderMensagemAdmin('${clienteDoc.id}')">
                        Responder
                    </button>
                </div>
            `;
    });
  }

  box.innerHTML = html || "<p>Nenhuma mensagem encontrada.</p>";
}

async function responderMensagemAdmin(clienteId) {
  const texto = await solicitarTextoUI("Digite a resposta para o cliente:");

  if (!texto) return;

  await db.collection("clientes").doc(clienteId).collection("mensagens").add({
    tipo: "admin",
    texto,
    remetente: "admin",
    data: new Date().toISOString(),
    lida: false,
  });

  listarMensagensAdmin(clienteId);
}
let chamadoAdminAberto = null;
let clienteChamadoAdmin = null;

async function listarChamadosAdmin(status = "aberto", categoriaFiltro = "todos", cursor = null) {
  const box = document.getElementById("lista-chamados-admin");

  box.innerHTML = "<p>Buscando chamados...</p>";

  let pagina;
  try {
    pagina = await chamarConsultasAdminUI("suporte", {
      status,
      categoria: categoriaFiltro,
      cursor,
    });
  } catch (e) {
    box.textContent = e.message;
    return;
  }
  const chamados = pagina.chamados.map((c) => ({
    ...c,
    cliente: { nome: c.clienteNome || "Cliente", telefone: c.clienteTelefone || c.clienteId },
  }));

  // chamados.sort((a, b) => new Date(b.atualizadoEm || b.criadoEm) - new Date(a.atualizadoEm || a.criadoEm));

  if (chamados.length === 0) {
    box.innerHTML = "<p>Nenhum chamado encontrado.</p>";
    return;
  }

  let html = "";

  const chamadosNumerados = [...chamados]
    .sort((a, b) => new Date(a.criadoEm) - new Date(b.criadoEm))
    .map((c, index) => ({
      ...c,
      numeroChamado: index + 1,
    }));

  const chamadosRecentes = chamadosNumerados.sort(
    (a, b) => new Date(b.atualizadoEm || b.criadoEm) - new Date(a.atualizadoEm || a.criadoEm),
  );

  chamadosRecentes.forEach((c) => {
    const categoria =
      c.categoria === "reclamacao"
        ? "Reclamação"
        : c.categoria === "feedback"
          ? "Feedback"
          : "Outros";

    html += `
            <div class="card-chamado-admin">
                <strong>Suporte #${c.numeroChamado}</strong>
                <p><b>Cliente:</b> ${escaparOperacao(c.clienteNome || c.cliente.nome || "-")}</p>
                <p><b>Telefone:</b> ${escaparOperacao(c.clienteTelefone || c.cliente.telefone || c.clienteId)}</p>
                <p><b>Tipo:</b> ${categoria}</p>
                <p><b>Status:</b> ${escaparOperacao(c.status)}</p>
                 <button type="button" onclick="abrirChamadoAdmin('${c.clienteId}', '${c.id}')">
    Abrir conversa
</button>

<button type="button" onclick="togglePerfilClienteAdmin('${c.clienteId}', '${c.id}')">
    Ver perfil do cliente
</button>

            </div>
        `;
  });

  box.innerHTML = html;
  if (pagina.cursor) {
    const proxima = document.createElement("button");
    proxima.textContent = "Próximos 50 chamados";
    proxima.onclick = () => listarChamadosAdmin(status, categoriaFiltro, pagina.cursor);
    box.append(proxima);
  }
  if (cursor) {
    const primeira = document.createElement("button");
    primeira.textContent = "Voltar aos mais recentes";
    primeira.onclick = () => listarChamadosAdmin(status, categoriaFiltro);
    box.append(primeira);
  }
}
function telaSuporteAdmin(id, titulo, aoFechar) {
  let conteudo = document.getElementById(id);
  if (conteudo) return conteudo;
  const dialog = document.createElement("dialog");
  dialog.className = "ui-caixa suporte-admin-tela";
  dialog.innerHTML =
    '<header class="suporte-admin-cabecalho"><button type="button" class="suporte-voltar">← Voltar</button><h3>' +
    escaparOperacao(titulo) +
    '</h3><button type="button" class="ui-x" aria-label="Fechar">×</button></header><div class="suporte-admin-conteudo" id="' +
    escaparOperacao(id) +
    '"></div>';
  dialog
    .querySelectorAll("header button")
    .forEach((botao) => (botao.onclick = () => dialog.close()));
  dialog.addEventListener(
    "close",
    () => {
      if (aoFechar) aoFechar();
      dialog.remove();
    },
    { once: true },
  );
  document.body.append(dialog);
  dialog.showModal();
  return dialog.querySelector(".suporte-admin-conteudo");
}
let chatAbertoAdmin = null;

async function abrirChamadoAdmin(clienteId, chamadoId) {
  window.listenerChamadoAdmin?.();
  window.listenerAvatarSuporteAdmin?.();
  window.listenerChamadoAdmin = null;
  window.listenerAvatarSuporteAdmin = null;
  document.querySelectorAll(".suporte-admin-chat-ui").forEach((d) => d.close());
  const chat = telaSuporteAdmin("chat-chamado-" + chamadoId, "Conversa do suporte", () => {
    if (chatAbertoAdmin === chamadoId) {
      window.listenerChamadoAdmin?.();
      window.listenerAvatarSuporteAdmin?.();
      window.listenerChamadoAdmin = null;
      window.listenerAvatarSuporteAdmin = null;
      chatAbertoAdmin = null;
    }
  });
  chat.closest("dialog").classList.add("suporte-admin-chat-ui");
  chatAbertoAdmin = chamadoId;
  clienteChamadoAdmin = clienteId;
  chamadoAdminAberto = chamadoId;
  const ref = db.collection("clientes").doc(clienteId),
    chamadoRef = ref.collection("chamados").doc(chamadoId);
  chat.innerHTML = htmlCarregandoUI("Carregando conversa…");
  const [cd, perfil] = await Promise.all([chamadoRef.get(), ref.get()]);
  if (!chat.isConnected) return;
  if (!cd.exists) {
    chat.textContent = "Chamado não encontrado.";
    return;
  }
  const chamado = cd.data();
  let cliente = perfil.exists ? perfil.data() : { nome: chamado.clienteNome };
  chat.innerHTML =
    '<div class="chat-admin-box"><div class="suporte-admin-resumo"><strong>' +
    escaparOperacao(cliente.nome || chamado.clienteNome || "Cliente") +
    '</strong><button type="button" data-perfil>Ver perfil</button>' +
    (chamado.possuiPedidoRelacionado && chamado.pedidoRelacionadoId
      ? '<button type="button" data-pedido>Ver pedido relacionado</button>'
      : "") +
    '</div><div class="suporte-admin-mensagens-ui" role="log" aria-label="Mensagens do suporte"></div><div class="suporte-admin-rodape-ui">' +
    (chamado.status !== "finalizado"
      ? '<div class="suporte-admin-compositor"><textarea id="resposta-admin-chamado" aria-label="Resposta ao cliente" placeholder="Responder cliente..."></textarea><button type="button" aria-label="Enviar resposta" onclick="responderChamadoAdmin()">➤</button></div><button type="button" onclick="finalizarChamadoAdmin()">Encerrar chamado</button>'
      : "<p>Chamado finalizado.</p>") +
    "</div></div>";
  chat.querySelector("[data-perfil]").onclick = () =>
    togglePerfilClienteAdmin(clienteId, chamadoId);
  chat
    .querySelector("[data-pedido]")
    ?.addEventListener("click", () =>
      verPedidoAnexadoSuporte(
        chamado.pedidoRelacionadoId,
        chamado.pedidoRelacionadoColecao || "pedidos",
      ),
    );
  const lista = chat.querySelector(".suporte-admin-mensagens-ui");
  let primeira = true;
  const atualizarAvatares = () =>
    lista
      .querySelectorAll("[data-avatar-cliente]")
      .forEach((img) => aplicarAvatarClienteUI(img, cliente));
  window.listenerAvatarSuporteAdmin = ref.onSnapshot((doc) => {
    if (!chat.isConnected) return;
    cliente = doc.exists ? doc.data() : cliente;
    atualizarAvatares();
  });
  window.listenerChamadoAdmin = chamadoRef
    .collection("mensagens")
    .orderBy("data")
    .onSnapshot((snapshot) => {
      if (!chat.isConnected || chatAbertoAdmin !== chamadoId) return;
      const perto = lista.scrollHeight - lista.scrollTop - lista.clientHeight < 90;
      lista.innerHTML = snapshot.docs
        .map((doc) => {
          const m = doc.data(),
            admin = m.remetente === "admin";
          return (
            '<div class="linha-msg ' +
            (admin ? "linha-admin" : "linha-cliente") +
            '">' +
            (admin
              ? '<img src="images/personagens-pedrao/ui/mago-tranquilo.webp" class="avatar-msg" alt="Pedrão Lanches">'
              : htmlAvatarClienteUI(cliente, "avatar-msg").replace(
                  "<img ",
                  "<img data-avatar-cliente ",
                )) +
            '<div class="msg-chat ' +
            (admin ? "msg-admin" : "msg-cliente") +
            '"><strong>' +
            escaparOperacao(
              admin ? "Pedrão Lanches" : cliente.nome || chamado.clienteNome || "Cliente",
            ) +
            "</strong><p>" +
            escaparOperacao(m.texto) +
            "</p><small>" +
            new Date(m.data).toLocaleString("pt-BR") +
            "</small></div></div>"
          );
        })
        .join("");
      if (primeira || perto) lista.scrollTop = lista.scrollHeight;
      primeira = false;
    });
}

async function responderChamadoAdmin() {
  const textarea = document.getElementById("resposta-admin-chamado");
  const texto = textarea.value.trim();

  if (!texto) return alert("Digite a resposta.");

  const chamadoRef = db
    .collection("clientes")
    .doc(clienteChamadoAdmin)
    .collection("chamados")
    .doc(chamadoAdminAberto);

  await chamadoRef.collection("mensagens").add({
    texto,
    remetente: "admin",
    data: new Date().toISOString(),
    lida: false,
  });

  await chamadoRef.update({
    atualizadoEm: new Date().toISOString(),
  });

  textarea.value = "";

  // A assinatura ativa atualiza a conversa sem reabrir o pop-up.
}

async function finalizarChamadoAdmin() {
  if (
    !(await dialogoOperacao("Deseja encerrar este chamado?", null, true, {
      botao: "Encerrar chamado",
    }))
  )
    return;

  const chamadoRef = db
    .collection("clientes")
    .doc(clienteChamadoAdmin)
    .collection("chamados")
    .doc(chamadoAdminAberto);

  await chamadoRef.update({
    status: "finalizado",
    finalizadoPor: "admin",
    finalizadoEm: new Date().toISOString(),
    atualizadoEm: new Date().toISOString(),
  });

  document.getElementById(`chat-chamado-${chamadoAdminAberto}`)?.closest("dialog").close();
  avisoOperacao("Chamado encerrado.");
  listarChamadosAdmin("aberto");
}
let perfilClienteAbertoAdmin = null;
let pedidosClienteAbertoAdmin = false;
async function togglePerfilClienteAdmin(clienteId, chamadoId) {
  await verPerfilClienteAdmin(clienteId, chamadoId);
}

async function verPerfilClienteAdmin(clienteId, chamadoId) {
  const box = telaSuporteAdmin(`perfil-cliente-${chamadoId}`, "Perfil do cliente");

  box.innerHTML = htmlCarregandoUI("Carregando perfil do cliente…");

  const clienteDoc = await db.collection("clientes").doc(clienteId).get();

  if (!clienteDoc.exists) {
    box.innerHTML = "<p>Cliente não encontrado.</p>";
    return;
  }

  const c = clienteDoc.data();

  const nivelCliente = nivelFidelidadeOperacao(c);

  box.innerHTML = `
        <div class="card-perfil-suporte-admin">


            ${typeof htmlAvatarClienteUI === "function" ? htmlAvatarClienteUI(c, "avatar-admin-cliente") : `<img src="${c.avatar || "images/avatares/sem-rank/maionese.webp"}" class="avatar-admin-cliente">`}

            <p><b>Nome:</b> ${escaparOperacao(c.nome || "-")}</p>
            <p><b>Telefone:</b> ${escaparOperacao(c.telefone || clienteId)}</p>
            <p><b>Código de ativação:</b> ${escaparOperacao(c.codigoAtivacao || "Sem código")}</p>
            <p><b>Fidelidade:</b> ${c.fidelidadeAtiva ? "Ativa" : "Inativa"}</p>
            <p><b>Nível:</b> ${nivelCliente}</p>
            <p><b>Total geral gasto:</b> R$ ${Number(c.totalGasto || 0).toFixed(2)}</p>
            <p><b>Total fidelidade:</b> R$ ${Number(c.totalFidelidade || 0).toFixed(2)}</p>
            <p><b>Bônus disponível:</b> R$ ${Number(c.bonusDisponivel || 0).toFixed(2)}</p>
            <p><b>Bônus gerado total:</b> R$ ${Number(c.bonusGeradoTotal || 0).toFixed(2)}</p>

           <button type="button" onclick="togglePedidosClienteSuporteAdmin('${clienteId}', '${chamadoId}')">
    Ver pedidos do cliente
</button>


        </div>
    `;
  box.closest("dialog").scrollTop = 0;
}
async function copiarResumoPedidoSuporte(pedidoId, numeroCliente = "-") {
  const doc = await db.collection("pedidos").doc(pedidoId).get();

  if (!doc.exists) {
    return alert("Pedido não encontrado.");
  }

  const p = doc.data();

  const itens = (p.itens || []).map((i) => `${i.quantidade || i.qtd || 1} ${i.nome}`).join("\n");

  const resumo = `Pedido
Cliente: ${p.nome || p.clienteNome || "-"}
Tipo: ${p.tipo || "-"}
Pagamento: ${p.pagamento || "-"}
Total: R$ ${Number(p.valorTotal || 0).toFixed(2)}

Itens:
${itens}`;

  await navigator.clipboard.writeText(resumo);

  alert("Resumo copiado. Agora você pode colar na resposta do suporte.");
}

async function togglePedidosClienteSuporteAdmin(clienteId, chamadoId) {
  const box = telaSuporteAdmin(`pedidos-cliente-${chamadoId}`, "Pedidos do cliente");
  box.innerHTML = htmlCarregandoUI("Carregando pedidos…");

  const pedidosSnap = await db.collection("pedidos").where("clienteId", "==", clienteId).get();

  let pedidos = [];

  pedidosSnap.forEach((doc) => {
    pedidos.push({
      id: doc.id,
      ...doc.data(),
    });
  });

  pedidos.sort(
    (a, b) =>
      Number(b.dataMs || new Date(b.data || 0).getTime()) -
      Number(a.dataMs || new Date(a.data || 0).getTime()),
  );

  if (pedidos.length === 0) {
    box.innerHTML = "<p>Nenhum pedido encontrado.</p>";
    return;
  }

  let html = "<h3>📦 Pedidos do cliente</h3>";

  aplicarNumerosDiariosOperacao(pedidos);
  pedidos.forEach((p, index) => {
    const numeroCliente = pedidos.length - index;

    const dataPedido = p.data ? new Date(p.data).toLocaleString("pt-BR") : "-";

    const itens = (p.itens || [])
      .map((i) => `${i.quantidade || i.qtd || 1} ${i.nome}`)
      .join("<br>");

    html += `
            <div class="pedido-suporte-admin">
                <strong>Pedido #${numeroCliente}</strong>
                <small>${dataPedido}</small>

                <p><b>Tipo:</b> ${p.tipo || "-"}</p>
                <p><b>Pagamento:</b> ${p.pagamento || "-"}</p>
                <p><b>Total do pedido:</b> R$ ${Number(p.valorTotal || 0).toFixed(2)}</p>
                <p><b>Antes do desconto:</b> R$ ${Number(p.valorAntesDesconto || p.valorTotal || 0).toFixed(2)}</p>
        
                <p><b>Desconto fidelidade:</b> R$ ${Number(p.descontoFidelidade || 0).toFixed(2)}</p>
                <p><b>Cupom:</b> ${p.cupomDescontoCodigo || "-"} | R$ ${Number(p.descontoCupom || 0).toFixed(2)}</p>

                <p>${itens}</p>

                <button type="button" onclick="copiarResumoPedidoSuporte('${p.id}', ${numeroCliente})">
                    Copiar resumo deste pedido
                </button>
            </div>
        `;
  });

  box.innerHTML = html;
}
async function verPedidoAnexadoSuporte(pedidoId, colecao = "pedidos") {
  if (!["pedidos", "historicoPagamentosClientes"].includes(colecao)) return;
  const box = telaSuporteAdmin("suporte-pedido-detalhe", "Pedido relacionado");
  box.innerHTML = htmlCarregandoUI("Carregando pedido…");
  try {
    const doc = await db.collection(colecao).doc(pedidoId).get();
    if (!doc.exists) {
      box.innerHTML = "<p>Pedido não encontrado.</p>";
      return;
    }
    const p = doc.data(),
      esc = escaparOperacao;
    const itens = (p.itens || [])
      .map(
        (item) =>
          "<li><strong>" +
          esc(item.quantidade || item.qtd || 1) +
          " " +
          esc(item.nome || "Item") +
          "</strong>" +
          (item.observacao || item.obs ? "<p>" + esc(item.observacao || item.obs) + "</p>" : "") +
          "</li>",
      )
      .join("");
    box.innerHTML =
      '<article class="suporte-pedido-ficha"><h3>Pedido #' +
      esc(p.numero || p.numeroPedido || "—") +
      "</h3><dl>" +
      [
        ["Cliente", p.nome || p.clienteNome || "—"],
        ["Tipo", p.tipo || "—"],
        ["Pagamento", p.pagamento || "—"],
      ]
        .map(([label, valor]) => "<div><dt>" + label + "</dt><dd>" + esc(valor) + "</dd></div>")
        .join("") +
      "</dl><section><h4>Itens</h4><ul>" +
      (itens || "<li>Itens não registrados neste pagamento.</li>") +
      '</ul></section><p class="suporte-pedido-total">Total <strong>' +
      moedaOperacao(p.valorTotal ?? p.valorPago ?? p.valor ?? 0) +
      "</strong></p></article>";
  } catch {
    box.innerHTML = "<p>Não foi possível consultar o pedido. Tente novamente.</p>";
  }
}
async function listarUsuariosOnline() {
  const box = document.getElementById("lista-usuarios-online");

  box.innerHTML = "<p>Buscando usuários online...</p>";

  if (document.hidden || box.style.display === "none") return;
  if (box.checkVisibility && !box.checkVisibility()) return;
  const snap = await db
    .collection("usuariosOnline")
    .where("ultimaAtividade", ">=", new Date(Date.now() - 120000).toISOString())
    .get();

  let usuarios = [];

  snap.forEach((doc) => {
    usuarios.push(doc.data());
  });

  const agora = Date.now();

  usuarios = usuarios.filter((u) => {
    const ultima = new Date(u.ultimaAtividade).getTime();

    const diff = agora - ultima;

    return diff < 120000;
  });

  usuarios.sort((a, b) => new Date(b.ultimaAtividade) - new Date(a.ultimaAtividade));

  if (usuarios.length === 0) {
    box.innerHTML = "<p>Ninguém online no momento.</p>";

    return;
  }

  let html = `
        <div class="box-online-admin">
            <h3>🟢 Usuários online</h3>
    `;

  usuarios.forEach((u) => {
    html += `
            <div class="card-online-admin">

                <img
                    src="${typeof dadosAvatarClienteUI === "function" ? dadosAvatarClienteUI(u).src : u.avatar || "images/avatares/sem-rank/maionese.webp"}"
                    class="avatar-online-admin ${typeof rankAvatarClienteUI === "function" ? "avatar-rank-ui" : ""}" data-avatar-rank="${typeof rankAvatarClienteUI === "function" ? rankAvatarClienteUI(u) : ""}"
                >

                <div>

                    <p>
                        <b>${u.nome || "Sem cadastro"}</b>
                    </p>

                    <p>
                        ${u.telefone || "Sem telefone"}
                    </p>

                   <div class="info-online-status">

    <small class="status-online">
        ${u.logado ? "🟢 Logado" : "⚫ Sem cadastro"}
    </small>

    ${
      u.logado
        ? `
            <small>
                <b>Código:</b>
                ${u.codigoAtivacao || "Sem código"}
            </small>

            <small>
                <b>Fidelidade:</b>
                ${u.fidelidadeAtiva ? "✔ Ativa" : "❌ Inativa"}
            </small>
        `
        : ""
    }

</div>

                </div>

            </div>
        `;
  });

  html += `</div>`;

  box.innerHTML = html;
}
let intervaloOnlineAdmin = null;

async function toggleUsuariosOnlineAdmin() {
  const box = document.getElementById("lista-usuarios-online");

  if (box.style.display === "block") {
    box.style.display = "none";
    box.innerHTML = "";

    if (intervaloOnlineAdmin) {
      clearInterval(intervaloOnlineAdmin);
      intervaloOnlineAdmin = null;
    }

    return;
  }

  box.style.display = "block";
  await listarUsuariosOnline();

  intervaloOnlineAdmin = setInterval(() => {
    if (!document.hidden && box.style.display === "block") listarUsuariosOnline();
  }, 30000);
}
async function salvarProdutoAdmin() {
  const nome = document.getElementById("produto-nome").value.trim();
  const descricao = document.getElementById("produto-descricao").value.trim();

  if (!nome) return alert("Digite o nome do produto.");
  const modoAdicional =
    document.querySelector('input[name="modo-adicional"]:checked')?.value || "todos";

  let adicionaisPermitidos = [];

  if (modoAdicional === "selecionar") {
    document.querySelectorAll(".check-adicional-item:checked").forEach((check) => {
      adicionaisPermitidos.push(check.value);
    });
  }

  const produto = {
    nome,
    descricao,
    categoria: document.getElementById("produto-categoria").value,
    tipoBase: document.getElementById("produto-tipo-base").value,
    comboQtdLanches: Number(document.getElementById("produto-qtd-lanches-combo").value) || 1,

    preco: Number(document.getElementById("produto-preco").value) || 0,
    precoIndustrial: Number(document.getElementById("produto-preco-industrial").value) || 0,
    precoFrango: Number(document.getElementById("produto-preco-frango").value) || 0,
    precoFile: Number(document.getElementById("produto-preco-file").value) || 0,

    imagem: document.getElementById("produto-imagem").value.trim(),
    ordem: Number(document.getElementById("produto-ordem").value) || 999,

    opcoes: {
      artesanal: document.getElementById("produto-op-artesanal").checked,
      industrial: document.getElementById("produto-op-industrial").checked,
      frango: document.getElementById("produto-op-frango").checked,
      file: document.getElementById("produto-op-file").checked,
    },
    modoAdicional,
    adicionaisPermitidos,
    permiteAdicionais: document.getElementById("produto-adicionais").checked,
    ativo: document.getElementById("produto-ativo").checked,
    esgotado: document.getElementById("produto-esgotado").checked,

    criadoEm: new Date().toISOString(),
  };

  try {
    normalizarProdutoCatalogoUI(produto);
    salvarDescricaoCarneCatalogoUI(produto, "produto-");
  } catch (erro) {
    return avisoOperacao(erro.message);
  }
  if (produtoEditandoId) {
    await db.collection("produtos").doc(produtoEditandoId).update(produto);
  } else {
    await db.collection("produtos").add(produto);
  }

  alert("Produto salvo!");
  document.getElementById("produto-nome").value = "";
  document.getElementById("produto-descricao").value = "";
  document.getElementById("produto-descricao").dispatchEvent(new Event("input"));
  for (const tipo of Object.keys(nomesCarneDescricaoOperacao)) {
    const campo = document.getElementById("produto-descricao-carne-" + tipo);
    if (campo) campo.value = "";
  }
  document.getElementById("produto-preco").value = "";
  document.getElementById("produto-preco-industrial").value = "";
  document.getElementById("produto-preco-frango").value = "";
  document.getElementById("produto-preco-file").value = "";
  document.getElementById("produto-imagem").value = "";
  document.getElementById("produto-ordem").value = "";
  await concluirProdutoCatalogoUI();
}

async function listarProdutosAdmin() {
  const box = document.getElementById("lista-produtos-admin");
  box.innerHTML = htmlCarregandoUI("Carregando produtos…");

  if (!produtosCatalogoCacheUI) {
    const snap = await db.collection("produtos").get();
    produtosCatalogoCacheUI = snap.docs.map((doc) => {
      const p = doc.data();
      return { ...p, id: doc.id, ativo: p.somenteAtendente ? p.disponivelAtendimento : p.ativo };
    });
  }
  let produtos = [...produtosCatalogoCacheUI];

  const filtroCategoria = document.getElementById("filtro-categoria-produtos")?.value || "todos";

  if (filtroCategoria !== "todos") {
    produtos = produtos.filter((p) => p.categoria === filtroCategoria);
  }
  const busca = normalizarBuscaUI(document.getElementById("buscar-produto-admin")?.value);
  const categoriaFiltro = document.getElementById("filtro-categoria-admin")?.value || "";

  if (busca) {
    produtos = produtos.filter((p) => normalizarBuscaUI(p.nome).includes(busca));
  }

  if (categoriaFiltro === "ocultos") produtos = produtos.filter((p) => p.ativo === false);
  else if (categoriaFiltro) produtos = produtos.filter((p) => p.categoria === categoriaFiltro);
  produtos.sort((a, b) => {
    if (a.categoria !== b.categoria) {
      return a.categoria.localeCompare(b.categoria);
    }

    return Number(a.ordem || 999) - Number(b.ordem || 999);
  });

  if (produtos.length === 0) {
    box.innerHTML = "<p>Nenhum produto neste filtro.</p>";
    return;
  }

  let html = "";

  produtos.forEach((p) => {
    html += `
            <div class="card-produto-admin">
                <strong>${escaparOperacao(p.nome)}</strong>

                <p>
                    <b>Categoria:</b> ${p.categoria} |
                    <b>Ordem:</b> ${p.ordem}
                </p>

                <p>
                    <b>Preço:</b> R$ ${Number(p.preco || 0).toFixed(2)}
                </p>

                <p>
                    ${p.ativo ? "✅ Ativo" : "🙈 Invisível"} ${p.somenteAtendente ? "· Só atendimento" : ""} |
                    ${p.esgotado ? "❌ Esgotado" : "🟢 Disponível"}
                </p>

                <button type="button" onclick="alternarProdutoAtivo('${p.id}', ${!p.ativo})">
                    ${p.ativo ? "Ocultar" : "Mostrar"}
                </button>

                <button type="button" onclick="alternarProdutoEsgotado('${p.id}', ${!p.esgotado})">
                    ${p.esgotado ? "Marcar disponível" : "Marcar esgotado"}
                </button>

                <button type="button" onclick="editarProdutoAdmin('${p.id}')">
                    Editar
                </button>

                <button type="button" onclick="excluirProdutoAdmin('${p.id}')">
                    Excluir
                </button>
            </div>
        `;
  });

  box.innerHTML = html;
}

async function salvarAdicionalAdmin() {
  const nome = document.getElementById("adicional-nome").value.trim();
  const preco = Number(document.getElementById("adicional-preco").value) || 0;
  const ordem = Number(document.getElementById("adicional-ordem").value) || 999;

  if (!nome) return alert("Digite o nome do adicional.");
  if (preco < 0) return avisoOperacao("O preço do adicional não pode ser negativo.");

  const dadosAdicional = {
    nome,
    preco,
    ordem,
    ativo: document.getElementById("adicional-ativo").checked,
    esgotado: document.getElementById("adicional-esgotado").checked,
    criadoEm: new Date().toISOString(),
  };

  if (adicionalEditandoId) {
    await db.collection("adicionais").doc(adicionalEditandoId).update(dadosAdicional);
  } else {
    await db.collection("adicionais").add(dadosAdicional);
  }

  adicionalEditandoId = null;

  await concluirAdicionalCatalogoUI();
  avisoOperacao("Adicional salvo.");
}

async function carregarAdicionaisProduto() {
  const box = document.getElementById("lista-adicionais-produto");

  const snap = await db.collection("adicionais").where("ativo", "==", true).get();

  let html = "";

  snap.forEach((doc) => {
    const a = doc.data();

    html += `
            <label class="check-adicional-produto">
                <input
                    type="checkbox"
                    class="check-adicional-item"
                    value="${doc.id}"
                >
                ${a.nome}
            </label>
        `;
  });

  box.innerHTML = html;
}
async function alternarProdutoAtivo(id, novoStatus) {
  const ref = db.collection("produtos").doc(id);
  const p = (await ref.get()).data();
  await ref.update(
    p.somenteAtendente
      ? { ativo: false, disponivelAtendimento: novoStatus }
      : { ativo: novoStatus },
  );

  produtosCatalogoCacheUI = null;
  await listarProdutosAdmin();
}

async function alternarProdutoEsgotado(id, novoStatus) {
  await db.collection("produtos").doc(id).update({
    esgotado: novoStatus,
  });

  produtosCatalogoCacheUI = null;
  await listarProdutosAdmin();
}

async function excluirProdutoAdmin(id) {
  if (!(await confirmarOperacao("Deseja excluir este produto?"))) return;

  await db.collection("produtos").doc(id).delete();

  produtosCatalogoCacheUI = null;
  await listarProdutosAdmin();
}
async function editarProdutoAdmin(id) {
  const doc = await db.collection("produtos").doc(id).get();

  if (!doc.exists) return alert("Produto não encontrado.");

  const p = { ...doc.data() };
  if (p.somenteAtendente) p.ativo = p.disponivelAtendimento;
  for (const chave of ["nome", "descricao", "imagem", "img"])
    if (p[chave]) p[chave] = escaparOperacao(p[chave]);

  produtoEditandoId = id;

  const box = telaSuporteAdmin("form-editar-produto-admin", "Editar produto");
  box.classList.add("catalogo-ui");

  box.innerHTML = `
        <div class="form-produto-admin">
            <h3>Editando: ${p.nome}</h3>

            <div class="grupo-form-admin">
                <h3>Dados básicos</h3>

                <input id="edit-produto-nome" value="${p.nome || ""}" placeholder="Nome">

                <textarea id="edit-produto-descricao" placeholder="Descrição">${p.descricao || escaparOperacao(p.desc || "")}</textarea>

                <div class="linha-form-admin">
                    <select id="edit-produto-categoria">
                        <option value="lanches" ${p.categoria === "lanches" ? "selected" : ""}>Lanches</option>
                        <option value="combos" ${p.categoria === "combos" ? "selected" : ""}>Combos</option>
                        <option value="bebidas" ${p.categoria === "bebidas" ? "selected" : ""}>Bebidas</option>
                        <option value="batatas" ${p.categoria === "batatas" ? "selected" : ""}>Batatas</option>
                    </select>

                    <select id="edit-produto-tipo-base">
                        <option value="hamburguer" ${p.tipoBase === "hamburguer" ? "selected" : ""}>Hambúrguer</option>
                        <option value="frango" ${p.tipoBase === "frango" ? "selected" : ""}>Frango</option>
                        <option value="file" ${p.tipoBase === "file" ? "selected" : ""}>Filé</option>
                        <option value="outro" ${p.tipoBase === "outro" ? "selected" : ""}>Outro</option>
                    </select>
                </div>
            </div>

            <div class="grupo-form-admin">
                <h3>Preços</h3>

                <div class="linha-form-admin">
                    <input id="edit-produto-preco" type="number" value="${p.preco || ""}" placeholder="Preço principal">
                    <input id="edit-produto-preco-industrial" type="number" value="${p.precoIndustrial || ""}" placeholder="Preço industrial">
                    <input id="edit-produto-preco-frango" type="number" value="${p.precoFrango || ""}" placeholder="Preço frango">
                    <input id="edit-produto-preco-file" type="number" value="${p.precoFile || ""}" placeholder="Preço filé">
                </div>
            </div>

            <div class="grupo-form-admin">
                <h3>Configurações</h3>

                <div class="linha-form-admin">
                    <input id="edit-produto-imagem" value="${p.imagem || p.img || ""}" placeholder="Imagem">
                    <input id="edit-produto-ordem" type="number" value="${p.ordem || ""}" placeholder="Posição">
                    <label>Quantidade de lanches no combo</label>
                    <input id="edit-produto-qtd-lanches-combo" type="number" value="${p.comboQtdLanches || 1}" placeholder="Qtd. lanches combo">
                </div>
            </div>

            <div class="grupo-form-admin">
                <h3>Opções disponíveis</h3>

                <label><input type="checkbox" id="edit-produto-op-artesanal" ${p.opcoes?.artesanal ? "checked" : ""}> Artesanal</label>
                <label><input type="checkbox" id="edit-produto-op-industrial" ${p.opcoes?.industrial ? "checked" : ""}> Industrial</label>
                <label><input type="checkbox" id="edit-produto-op-frango" ${p.opcoes?.frango ? "checked" : ""}> Frango</label>
                <label><input type="checkbox" id="edit-produto-op-file" ${p.opcoes?.file ? "checked" : ""}> Filé</label>
            </div>

          <div class="grupo-form-admin">
    <h3>Adicionais</h3>

    <label>
        <input type="checkbox"
               id="edit-produto-adicionais"
               ${p.permiteAdicionais ? "checked" : ""}>
        Permite adicionais
    </label>

    <label>
        <input type="radio"
               name="edit-modo-adicional"
               value="todos"
               ${p.modoAdicional !== "selecionar" ? "checked" : ""}>
        Todos
    </label>

    <label>
        <input type="radio"
               name="edit-modo-adicional"
               value="selecionar"
               ${p.modoAdicional === "selecionar" ? "checked" : ""}>
        Selecionar específicos
    </label>

    <div id="edit-lista-adicionais-produto"></div>
</div>

<div class="grupo-form-admin">
    <h3>Status</h3>

    <label>
        <input type="checkbox"
               id="edit-produto-ativo"
               ${p.ativo ? "checked" : ""}>
        Produto ativo
    </label>

    <label>
        <input type="checkbox"
               id="edit-produto-esgotado"
               ${p.esgotado ? "checked" : ""}>
        Produto esgotado
    </label>
</div>

            <button type="button" onclick="salvarEdicaoProdutoAdmin('${id}')">
                Salvar alterações
            </button>
        </div>
    `;
  await carregarAdicionaisEdicaoProduto(p);
  organizarFormularioProdutoCatalogoUI("edit-produto-", doc.data());
  box.closest("dialog").scrollTop = 0;
}

async function editarAcrescimosPedidoAdmin(idPedido, pedidoAntigo) {
  const ref = db.collection("pedidos").doc(idPedido);
  const doc = await ref.get();

  if (!doc.exists) {
    return alert("Pedido não encontrado.");
  }

  const pedido = doc.data();
  const itens = pedido.itens || [];

  let textoItens = "Escolha o item:\n\n";

  itens.forEach((item, index) => {
    textoItens += `${index + 1}. ${item.nome}\n`;
  });

  const numeroItem = Number(await solicitarTextoUI(textoItens));

  if (!numeroItem || numeroItem < 1 || numeroItem > itens.length) {
    return alert("Item inválido.");
  }

  const item = itens[numeroItem - 1];

  const acao = await solicitarTextoUI(
    "O que deseja fazer?\n\n" +
      "1 - Adicionar acréscimo\n" +
      "2 - Remover acréscimo\n" +
      "3 - Limpar todos\n" +
      "4 - Sair",
  );

  if (acao === "4" || acao === null) {
    return;
  }

  if (acao === "3") {
    item.adicionais = [];

    await ref.update({
      itens,
      editadoEm: new Date().toISOString(),
    });

    await recalcularPedidoAdmin(idPedido, pedidoAntigo);

    alert("Acréscimos removidos!");
    return;
  }

  if (acao === "2") {
    const adicionais = item.adicionais || [];

    if (!adicionais.length) {
      return alert("Esse item não possui acréscimos.");
    }

    let lista = "Escolha o acréscimo para remover:\n\n";

    adicionais.forEach((a, index) => {
      lista += `${index + 1}. ${a.nome} (${a.qtd})\n`;
    });

    const remover = Number(await solicitarTextoUI(lista));

    if (!remover || remover < 1 || remover > adicionais.length) {
      return alert("Opção inválida.");
    }

    adicionais.splice(remover - 1, 1);

    await ref.update({
      itens,
      editadoEm: new Date().toISOString(),
    });

    await recalcularPedidoAdmin(idPedido, pedidoAntigo);

    alert("Acréscimo removido!");
    return;
  }

  if (acao === "1") {
    const snap = await db.collection("adicionais").get();

    let adicionaisDisponiveis = [];

    snap.forEach((doc) => {
      const a = doc.data();

      if (a.ativo && !a.esgotado) {
        adicionaisDisponiveis.push(a);
      }
    });

    adicionaisDisponiveis.sort((a, b) => Number(a.ordem || 999) - Number(b.ordem || 999));

    if (!item.adicionais) {
      item.adicionais = [];
    }

    while (true) {
      let lista = "Escolha o acréscimo:\n\n";

      adicionaisDisponiveis.forEach((a, index) => {
        lista += `${index + 1}. ${a.nome} - R$ ${Number(a.preco).toFixed(2)}\n`;
      });

      const escolha = Number(await solicitarTextoUI(lista));

      if (!escolha || escolha < 1 || escolha > adicionaisDisponiveis.length) {
        break;
      }

      const adicional = adicionaisDisponiveis[escolha - 1];

      item.adicionais.push({
        nome: adicional.nome,
        preco: Number(adicional.preco) || 0,
        qtd: 1,
      });

      const continuar = await confirmarOperacao("Adicionar outro acréscimo?");

      if (!continuar) {
        break;
      }
    }

    await ref.update({
      itens,
      editadoEm: new Date().toISOString(),
    });

    await recalcularPedidoAdmin(idPedido, pedidoAntigo);

    alert("Acréscimos atualizados!");
  }
}

function deslocarOrdemProdutosAdmin(produtos, destino, origem) {
  const ordenados = produtos.sort((a, b) => a.ordem - b.ordem || a.id.localeCompare(b.id));
  const deslocar = (sentido) => {
    const alteracoes = [];
    let proxima = destino + sentido;
    const fila = sentido === 1 ? ordenados : [...ordenados].reverse();
    for (const produto of fila) {
      if ((produto.ordem - destino) * sentido < 0) continue;
      if ((produto.ordem - proxima) * sentido >= 0) break;
      alteracoes.push({ ...produto, ordem: proxima });
      proxima += sentido;
    }
    return alteracoes;
  };

  if (origem > 0 && origem < destino) {
    const anteriores = deslocar(-1);
    if (anteriores.every((p) => p.ordem >= origem)) return anteriores;
  }
  return deslocar(1);
}

async function atualizarProdutoNaPosicaoAdmin(id, produto, ajustarOrdem) {
  const colecao = db.collection("produtos");
  const ref = colecao.doc(id);
  await db.runTransaction(async (t) => {
    const atual = await t.get(ref);
    if (!atual.exists) throw Error("Este produto não existe mais no cardápio.");
    const anterior = atual.data();
    const dados = { ...produto };
    if (anterior.somenteAtendente) {
      dados.disponivelAtendimento = dados.ativo;
      dados.ativo = false;
    }

    if (ajustarOrdem) {
      const lista = await colecao.get({ source: "server" });
      const docs = await Promise.all(
        lista.docs.filter((p) => p.id !== id).map((p) => t.get(p.ref)),
      );
      const vizinhos = docs
        .filter((p) => p.exists && p.data().categoria === dados.categoria)
        .map((p) => ({ id: p.id, ref: p.ref, ordem: Number(p.data().ordem) }))
        .filter((p) => Number.isSafeInteger(p.ordem) && p.ordem > 0);
      const origem = anterior.categoria === dados.categoria ? Number(anterior.ordem) : 0;
      for (const vizinho of deslocarOrdemProdutosAdmin(vizinhos, dados.ordem, origem)) {
        if (!Number.isSafeInteger(vizinho.ordem)) throw Error("Escolha uma posição menor.");
        t.update(vizinho.ref, { ordem: vizinho.ordem });
      }
    }
    t.update(ref, dados);
  });
}

async function salvarEdicaoProdutoAdmin(id) {
  const editModoAdicional =
    document.querySelector('input[name="edit-modo-adicional"]:checked')?.value || "todos";

  let editAdicionaisPermitidos = [];

  if (editModoAdicional === "selecionar") {
    document.querySelectorAll(".edit-check-adicional-item:checked").forEach((check) => {
      editAdicionaisPermitidos.push(check.value);
    });
  }

  const ordemInformada = document.getElementById("edit-produto-ordem").value.trim();
  const ordem = ordemInformada ? Number(ordemInformada) : 999;
  if (!Number.isSafeInteger(ordem) || ordem < 1) {
    return avisoOperacao("Informe uma posição inteira maior que zero.");
  }

  const produto = {
    nome: document.getElementById("edit-produto-nome").value.trim(),
    descricao: document.getElementById("edit-produto-descricao").value.trim(),
    categoria: document.getElementById("edit-produto-categoria").value,
    tipoBase: document.getElementById("edit-produto-tipo-base").value,

    permiteAdicionais: document.getElementById("edit-produto-adicionais").checked,
    modoAdicional: editModoAdicional,
    adicionaisPermitidos: editAdicionaisPermitidos,

    preco: Number(document.getElementById("edit-produto-preco").value) || 0,
    precoIndustrial: Number(document.getElementById("edit-produto-preco-industrial").value) || 0,
    precoFrango: Number(document.getElementById("edit-produto-preco-frango").value) || 0,
    precoFile: Number(document.getElementById("edit-produto-preco-file").value) || 0,

    imagem: document.getElementById("edit-produto-imagem").value.trim(),
    ordem,
    comboQtdLanches: Number(document.getElementById("edit-produto-qtd-lanches-combo").value) || 1,

    opcoes: {
      artesanal: document.getElementById("edit-produto-op-artesanal").checked,
      industrial: document.getElementById("edit-produto-op-industrial").checked,
      frango: document.getElementById("edit-produto-op-frango").checked,
      file: document.getElementById("edit-produto-op-file").checked,
    },

    ativo: document.getElementById("edit-produto-ativo").checked,
    esgotado: document.getElementById("edit-produto-esgotado").checked,

    editadoEm: new Date().toISOString(),
  };

  if (!produto.nome) return avisoOperacao("Digite o nome do produto.");
  try {
    normalizarProdutoCatalogoUI(produto);
    salvarDescricaoCarneCatalogoUI(produto, "edit-produto-");
    await atualizarProdutoNaPosicaoAdmin(id, produto, Boolean(ordemInformada));
  } catch (erro) {
    return avisoOperacao(erro.message);
  }
  await concluirProdutoCatalogoUI(true);
  avisoOperacao("Produto atualizado.");
}

async function importarProdutosFixosParaFirebase() {
  if (
    !(await confirmarOperacao("Importar produtos atuais para o Firebase? Faça isso só uma vez."))
  ) {
    return;
  }

  const produtosFixos = [
    ...lanches.map((p) => ({
      ...p,
      categoria: "lanches",
      tipoBase: "hamburguer",
    })),

    ...listaCombos.map((p) => ({
      ...p,
      categoria: "combos",
      tipoBase: "hamburguer",
    })),

    ...bebidas.map((p) => ({
      ...p,
      categoria: "bebidas",
      tipoBase: "outro",
    })),

    ...batatas.map((p) => ({
      ...p,
      categoria: "batatas",
      tipoBase: "outro",
    })),
  ];

  for (let i = 0; i < produtosFixos.length; i++) {
    const p = produtosFixos[i];

    const produto = {
      nome: p.nome || "",
      descricao: p.desc || p.descricao || "",
      categoria: p.categoria,
      tipoBase: p.tipoBase,
      ...(p.categoria === "combos"
        ? {
            comboQtdLanches: p.comboQtdLanches || 1,
            comboComponentes: p.comboComponentes || [],
          }
        : {}),

      preco: Number(p.preco || 0),
      precoIndustrial: Number(p.precoIndustrial || 0),
      precoFrango: Number(p.precoFrango || 0),
      precoFile: Number(p.precoFile || 0),

      imagem: p.img || p.imagem || "",
      ordem: i + 1,

      opcoes: {
        artesanal: !!p.preco,
        industrial: !!p.precoIndustrial,
        frango: !!p.precoFrango,
        file: !!p.precoFile,
      },

      permiteAdicionais: true,
      modoAdicional: "todos",
      adicionaisPermitidos: [],

      ativo: true,
      esgotado: false,

      importadoDoCodigo: true,
      criadoEm: new Date().toISOString(),
    };

    await db.collection("produtos").add(produto);
  }

  alert("Produtos importados com sucesso!");
  listarProdutosAdmin();
}
async function listarAdicionaisAdmin() {
  const box = document.getElementById("lista-adicionais-admin");

  box.innerHTML = htmlCarregandoUI("Carregando adicionais…");

  const snap = await db.collection("adicionais").get();

  let adicionais = [];

  snap.forEach((doc) => {
    adicionais.push({
      id: doc.id,
      ...doc.data(),
    });
  });

  adicionais.sort((a, b) => Number(a.ordem || 999) - Number(b.ordem || 999));

  if (adicionais.length === 0) {
    box.innerHTML = "<p>Nenhum adicional criado.</p>";
    return;
  }

  let html = "";

  adicionais.forEach((a) => {
    html += `
            <div class="card-produto-admin">

                <strong>${a.nome}</strong>

                <p>
                    <b>Preço:</b>
                    R$ ${Number(a.preco || 0).toFixed(2)}
                </p>

                <p>
                    <b>Ordem:</b>
                    ${a.ordem || 999}
                </p>

                <p>
                    ${a.ativo ? "✅ Ativo" : "🙈 Invisível"}
                    |
                    ${a.esgotado ? "❌ Esgotado" : "🟢 Disponível"}
                </p>

                <button
                    onclick="editarAdicionalAdmin('${a.id}')"
                >
                    Editar
                </button>

                <button
                    onclick="alternarAdicionalAtivo('${a.id}', ${!a.ativo})"
                >
                    ${a.ativo ? "Ocultar" : "Mostrar"}
                </button>

                <button
                    onclick="alternarAdicionalEsgotado('${a.id}', ${!a.esgotado})"
                >
                    ${a.esgotado ? "Marcar disponível" : "Marcar esgotado"}
                </button>

                <button
                    onclick="excluirAdicionalAdmin('${a.id}')"
                >
                    Excluir
                </button>

            </div>
        `;
  });

  box.innerHTML = html;
}

let adicionalEditandoId = null;

async function editarAdicionalAdmin(id) {
  const doc = await db.collection("adicionais").doc(id).get();

  if (!doc.exists) return alert("Adicional não encontrado.");

  const a = doc.data();
  abrirAdicionalCatalogoUI(true);
  adicionalEditandoId = id;

  document.getElementById("adicional-nome").value = a.nome || "";
  document.getElementById("adicional-preco").value = a.preco || "";
  document.getElementById("adicional-ordem").value = a.ordem || "";
  document.getElementById("adicional-ativo").checked = a.ativo || false;
  document.getElementById("adicional-esgotado").checked = a.esgotado || false;

  const btn = document.querySelector('button[onclick="salvarAdicionalAdmin()"]');
  if (btn) btn.innerText = "Atualizar adicional";

  document.getElementById("catalogo-adicional-editor").closest("dialog").scrollTop = 0;
}
async function importarAdicionaisFixosParaFirebase() {
  if (
    !(await confirmarOperacao("Importar adicionais antigos para o Firebase? Faça isso só uma vez."))
  )
    return;

  const adicionaisFixos = [
    { nome: "Hambúrguer Caseiro", preco: 8 },
    { nome: "Hambúrguer Industrial", preco: 4 },
    { nome: "Filé de Frango", preco: 6 },
    { nome: "Filé Mignon", preco: 9 },
    { nome: "Bacon", preco: 5 },
    { nome: "Salsicha", preco: 3 },
    { nome: "Calabresa", preco: 4 },
    { nome: "Presunto", preco: 2 },
    { nome: "Mussarela", preco: 3 },
    { nome: "Alface", preco: 2 },
    { nome: "Tomate", preco: 2 },
    { nome: "Cebola", preco: 2 },
    { nome: "Milho", preco: 2 },
    { nome: "Batata Palha", preco: 2 },
    { nome: "Cheddar", preco: 3 },
  ];

  for (let i = 0; i < adicionaisFixos.length; i++) {
    await db.collection("adicionais").add({
      ...adicionaisFixos[i],
      ordem: i + 1,
      ativo: true,
      esgotado: false,
      criadoEm: new Date().toISOString(),
    });
  }

  alert("Adicionais importados!");
  listarAdicionaisAdmin();
  carregarAdicionaisProduto();
}
async function alternarAdicionalAtivo(id, novoStatus) {
  await db.collection("adicionais").doc(id).update({
    ativo: novoStatus,
  });

  listarAdicionaisAdmin();
  carregarAdicionaisProduto();
}

async function alternarAdicionalEsgotado(id, novoStatus) {
  await db.collection("adicionais").doc(id).update({
    esgotado: novoStatus,
  });

  listarAdicionaisAdmin();
  carregarAdicionaisProduto();
}

async function excluirAdicionalAdmin(id) {
  if (!(await confirmarOperacao("Excluir este adicional?"))) return;

  await db.collection("adicionais").doc(id).delete();

  listarAdicionaisAdmin();
  carregarAdicionaisProduto();
}
let listaProdutosAberta = false;
let listaAdicionaisAberta = false;

function toggleListaProdutosAdmin() {
  const box = document.getElementById("lista-produtos-admin");

  if (!box) return;

  const estaAberta = box.style.display === "block" && box.innerHTML.trim() !== "";

  if (estaAberta) {
    box.innerHTML = "";
    box.style.display = "none";
    listaProdutosAberta = false;
    return;
  }

  box.style.display = "block";
  listaProdutosAberta = true;
  listarProdutosAdmin();
}

function toggleListaAdicionaisAdmin() {
  const box = document.getElementById("lista-adicionais-admin");

  listaAdicionaisAberta = !listaAdicionaisAberta;

  if (listaAdicionaisAberta) {
    listarAdicionaisAdmin();
    box.style.display = "block";
  } else {
    box.innerHTML = "";
    box.style.display = "none";
  }
}
function abrirAbaProdutoAdmin(tipo) {
  return abrirProdutoCatalogoUI(tipo);
}
document.querySelectorAll('input[name="modo-adicional"]').forEach((radio) => {
  radio.addEventListener("change", () => {
    const lista = document.getElementById("lista-adicionais-produto");
    lista.style.display = radio.value === "selecionar" && radio.checked ? "block" : "none";
  });
});
function atualizarCampoComboProduto() {
  const categoria = document.getElementById("produto-categoria").value;
  const box = document.getElementById("box-qtd-lanches-combo");

  box.style.display = categoria === "combos" ? "block" : "none";
}

document.getElementById("produto-categoria").addEventListener("change", atualizarCampoComboProduto);
atualizarCampoComboProduto();
async function carregarAdicionaisEdicaoProduto(produto) {
  const box = document.getElementById("edit-lista-adicionais-produto");
  if (!box) return;

  const modo = produto.modoAdicional || "todos";

  box.style.display = modo === "selecionar" ? "block" : "none";

  const snap = await db.collection("adicionais").where("ativo", "==", true).get();

  let html = "";

  snap.forEach((doc) => {
    const a = doc.data();

    html += `
            <label class="check-adicional-produto">
                <input
                    type="checkbox"
                    class="edit-check-adicional-item"
                    value="${doc.id}"
                    ${produto.adicionaisPermitidos?.includes(doc.id) ? "checked" : ""}
                >
                ${a.nome}
            </label>
        `;
  });

  box.innerHTML = html;

  document.querySelectorAll('input[name="edit-modo-adicional"]').forEach((radio) => {
    radio.addEventListener("change", () => {
      box.style.display = radio.value === "selecionar" && radio.checked ? "block" : "none";
    });
  });
}
let pedidoAbertoAtual = null;

function togglePedidoAdmin(id) {
  const box = document.getElementById(id);

  if (!box) return;

  if (pedidoAbertoAtual && pedidoAbertoAtual !== id) {
    const anterior = document.getElementById(pedidoAbertoAtual);

    if (anterior) {
      anterior.style.display = "none";
    }
  }

  if (box.style.display === "none") {
    box.style.display = "block";

    pedidoAbertoAtual = id;
  } else {
    box.style.display = "none";

    pedidoAbertoAtual = null;
  }
}
async function salvarAtendenteAdmin() {
  const nome = document.getElementById("atendente-nome").value.trim();

  const codigo = document.getElementById("atendente-codigo").value.trim();
  const perfil = document.getElementById("atendente-perfil").value;
  if (!["atendimento", "chapa", "ambos"].includes(perfil))
    return alert("Escolha o acesso do funcionário.");

  if (!nome) {
    return alert("Digite o nome.");
  }

  if (!codigo) {
    return alert("Digite o código.");
  }

  await db.collection("atendentes").add({
    nome,
    codigo,
    perfil,

    ativo: true,

    criadoEm: new Date().toISOString(),
  });

  alert("Funcionário salvo!");

  document.getElementById("atendente-nome").value = "";
  document.getElementById("atendente-codigo").value = "";

  listarAtendentesAdmin();
}
async function listarAtendentesAdmin(alternar = false) {
  const box = document.getElementById("lista-atendentes-admin");
  const botao = document.querySelector('[aria-controls="lista-atendentes-admin"]');
  if (alternar && box.dataset.aberto === "sim") {
    delete box.dataset.aberto;
    box.hidden = true;
    botao?.setAttribute("aria-expanded", "false");
    return;
  }
  box.dataset.aberto = "sim";
  box.hidden = false;
  botao?.setAttribute("aria-expanded", "true");

  box.innerHTML = htmlCarregandoUI("Carregando…");

  const snap = await db.collection("atendentes").get();
  if (box.dataset.aberto !== "sim") return;

  if (snap.empty) {
    box.innerHTML = "<p>Nenhum funcionário cadastrado.</p>";

    return;
  }

  let html = "";

  snap.forEach((doc) => {
    const a = doc.data();

    html += `

    <div class="card-atendente-admin">

        <strong>${escaparOperacao(a.nome)}</strong>

        <p>
            Código:
            ${escaparOperacao(a.codigo)}
        </p>
        <label>Acesso liberado<select id="perfil-funcionario-${doc.id}">${["atendimento", "chapa", "ambos"].map((p) => `<option value="${p}" ${perfilFuncionarioUI(a) === p ? "selected" : ""}>${p === "ambos" ? "Ambos" : p === "chapa" ? "Chapa" : "Atendimento"}</option>`).join("")}</select></label>
        <button type="button" onclick="salvarPerfilFuncionarioAdminUI('${doc.id}')">Salvar acesso</button>
        <button type="button" onclick="excluirFuncionarioAdminUI('${doc.id}')">Excluir funcionário</button>

        <p>
            Status:
            ${a.ativo ? "🟢 Ativo" : "🔴 Inativo"}
        </p>

        <button
            type="button"
            onclick="toggleAtendenteAdmin(
                '${doc.id}',
                ${a.ativo}
            )"
        >
            ${a.ativo ? "Desativar" : "Ativar"}
        </button>

    </div>

`;
  });

  box.innerHTML = html;
}
async function toggleAtendenteAdmin(id, ativoAtual) {
  await db.collection("atendentes").doc(id).update({
    ativo: !ativoAtual,
  });

  listarAtendentesAdmin();
}
async function salvarPerfilFuncionarioAdminUI(id) {
  const perfil = document.getElementById("perfil-funcionario-" + id).value;
  if (!["atendimento", "chapa", "ambos"].includes(perfil)) return;
  try {
    await db.collection("atendentes").doc(id).update({ perfil });
    await listarAtendentesAdmin();
  } catch (e) {
    avisoOperacao("Não foi possível salvar o acesso. Tente novamente.");
  }
}
async function excluirFuncionarioAdminUI(id) {
  if (
    !(await confirmarOperacao(
      "Excluir este funcionário? O código deixará de permitir novas entradas. O histórico de pedidos será mantido.",
    ))
  )
    return;
  try {
    await db.collection("atendentes").doc(id).delete();
    await listarAtendentesAdmin();
  } catch (e) {
    avisoOperacao("Não foi possível excluir o funcionário. Tente novamente.");
  }
}
let adminAvancadoLiberado = false;

async function liberarAreaAvancadaAdmin() {
  if (typeof equipeProtegidaAtivaUI === "function" && equipeProtegidaAtivaUI()) {
    if (perfilEquipeProtegidaUI?.admin !== true) return;
    adminAvancadoLiberado = true;
    const area = document.getElementById("area-admin-avancada");
    area.style.display = area.style.display === "none" ? "block" : "none";
    return;
  }
  if (adminAvancadoLiberado) {
    const area = document.getElementById("area-admin-avancada");

    area.style.display = area.style.display === "none" ? "block" : "none";

    return;
  }

  const senhaDigitada = await solicitarEntradaOperacao("Digite a senha administrativa", "password");

  if (!senhaDigitada) return;

  const doc = await db.collection("config").doc("admin").get();

  if (!doc.exists) {
    alert("Configuração não encontrada.");

    return;
  }

  const senhaCorreta = String(doc.data().senhaMestre || "");

  if (senhaDigitada !== senhaCorreta) {
    alert("Senha incorreta.");

    return;
  }

  adminAvancadoLiberado = true;

  document.getElementById("area-admin-avancada").style.display = "block";
}
function abrirFinanceiroAdmin() {
  if (typeof equipeProtegidaAtivaUI === "function" && equipeProtegidaAtivaUI()) {
    location.href = "financeiro.html";
    return;
  }
  window.open("financeiro.html", "_blank");
}
