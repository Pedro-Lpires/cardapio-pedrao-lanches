/**
 * Autoatendimento da mesa: sessão, cardápio, personalizações, carrinho e vínculo do cliente. A fila da cozinha é gravada com o pedido.
 *
 * Organização e caminhos: consulte GUIA-DO-CODIGO.md.
 */
// =====================================================
// FIREBASE
// =====================================================

const firebaseConfigAutoatendimento = globalThis.firebaseConfigPreview ?? {
  apiKey: "AIzaSyD2ZQbBk5zTlkwh91cQ3HF-ZBpXzFE3IQk",

  authDomain: "pedrao-lanches.firebaseapp.com",

  projectId: "pedrao-lanches",

  storageBucket: "pedrao-lanches.firebasestorage.app",

  messagingSenderId: "642954187872",

  appId: "1:642954187872:web:38efbecf53357e57b0df05",
};

firebase.initializeApp(firebaseConfigAutoatendimento);

const db = firebase.firestore();

// =====================================================
// ESTADO DO AUTOATENDIMENTO
// =====================================================

let mesaAutoatendimentoAtual = null;

let mesaAutoatendimentoId = null;

let sessaoAutoatendimentoAtual = null;

let produtosAutoatendimento = [];
let adicionaisAutoatendimento = [];

let produtoAutoAtual = null;

let quantidadeProdutoAuto = 1;

let adicionaisAutoSelecionados = {};

let carrinhoAutoatendimento = [];
let indiceItemAutoEmEdicao = null;

let voltarResumoDepoisEdicaoAuto = false;

let comboAutoAtual = null;

let quantidadeComboAuto = 1;

let modoPersonalizacaoComboAuto = "padrao";

let configuracaoTodosComboAuto = null;

let configuracoesLanchesComboAuto = {};

const CHAVE_SESSAO_AUTOATENDIMENTO = "sessaoAutoatendimentoId";

function obterJanelaDiaOperacional() {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Cuiaba",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(Date.now() - 10 * 3600000));
  const dia = ["year", "month", "day"]
    .map((tipo) => partes.find((p) => p.type === tipo).value)
    .join("-");
  const inicioMs = Date.parse(dia + "T10:00:00-04:00");
  return { inicioMs, fimMs: inicioMs + 86400000 };
}

function obterNumeroMesaDaUrl() {
  const parametros = new URLSearchParams(window.location.search);

  const mesa = Number(parametros.get("mesa"));

  if (!Number.isInteger(mesa) || mesa <= 0) {
    return null;
  }

  return mesa;
}

async function iniciarAutoatendimento() {
  const area = document.getElementById("area-autoatendimento");

  if (!area) {
    return;
  }
  if (!document.getElementById("identificacao-auto"))
    area.innerHTML = htmlCarregandoUI("Abrindo sua mesa…");

  // =========================
  // PEGAR MESA DA URL
  // =========================

  const numeroMesa = obterNumeroMesaDaUrl();

  if (!numeroMesa) {
    area.innerHTML = `
      <div class="auto-estado-qr">
        <section class="auto-aviso-qr" aria-labelledby="auto-aviso-qr-titulo">
          <span class="auto-aviso-qr-icone" aria-hidden="true">📱</span>
          <h2 id="auto-aviso-qr-titulo">Não identificamos sua mesa</h2>
          <p>Escaneie o QR Code disponível na mesa para abrir o cardápio e fazer seu pedido.</p>
          <p class="auto-aviso-qr-ajuda">Se precisar, peça ajuda ao atendente.</p>
        </section>
      </div>
        `;

    return;
  }

  // =========================
  // BUSCAR MESA
  // =========================

  if (typeof mesaProtegidaUI !== "undefined") {
    if ((await iniciarMesaProtegidaUI(numeroMesa)) !== false) return;
    if (typeof ambienteLocalSemServidorUI === "function" && ambienteLocalSemServidorUI()) {
      mostrarAmbienteLocalUI(area, "autoatendimento.html");
      return;
    }
  }

  const [snapMesa, loja] = await Promise.all([
    lerComPrazoUI(db.collection("mesas").where("numero", "==", numeroMesa).limit(1).get()),
    typeof turnosCardapioLojaUI === "function"
      ? lerComPrazoUI(db.collection("config").doc("loja").get()).catch(() => null)
      : null,
  ]);
  if (loja?.exists) {
    definirVersaoCatalogoAutoUI(loja.data().versaoCatalogo);
    globalThis.turnosCardapioMesaUI = turnosCardapioLojaUI(loja.data());
    globalThis.precosProdutosMesaUI = precosNoiteLojaUI(loja.data()).produtos;
  }
  let docMesa = snapMesa.docs[0];
  // As mesmas vinte mesas da grade do atendente, cadastradas no primeiro uso.
  if (!docMesa && numeroMesa <= 20) {
    const ref = db.collection("mesas").doc("mesa-" + numeroMesa);
    await db.runTransaction(async (transacao) => {
      const existente = await transacao.get(ref);
      if (!existente.exists) transacao.set(ref, { numero: numeroMesa, ocupada: false });
    });
    docMesa = await lerComPrazoUI(ref.get());
  }

  if (!docMesa) {
    area.innerHTML = `

            <h2>
                ⚠️ Mesa não encontrada
            </h2>


            <p>
                Mesa ${numeroMesa}
                não está cadastrada.
            </p>

        `;

    return;
  }

  mesaAutoatendimentoId = docMesa.id;

  mesaAutoatendimentoAtual = {
    id: docMesa.id,

    ...docMesa.data(),
  };

  // =========================
  // PROCURAR SESSÃO DO CELULAR
  // =========================

  let sessaoRecuperada = await recuperarSessaoAutoatendimento();
  if (sessaoRecuperada?.rascunhoExpirado) {
    limparRascunhoAntigoAutoUI();
    sessaoRecuperada = null;
  }

  if (sessaoRecuperada?.sessaoEncerrada) {
    mostrarAtendimentoEncerradoAutoUI();
    return;
  }
  if (sessaoRecuperada) {
    sessaoAutoatendimentoAtual = sessaoRecuperada;

    await mostrarSessaoAutoatendimento();

    if (
      sessaoRecuperada.clienteLogado &&
      sessaoRecuperada.clienteId &&
      typeof acompanharBeneficiosClientePedraoUI === "function"
    ) {
      const id = sessaoRecuperada.clienteId;
      db.collection("clientes")
        .doc(id)
        .get()
        .then((doc) => {
          if (doc.exists && sessaoAutoatendimentoAtual?.clienteId === id)
            acompanharBeneficiosClientePedraoUI(
              { ...doc.data(), telefone: id },
              atualizarAvataresContaAutoUI,
            );
        })
        .catch((erro) => console.error("Não foi possível acompanhar o nível:", erro));
    }

    return;
  }

  // =========================
  // SEM SESSÃO
  // MESA JÁ ESTÁ OCUPADA
  // =========================

  if (mesaAutoatendimentoAtual.ocupada === true) {
    mostrarMesaBloqueadaAutoatendimento();

    return;
  }

  // =========================
  // MESA LIVRE: RECUPERAR A CONTA LEMBRADA OU PEDIR NOME
  // =========================

  const clienteSalvo = await recuperarContaSalvaAutoUI();
  if (clienteSalvo) {
    await criarSessaoAutoatendimento(clienteSalvo);
    return;
  }
  mostrarIdentificacaoAutoatendimento();
}
async function recuperarSessaoAutoatendimento() {
  return recuperarSessaoDaMesaAutoUI();
}
function mostrarIdentificacaoAutoatendimento() {
  const entrada = exibirFormularioMesaUI(
    mesaAutoatendimentoAtual.numero,
    criarSessaoAutoatendimento,
  );
  if (!entrada) return;
  anteciparCardapioAutoUI();
  acompanharCatalogoAutoUI();
  return entrada;
}
async function criarSessaoAutoatendimento(clienteSalvo = null) {
  if (typeof mesaProtegidaUI !== "undefined" && (await mesaProtegidaUI.ativo()))
    return criarSessaoMesaProtegidaUI(
      String(
        clienteSalvo?.nome || document.getElementById("nome-autoatendimento")?.value || "",
      ).trim(),
    );
  const inputNome = document.getElementById("nome-autoatendimento");

  const nome = String(clienteSalvo?.nome || inputNome?.value || "").trim();

  if (!nome) {
    alert("Digite seu nome.");

    return;
  }

  if (nome.length < 2) {
    alert("Digite um nome válido.");

    return;
  }

  // =========================
  // CONFERIR MESA NOVAMENTE
  // =========================

  const mesaDoc = await db.collection("mesas").doc(mesaAutoatendimentoId).get();

  if (!mesaDoc.exists) {
    alert("Mesa não encontrada.");

    return;
  }

  const mesaAtualizada = mesaDoc.data();

  // =========================
  // ENTRE ABRIR A TELA E
  // DIGITAR O NOME,
  // A MESA PODE TER SIDO OCUPADA
  // =========================

  if (mesaAtualizada.ocupada === true) {
    mesaAutoatendimentoAtual = {
      id: mesaDoc.id,

      ...mesaAtualizada,
    };

    mostrarMesaBloqueadaAutoatendimento();

    return;
  }

  try {
    const agora = new Date();

    const dadosSessao = {
      mesaId: mesaAutoatendimentoId,

      mesaNumero: Number(mesaAtualizada.numero),

      nome: nome,

      // =========================
      // ESTADO DA SESSÃO
      // =========================

      status: "ativa",

      pedidoEnviado: false,

      comandaId: null,

      // =========================
      // CONTA SALVA OPCIONAL, SEM REUTILIZAR COMANDAS ANTERIORES
      // =========================

      clienteId: clienteSalvo?.telefone || null,
      clienteAuthUid: clienteSalvo?.authUid || null,

      clienteLogado: Boolean(clienteSalvo),
      ...(clienteSalvo
        ? {
            clienteNome: nome,
            clienteAvatar: clienteSalvo.avatar || "images/avatares/sem-rank/maionese.webp",
            nomeTemporario: "",
          }
        : {}),

      // =========================
      // DATAS
      // =========================

      criadoEm: agora.toISOString(),

      criadoEmMs: agora.getTime(),

      atualizadoEm: agora.toISOString(),

      atualizadoEmMs: agora.getTime(),
    };
    const sessaoRef = await db.collection("sessoesMesa").add(dadosSessao);

    // =========================
    // GUARDAR SOMENTE O ID
    // NO CELULAR
    // =========================

    salvarIdentificacaoSessaoAutoUI(sessaoRef.id);

    sessaoAutoatendimentoAtual = {
      id: sessaoRef.id,

      ...dadosSessao,
    };

    await mostrarSessaoAutoatendimento();
    if (clienteSalvo && typeof acompanharBeneficiosClientePedraoUI === "function")
      acompanharBeneficiosClientePedraoUI(clienteSalvo, atualizarAvataresContaAutoUI);
  } catch (erro) {
    console.error("Erro ao criar sessão:", erro);

    alert("Não foi possível iniciar o atendimento.");
  }
}
async function mostrarSessaoAutoatendimento(abaInicial) {
  document.body?.classList.remove("auto-pagamento-ativo-ui");
  try {
    if (typeof sessionStorage !== "undefined" && sessaoAutoatendimentoAtual)
      sessaoAutoatendimentoAtual.atendenteChamado =
        sessionStorage.getItem("pedrao-chamado-mesa:" + sessaoAutoatendimentoAtual.id) === "1";
  } catch {}
  const area = document.getElementById("area-autoatendimento");

  if (!area) {
    return;
  }
  agendarExpiracaoRascunhoAutoUI();

  // =========================
  // JÁ ENVIOU O PRIMEIRO PEDIDO
  // =========================

  const casinhaAtiva = Array.isArray(sessaoAutoatendimentoAtual.pedidosMesa);
  if (!casinhaAtiva && sessaoAutoatendimentoAtual.pedidoEnviado === true) {
    mostrarPosPedidoAutoatendimento();

    return;
  }

  // =========================
  // CARDÁPIO
  // =========================

  area.innerHTML = `

        <div
            id="superficie-cardapio-auto"
            style="
                padding-bottom:90px;
            "
        >

           <div
    class="auto-cabecalho"
>

    <div
        class="auto-cabecalho-topo"
    >

        <h2>
            🍔 PEDRÃO LANCHES
        </h2>


        <button
            type="button"
            id="btn-login-auto"
            class="btn-login-auto"
            onclick="
                abrirLoginAutoatendimento()
            "
            title="Minha conta"
        >
            👤
        </button>
        

    </div>


    <p>
        Mesa
        <strong>
            ${sessaoAutoatendimentoAtual.mesaNumero}
        </strong>
    </p>


    <p>
    Olá,
    <strong
        id="nome-sessao-auto"
    >
        ${sessaoAutoatendimentoAtual.nome}
    </strong>
</p>


    <hr>


   
    <div class="auto-titulo-cardapio"><h2>Cardápio</h2><button type="button" class="auto-chamar-discreto ${sessaoAutoatendimentoAtual.atendenteChamado ? "chamado-enviado" : ""}" data-chamar-atendente aria-label="Chamar atendente" onclick="chamarAtendenteAuto()">👋</button></div>

</div>
<div
    class="auto-categorias"
>

    <button
        type="button"
        onclick="
            irParaCategoriaAuto(
                'secao-auto-lanches'
            )
        "
    >
        🍔 Lanches
    </button>


    <button
        type="button"
        onclick="
            irParaCategoriaAuto(
                'secao-auto-combos'
            )
        "
    >
        🍔🥤 Combos
    </button>


    <button
        type="button"
        onclick="
            irParaCategoriaAuto(
                'secao-auto-batatas'
            )
        "
    >
        🍟 Batatas
    </button>


    <button
        type="button"
        onclick="
            irParaCategoriaAuto(
                'secao-auto-bebidas'
            )
        "
    >
        🥤 Bebidas
    </button>

</div>


            <!-- ===================== -->
            <!-- LANCHES -->
            <!-- ===================== -->

            <section
                id="secao-auto-lanches"
                style="
                    padding:10px;
                "
            >

                <h2>
                    🍔 Lanches
                </h2>


                <div
    id="lista-auto-lanches"
    class="auto-grid-produtos"
>
                    ${htmlCarregandoUI("Carregando…")}
                </div>

            </section>


            <!-- ===================== -->
            <!-- COMBOS -->
            <!-- ===================== -->

            <section
                id="secao-auto-combos"
                style="
                    padding:10px;
                "
            >

                <h2>
                    🍔🥤 Combos
                </h2>


                <div
                    id="lista-auto-combos"
                    class="auto-grid-produtos"
                ></div>

            </section>


            <!-- ===================== -->
            <!-- BATATAS -->
            <!-- ===================== -->

            <section
                id="secao-auto-batatas"
                style="
                    padding:10px;
                "
            >

                <h2>
                    🍟 Batatas
                </h2>


                <div
                    id="lista-auto-batatas"
                    class="auto-grid-produtos"
                ></div>

            </section>


            <!-- ===================== -->
            <!-- BEBIDAS -->
            <!-- ===================== -->

            <section
                id="secao-auto-bebidas"
                style="
                    padding:10px;
                "
            >

                <h2>
                    🥤 Bebidas
                </h2>


                <div
                    id="lista-auto-bebidas"
                    class="auto-grid-produtos"
                ></div>

            </section>

        </div>


        <!-- ========================= -->
        <!-- FOOTER -->
        <!-- ========================= -->

        ${
          casinhaAtiva
            ? htmlAbasMesaAutoUI()
            : `<div
            style="
                position:fixed;
                left:0;
                right:0;
                bottom:0;
                display:flex;
                z-index:1000;
                background:#111;
                border-top:1px solid #444;
            "
        >

          <div
    class="auto-footer"
>

    <button
        type="button"
        id="btn-enviar-pedido-auto"
        onclick="
            abrirResumoPedidoAuto()
        "
    >
        🛒 Enviar pedido

        <span
            id="contador-carrinho-auto"
            style="display:none;"
        >
            0
        </span>
    </button>

</div>`
        }

    `;
  atualizarIconeLoginAuto();
  if (casinhaAtiva) {
    mostrarAbaMesaAutoUI(
      abaInicial ||
        (sessaoAutoatendimentoAtual.pedidoEnviado && !sessaoAutoatendimentoAtual.editandoPagamento
          ? "mesa"
          : "cardapio"),
      false,
    );
    if (sessaoAutoatendimentoAtual.pedidoEnviado && !sessaoAutoatendimentoAtual.editandoPagamento)
      acompanharSessaoEnviadaAutoUI();
    const pendente = pedidoPendenteCasinhaAutoUI();
    if (
      !abaInicial &&
      pendente &&
      !pendente.aguardandoBalcao &&
      !sessaoAutoatendimentoAtual.editandoPagamento
    )
      mostrarPagamentoCasinhaAutoUI();
  }

  for (const categoria of ["lanches", "combos", "batatas", "bebidas"]) {
    document.getElementById("lista-auto-" + categoria).innerHTML =
      htmlCarregandoUI("Buscando cardápio…");
  }
  const carga = anteciparCardapioAutoUI();
  if (typeof acompanharCatalogoAutoUI === "function") acompanharCatalogoAutoUI();
  await carregarCardapioAutoatendimento(carga.adicionais, carga.produtos, carga);
}

let cargaCardapioAutoUI;
let versaoCatalogoAutoUI = "inicial";
let pararCatalogoAutoUI;
function definirVersaoCatalogoAutoUI(versao = "inicial") {
  if (versaoCatalogoAutoUI === versao) return false;
  versaoCatalogoAutoUI = versao;
  cargaCardapioAutoUI = null;
  return true;
}
function acompanharCatalogoAutoUI() {
  if (pararCatalogoAutoUI) return;
  pararCatalogoAutoUI = db
    .collection("config")
    .doc("loja")
    .onSnapshot(
      (doc) => {
        const loja = doc.data() || {};
        const mudouCatalogo = definirVersaoCatalogoAutoUI(loja.versaoCatalogo);
        const precos = precosNoiteLojaUI(loja).produtos;
        const turnos = turnosCardapioLojaUI(loja);
        const mudouTurno =
          JSON.stringify([precos, turnos]) !==
          JSON.stringify([globalThis.precosProdutosMesaUI, globalThis.turnosCardapioMesaUI]);
        globalThis.precosProdutosMesaUI = precos;
        globalThis.turnosCardapioMesaUI = turnos;
        if (!mudouCatalogo) {
          if (mudouTurno && catalogoBaseMesaUI.length) atualizarCatalogoProgramadoMesaUI();
          return;
        }
        const carga = anteciparCardapioAutoUI();
        if (document.getElementById("lista-auto-lanches")) {
          if (document.getElementById("modal-produto-auto")?.style.display === "flex")
            fecharModalProdutoAuto(false);
          if (document.getElementById("modal-combo-auto")?.style.display === "flex")
            fecharComboAuto(false);
          carregarCardapioAutoatendimento(carga.adicionais, carga.produtos, carga);
        }
      },
      () => {},
    );
}
function anteciparCardapioAutoUI() {
  if (cargaCardapioAutoUI?.expira > Date.now()) return cargaCardapioAutoUI;
  const ler = (c) => lerComPrazoUI(db.collection(c).where("ativo", "==", true).get());
  const rede =
    typeof carregarCacheCardapioPublicoUI === "function"
      ? carregarCacheCardapioPublicoUI(versaoCatalogoAutoUI).catch(() => null)
      : null;
  const produtos = rede
    ? rede.then((dados) => dados?.produtos || ler("produtos"))
    : ler("produtos");
  const adicionais = carregarAdicionaisAutoatendimento(
    rede?.then((dados) => dados?.adicionais || ler("adicionais")),
  );
  const carga = { produtos, adicionais, expira: Date.now() + 30_000 };
  rede?.then((dados) => {
    if (dados) carga.expira = Infinity;
  });
  cargaCardapioAutoUI = carga;
  produtos.catch(() => {
    if (cargaCardapioAutoUI === carga) cargaCardapioAutoUI = null;
  });
  return carga;
}

async function carregarAdicionaisAutoatendimento(fonte) {
  try {
    const snap = await (fonte ||
      lerComPrazoUI(db.collection("adicionais").where("ativo", "==", true).get()));
    const lista = [];

    snap.forEach((doc) => {
      const adicional = {
        id: doc.id,

        ...doc.data(),
      };

      if (adicional.esgotado === true) {
        return;
      }

      lista.push(adicional);
    });

    return lista.sort((a, b) => Number(a.ordem || 999) - Number(b.ordem || 999));
  } catch (erro) {
    console.error("Erro ao carregar adicionais:", erro);
    return [];
  }
}
async function carregarCardapioAutoatendimento(adicionaisProntos, produtosProntos, carga) {
  try {
    const snap = await produtosProntos;
    // Os pedidos saem juntos, mas os cards só abrem com os acréscimos disponíveis.
    const listaAdicionais = await adicionaisProntos;
    if (carga && cargaCardapioAutoUI !== carga) return;
    adicionaisAutoatendimento = listaAdicionais;
    catalogoBaseMesaUI = snap.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
    atualizarCatalogoProgramadoMesaUI();
  } catch (erro) {
    if (carga && cargaCardapioAutoUI && cargaCardapioAutoUI !== carga) return;
    console.error("Erro ao carregar cardápio:", erro);

    for (const categoria of ["lanches", "combos", "batatas", "bebidas"]) {
      const area = document.getElementById("lista-auto-" + categoria);
      if (!area) continue;
      area.innerHTML = `

                <p>
                    Não foi possível carregar
                    o cardápio.
                </p>

            `;
    }
  }
}

let catalogoBaseMesaUI = [];
let timerCardapioMesaUI;
function ajustarCatalogoProgramadoMesaUI(produto, turno) {
  const precos = turno ? turno.precos : globalThis.precosProdutosMesaUI;
  return typeof produtoDaDataLojaUI === "function"
    ? produtoDaDataLojaUI(produto, turno?.cardapio, precos)
    : produto;
}
function turnoCatalogoMesaUI(em = Date.now()) {
  return globalThis.turnosCardapioMesaUI?.find((turno) => em >= turno.inicio && em < turno.fim);
}
function atualizarCatalogoProgramadoMesaUI() {
  clearTimeout(timerCardapioMesaUI);
  const em = Date.now();
  const turno = turnoCatalogoMesaUI(em);
  const turnos = globalThis.turnosCardapioMesaUI || [];
  produtosAutoatendimento = catalogoBaseMesaUI
    .filter((p) => !p.esgotado && !p.somenteAtendente)
    .map((p) => ajustarCatalogoProgramadoMesaUI(p, turno || (turnos.length ? {} : null)))
    .filter(Boolean)
    .sort((a, b) => Number(a.ordem || 999) - Number(b.ordem || 999));
  for (const categoria of ["lanches", "combos", "batatas", "bebidas"])
    renderizarCategoriaAutoatendimento(
      "lista-auto-" + categoria,
      produtosAutoatendimento.filter((p) => p.categoria === categoria),
    );
  const fronteira = Math.min(...turnos.flatMap((t) => [t.inicio, t.fim]).filter((t) => t > em));
  if (Number.isFinite(fronteira))
    timerCardapioMesaUI = setTimeout(atualizarCatalogoProgramadoMesaUI, fronteira - em + 50);
}
function renderizarCategoriaAutoatendimento(containerId, produtos) {
  const container = document.getElementById(containerId);

  if (!container) {
    return;
  }

  if (produtos.length === 0) {
    container.innerHTML = `

            <p>
                Nenhum produto disponível.
            </p>

        `;

    return;
  }

  container.innerHTML = "";

  produtos.forEach((produto) => {
    const imagem = produto.imagem || produto.img || "lanche.png";

    const descricao = descricaoProdutoComCarneOperacao(produto);

    const card = document.createElement("div");

    // Mesma classe usada no
    // cardápio do delivery.

    card.classList.add("card");
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    card.addEventListener("keydown", (evento) => {
      if (evento.repeat || !["Enter", " "].includes(evento.key)) return;
      evento.preventDefault();
      card.click();
    });

    card.innerHTML = `

            <div
                class="card-img"
            >

                <img
                    src="${resolverImagemProduto(imagem)}"
                    alt="${produto.nome || ""}"
                    loading="lazy"
                >

            </div>


            <div
                class="card-info"
            >

                <h3>
                    ${produto.nome || "Produto"}
                </h3>


                <p>
                    ${escaparOperacao(descricao)}
                </p>


                <span
                    class="preco"
                >

                    R$ ${Number(tiposCarneProdutoOperacao(produto)[0]?.preco ?? produto.preco ?? 0).toFixed(2)}

                </span>

            </div>

        `;

    card.onclick = () => {
      abrirProdutoAutoatendimento(produto.id);
    };

    container.appendChild(card);
  });
}
function abrirProdutoAutoatendimento(produtoId) {
  const produto = produtosAutoatendimento.find((produto) => produto.id === produtoId);

  if (!produto) {
    alert("Produto não encontrado.");

    return;
  }

  // =========================
  // COMBO
  // FAREMOS NA PRÓXIMA ETAPA
  // =========================

  if (produto.categoria === "combos") {
    abrirComboAutoatendimento(produto);

    return;
  }

  produtoAutoAtual = produto;

  quantidadeProdutoAuto = 1;

  adicionaisAutoSelecionados = {};

  // =========================
  // PREENCHER MODAL
  // =========================

  document.getElementById("modal-img-auto").src = resolverImagemProduto(
    produto.imagem || produto.img || "lanche.png",
  );

  document.getElementById("modal-nome-auto").textContent = produto.nome || "";

  document.getElementById("qtd-produto-auto").textContent = "1";

  document.getElementById("obs-produto-auto").value = "";
  document.getElementById("obs-produto-auto").placeholder = /batata/i.test(produto.categoria || "")
    ? "Ex.: caprichada, embalar separada..."
    : /bebida/i.test(produto.categoria || "")
      ? "Ex.: mandar canudo, copo..."
      : "Ex.: sem cebola, bem passado...";

  // =========================
  // TIPO
  // =========================

  montarTiposProdutoAuto(produto);

  // =========================
  // ADICIONAIS
  // =========================

  montarAdicionaisProdutoAuto(produto);

  const listaAdicionais = document.getElementById("lista-adicionais-auto");

  if (listaAdicionais) {
    listaAdicionais.style.display = "none";
  }

  const botaoAdicionais = document.getElementById("btn-toggle-adicionais-auto");

  if (botaoAdicionais) {
    botaoAdicionais.textContent = "Acréscimos";
  }

  // =========================
  // ABRIR
  // =========================

  const modal = document.getElementById("modal-produto-auto");

  modal.style.display = "flex";

  const conteudo = modal.querySelector(".modal-conteudo");

  if (conteudo) {
    conteudo.scrollTop = 0;
  }
}
function abrirComboAutoatendimento(produto) {
  comboAutoAtual = produto;

  quantidadeComboAuto = 1;

  modoPersonalizacaoComboAuto = "padrao";

  configuracaoTodosComboAuto = null;

  configuracoesLanchesComboAuto = {};

  document.getElementById("combo-img-auto").src = resolverImagemProduto(
    produto.imagem || produto.img || "lanche.png",
  );

  document.getElementById("combo-nome-auto").textContent = produto.nome || "";

  document.getElementById("combo-desc-auto").textContent = produto.descricao || produto.desc || "";

  document.getElementById("qtd-combo-auto").textContent = "1";

  document.getElementById("observacao-combo-auto").value = "";

  const tipos = tiposCarneProdutoOperacao(produto);
  const preco = Number(tipos[0]?.preco ?? produto.preco ?? 0);

  const precoArea = document.getElementById("combo-preco-auto");

  precoArea.dataset.precoBase = preco;

  precoArea.textContent = `R$ ${preco.toFixed(2)}`;

  const areaTipos = document.getElementById("combo-opcoes-tipo-auto");
  if (areaTipos) {
    areaTipos.dataset.quantidade = tipos.length;
    areaTipos.hidden = tipos.length < 2;
    areaTipos.innerHTML =
      tipos.length < 2
        ? ""
        : tipos
            .map(
              (tipo, indice) =>
                `<label><input type="radio" name="tipo-combo-auto" value="${tipo.valor}" ${indice === 0 ? "checked" : ""} onchange="atualizarPrecoComboAuto()"><span>${tipo.nome}</span><small>${moedaOperacao(tipo.preco)}</small></label>`,
            )
            .join("");
  }

  montarPersonalizacaoComboAuto();

  document.getElementById("modal-combo-auto").style.display = "flex";
  const conteudo = document.querySelector("#modal-combo-auto .modal-conteudo");
  if (conteudo) conteudo.scrollTop = 0;
}
function comboAutoSelecionado() {
  return aplicarTipoComboOperacao(
    comboAutoAtual,
    document.querySelector('input[name="tipo-combo-auto"]:checked')?.value,
  );
}
function montarPersonalizacaoComboAuto() {
  const area = document.getElementById("personalizacao-combo-auto");

  if (!area || !comboAutoAtual) {
    return;
  }

  const qtdLanches = Number(comboAutoAtual.comboQtdLanches || 0);

  if (qtdLanches <= 0) {
    area.innerHTML = `

            <p>
                Este combo não possui
                lanches personalizáveis.
            </p>

        `;

    return;
  }

  let htmlLanches = "";

  for (let i = 1; i <= qtdLanches; i++) {
    htmlLanches += `

            <div
                class="lanche-combo-auto"
                id="lanche-combo-auto-${i}"
            >

                <strong>
                    Lanche ${i}
                </strong>


                <div
                    id="status-lanche-combo-auto-${i}"
                    class="resumo-combo-auto"
                ></div>


                <button
                    type="button"
                    onclick="
                        abrirConfiguracaoLancheComboAuto(
                            ${i}
                        )
                    "
                >Escolher</button>


                <button
                    type="button"
                    onclick="
                        limparConfiguracaoLancheComboAuto(
                            ${i}
                        )
                    "
                >
                    Limpar
                </button>


                <div
                    id="config-lanche-combo-auto-${i}"
                    class="config-combo-auto"
                ></div>

            </div>

        `;
  }

  area.innerHTML = `

        <hr>


        <h3>Acréscimos</h3>


        <div
            class="combo-modo-auto"
        >

            <button
                type="button"
                onclick="
                    selecionarModoComboAuto(
                        'todos'
                    )
                "
            >
                Todos
            </button>


            <button
                type="button"
                onclick="
                    selecionarModoComboAuto(
                        'individual'
                    )
                "
            >
                Individual
            </button>

        </div>


        <!-- TODOS -->

        <div
            id="modo-todos-combo-auto"
            style="display:none;"
        >


            <div
                id="resumo-todos-combo-auto"
                class="resumo-combo-auto"
            ></div>


            <p>Os acréscimos serão aplicados em cada lanche.</p>
<div class="acoes-todos-combo-auto"><button type="button" onclick="abrirConfiguracaoTodosComboAuto()">Escolher</button>



            <button
                type="button"
                onclick="
                    limparConfiguracaoTodosComboAuto()
                "
            >
                Limpar
            </button>


            </div>
<div
                id="config-todos-combo-auto"
                class="config-combo-auto"
            ></div>

        </div>


        <!-- INDIVIDUAL -->

        <div
            id="modo-individual-combo-auto"
            style="display:none;"
        >

            ${htmlLanches}

        </div>

    `;
}

function selecionarModoComboAuto(modo, abrirEditor = true) {
  // Recolher a interface não remove a seleção nem muda o modo de cálculo.
  const alvo = document.getElementById(
    modo === "todos" ? "modo-todos-combo-auto" : "modo-individual-combo-auto",
  );
  if (modo !== "padrao" && alvo?.style.display === "block") {
    alvo.style.display = "none";
    return;
  }

  modoPersonalizacaoComboAuto = modo;

  const todos = document.getElementById("modo-todos-combo-auto");

  const individual = document.getElementById("modo-individual-combo-auto");

  if (todos) {
    todos.style.display = modo === "todos" ? "block" : "none";
  }

  if (individual) {
    individual.style.display = modo === "individual" ? "block" : "none";
  }

  atualizarPrecoComboAuto();

  if (modo === "todos" && abrirEditor) abrirConfiguracaoTodosComboAuto();
}

// Abrir as opções não personaliza o combo: só acréscimos com quantidade positiva.
function permitirAcrescimoComboAuto(valor) {
  if (valor > 0 && quantidadeComboAuto > 1) {
    quantidadeComboAuto = 1;
    const campoQuantidade = document.getElementById("qtd-combo-auto");
    if (campoQuantidade) campoQuantidade.textContent = "1";
    alert(
      "Ajustamos a quantidade para 1 combo e aplicamos seu acréscimo. Pode continuar escolhendo!\n\nDepois de adicionar este ao carrinho, adicione os outros combos separadamente.",
    );
  }
  return true;
}

function comboAutoTemAcrescimos() {
  const configuracoes =
    modoPersonalizacaoComboAuto === "todos"
      ? [configuracaoTodosComboAuto]
      : modoPersonalizacaoComboAuto === "individual"
        ? Object.values(configuracoesLanchesComboAuto)
        : [];
  return configuracoes.some((config) =>
    (config?.adicionais || []).some((adicional) => Number(adicional.qtd || 0) > 0),
  );
}

function alterarQtdComboAuto(valor) {
  if (comboAutoTemAcrescimos()) {
    alert(
      "Este combo tem acréscimos e deve ser adicionado uma unidade por vez. Adicione ao carrinho e depois escolha o próximo combo.",
    );

    return;
  }

  quantidadeComboAuto += valor;

  if (quantidadeComboAuto < 1) {
    quantidadeComboAuto = 1;
  }

  document.getElementById("qtd-combo-auto").textContent = quantidadeComboAuto;

  atualizarPrecoComboAuto();
}

function montarAdicionaisProdutoAuto(produto) {
  const box = document.getElementById("box-adicionais-auto");

  const lista = document.getElementById("lista-adicionais-auto");

  if (!box || !lista) {
    return;
  }

  lista.innerHTML = "";

  adicionaisAutoSelecionados = {};
  if (typeof atualizarResumoAdicionaisProdutoUI === "function")
    atualizarResumoAdicionaisProdutoUI("lista-adicionais-auto");

  // =========================
  // BEBIDA
  // =========================

  if (produto.categoria === "bebidas") {
    box.style.display = "none";

    return;
  }

  // =========================
  // PRODUTO NÃO PERMITE
  // =========================

  if (produto.permiteAdicionais === false) {
    box.style.display = "none";

    return;
  }

  const listaAdicionais = adicionaisAutoatendimento.filter(
    (adicional) =>
      adicionalPermitidoProdutoLojaUI(produto, adicional) &&
      (produto.modoAdicional === "selecionar" ||
        produto.categoria !== "batatas" ||
        String(adicional.nome || "")
          .toLowerCase()
          .includes("cheddar")),
  );

  if (listaAdicionais.length === 0) {
    box.style.display = "none";

    return;
  }

  box.style.display = "block";

  listaAdicionais.forEach((adicional, index) => {
    const preco = Number(precoAdicionalProdutoLojaUI(produto, adicional)) || 0;
    adicionaisAutoSelecionados[index] = {
      id: adicional.id,

      nome: adicional.nome,

      preco,

      qtd: 0,
    };

    lista.innerHTML += `

                <div
                    class="item-adicional adicional-combo-auto"
                >

                    <div class="info-adicional-combo-auto">

                        <strong>
                            ${adicional.nome}
                        </strong>

                        <span>
                            R$
                            ${Number(adicional.preco || 0).toFixed(2)}
                        </span>

                    </div>


                    <div
                        class="controle-adicional controle-adicional-combo-auto"
                    >

                        <button
                            type="button"
                            onclick="
                                alterarAdicionalAuto(
                                    ${index},
                                    -1
                                )
                            "
                        >
                            -
                        </button>


                        <span
                            id="qtd-adicional-auto-${index}"
                        >
                            0
                        </span>


                        <button
                            type="button"
                            onclick="
                                alterarAdicionalAuto(
                                    ${index},
                                    1
                                )
                            "
                        >
                            +
                        </button>

                    </div>

                </div>

            `;
  });
  if (typeof atualizarResumoAdicionaisProdutoUI === "function")
    atualizarResumoAdicionaisProdutoUI("lista-adicionais-auto");
}
function toggleAdicionaisAutoatendimento() {
  const lista = document.getElementById("lista-adicionais-auto");

  const botao = document.getElementById("btn-toggle-adicionais-auto");

  if (!lista || !botao) {
    return;
  }

  if (lista.style.display === "none") {
    lista.style.display = "block";

    botao.textContent = "Acréscimos";
  } else {
    lista.style.display = "none";

    botao.textContent = "Acréscimos";
  }
}
function abrirConfiguracaoTodosComboAuto() {
  const area = document.getElementById("config-todos-combo-auto");

  if (!area) {
    return;
  }

  area.style.display = "block";

  let html = `

        <button
            type="button"
            class="btn-fechar-modal-auto"
            onclick="
                fecharConfiguracaoTodosComboAuto()
            "
        >
            ×
        </button>


        <h3>
            Todos os lanches
        </h3>


        <p>
            Os acréscimos serão aplicados
            em cada lanche.
        </p>

    `;

  for (const adicional of adicionaisAutoatendimento) {
    if (!adicionalPermitidoProdutoLojaUI(comboAutoAtual, adicional)) continue;
    const preco = Number(precoAdicionalProdutoLojaUI(comboAutoAtual, adicional)) || 0;
    const salvo = configuracaoTodosComboAuto?.adicionais?.find((item) => item.id === adicional.id);

    const qtd = Number(salvo?.qtd || 0);

    html += `

                    <div
                        class="
                            adicional-combo-auto
                            adicional-todos-auto
                        "
                        data-id="${adicional.id}"
                        data-nome="${adicional.nome}"
                        data-preco="${preco}"
                    >

                        <div class="info-adicional-combo-auto">
 <strong>${adicional.nome}</strong>
 <span>${moedaOperacao(preco)}</span>
 </div>

                        <div class="controle-adicional-combo-auto">


                        <button
                            type="button"
                            onclick="
                                alterarAdicionalTodosComboAuto(
                                    '${adicional.id}',
                                    -1
                                )
                            "
                        >
                            -
                        </button>


                        <span
    id="qtd-todos-combo-auto-${adicional.id}"
>
    ${qtd}
</span>


                        <button
                            type="button"
                            onclick="
                                alterarAdicionalTodosComboAuto(
                                    '${adicional.id}',
                                    1
                                )
                            "
                        >
                            +
                        </button>
                        </div>

                    </div>

                `;
  }

  area.innerHTML = html;
}

function alterarQtdProdutoAuto(valor) {
  quantidadeProdutoAuto += valor;

  if (quantidadeProdutoAuto < 1) {
    quantidadeProdutoAuto = 1;
  }

  document.getElementById("qtd-produto-auto").textContent = quantidadeProdutoAuto;
}

function alterarAdicionalAuto(index, valor) {
  const adicional = adicionaisAutoSelecionados[index];

  if (!adicional) {
    return;
  }

  adicional.qtd += valor;

  if (adicional.qtd < 0) {
    adicional.qtd = 0;
  }

  document.getElementById(`qtd-adicional-auto-${index}`).textContent = adicional.qtd;
}

function alterarAdicionalTodosComboAuto(adicionalId, valor) {
  if (!permitirAcrescimoComboAuto(valor)) return;
  const span = document.getElementById(`qtd-todos-combo-auto-${adicionalId}`);

  if (!span) {
    return;
  }

  let qtd = Number(span.textContent || 0);

  qtd += valor;

  if (qtd < 0) {
    qtd = 0;
  }

  span.textContent = qtd;

  sincronizarConfiguracaoTodosComboAuto();
}

// Aplica cada alteração imediatamente, preservando a seleção ao fechar.
function sincronizarConfiguracaoTodosComboAuto() {
  const adicionais = [];

  document.querySelectorAll(".adicional-todos-auto").forEach((elemento) => {
    const id = elemento.dataset.id;

    const qtd = Number(document.getElementById(`qtd-todos-combo-auto-${id}`)?.textContent || 0);

    if (qtd <= 0) {
      return;
    }

    adicionais.push({
      id,

      nome: elemento.dataset.nome,

      preco: Number(elemento.dataset.preco || 0),

      qtd,
    });
  });

  // Preserva observações de combos antigos; novos usam o campo geral do combo.
  const observacao =
    document.getElementById("obs-todos-combo-auto")?.value?.trim() ??
    configuracaoTodosComboAuto?.observacao ??
    "";

  configuracaoTodosComboAuto = {
    adicionais,

    observacao,
  };

  atualizarResumoTodosComboAuto();

  atualizarPrecoComboAuto();
}
function atualizarResumoTodosComboAuto() {
  const area = document.getElementById("resumo-todos-combo-auto");

  if (!area) {
    return;
  }

  if (
    !configuracaoTodosComboAuto ||
    ((configuracaoTodosComboAuto.adicionais || []).length === 0 &&
      !configuracaoTodosComboAuto.observacao)
  ) {
    area.innerHTML = "";

    return;
  }

  const partes = [];

  (configuracaoTodosComboAuto.adicionais || []).forEach((adicional) => {
    partes.push(`+ ${adicional.qtd} ${adicional.nome}`);
  });

  if (configuracaoTodosComboAuto.observacao) {
    partes.push(`Obs: ${configuracaoTodosComboAuto.observacao}`);
  }

  area.innerHTML = partes.join("<br>");
}
function fecharConfiguracaoTodosComboAuto() {
  const area = document.getElementById("config-todos-combo-auto");

  if (area) {
    area.style.display = "none";
  }
}

function limparConfiguracaoTodosComboAuto() {
  configuracaoTodosComboAuto = null;

  atualizarResumoTodosComboAuto();

  atualizarPrecoComboAuto();
}
function abrirConfiguracaoLancheComboAuto(numeroLanche) {
  const area = document.getElementById(`config-lanche-combo-auto-${numeroLanche}`);

  if (!area) {
    return;
  }

  if (area.style.display === "block") {
    fecharConfiguracaoLancheComboAuto(numeroLanche);
    return;
  }

  area.style.display = "block";

  const configuracaoAtual = configuracoesLanchesComboAuto[numeroLanche] || {
    adicionais: [],

    observacao: "",
  };

  let html = `

        <button
            type="button"
            class="btn-fechar-modal-auto"
            onclick="
                fecharConfiguracaoLancheComboAuto(
                    ${numeroLanche}
                )
            "
        >
            ×
        </button>


        <h3>
            Lanche ${numeroLanche}
        </h3>

    `;

  html += `<label class="combo-observacao-ui">Obs. deste lanche<textarea id="obs-lanche-combo-auto-${numeroLanche}" placeholder="Ex.: sem tomate" oninput="sincronizarConfiguracaoLancheComboAuto(${numeroLanche})">${escaparOperacao(configuracaoAtual.observacao || "")}</textarea></label><h4 class="combo-acrescimos-titulo-ui">Acréscimos deste lanche</h4>`;
  for (const adicional of adicionaisAutoatendimento) {
    if (!adicionalPermitidoProdutoLojaUI(comboAutoAtual, adicional)) continue;
    const preco = Number(precoAdicionalProdutoLojaUI(comboAutoAtual, adicional)) || 0;
    const salvo = configuracaoAtual.adicionais.find((item) => item.id === adicional.id);

    const qtd = Number(salvo?.qtd || 0);

    html += `

                <div
                    class="
                        adicional-combo-auto
                        adicional-individual-auto-${numeroLanche}
                    "
                    data-id="${adicional.id}"
                    data-nome="${adicional.nome}"
                    data-preco="${preco}"
                >

                    <div class="info-adicional-combo-auto">
 <strong>${adicional.nome}</strong>
 <span>${moedaOperacao(preco)}</span>
 </div>

                    <div class="controle-adicional-combo-auto">


                    <button
                        type="button"
                        onclick="
                            alterarAdicionalLancheComboAuto(
                                ${numeroLanche},
                                '${adicional.id}',
                                -1
                            )
                        "
                    >
                        -
                    </button>


                  <span
    id="qtd-lanche-combo-auto-${numeroLanche}-${adicional.id}"
>
    ${qtd}
</span>


                    <button
                        type="button"
                        onclick="
                            alterarAdicionalLancheComboAuto(
                                ${numeroLanche},
                                '${adicional.id}',
                                1
                            )
                        "
                    >
                        +
                    </button>
                        </div>

                </div>

            `;
  }

  area.innerHTML = html;
}
function alterarAdicionalLancheComboAuto(numeroLanche, adicionalId, valor) {
  if (!permitirAcrescimoComboAuto(valor)) return;
  const span = document.getElementById(`qtd-lanche-combo-auto-${numeroLanche}-${adicionalId}`);

  if (!span) {
    return;
  }

  let qtd = Number(span.textContent || 0);

  qtd += valor;

  if (qtd < 0) {
    qtd = 0;
  }

  span.textContent = qtd;

  sincronizarConfiguracaoLancheComboAuto(numeroLanche);
}
// Aplica cada alteração imediatamente, preservando a seleção ao fechar.
function sincronizarConfiguracaoLancheComboAuto(numeroLanche) {
  const adicionais = [];

  document.querySelectorAll(`.adicional-individual-auto-${numeroLanche}`).forEach((elemento) => {
    const id = elemento.dataset.id;

    const qtd = Number(
      document.getElementById(`qtd-lanche-combo-auto-${numeroLanche}-${id}`)?.textContent || 0,
    );

    if (qtd <= 0) {
      return;
    }

    adicionais.push({
      id,

      nome: elemento.dataset.nome,

      preco: Number(elemento.dataset.preco || 0),

      qtd,
    });
  });

  const observacao =
    document.getElementById(`obs-lanche-combo-auto-${numeroLanche}`)?.value.trim() || "";

  if (adicionais.length === 0 && !observacao) {
    delete configuracoesLanchesComboAuto[numeroLanche];
  } else {
    configuracoesLanchesComboAuto[numeroLanche] = {
      adicionais,

      observacao,
    };
  }

  atualizarStatusLancheComboAuto(numeroLanche);

  atualizarPrecoComboAuto();
}
function atualizarStatusLancheComboAuto(numeroLanche) {
  const area = document.getElementById(`status-lanche-combo-auto-${numeroLanche}`);

  if (!area) {
    return;
  }

  const config = configuracoesLanchesComboAuto[numeroLanche];
  const campo = document.getElementById(`obs-lanche-combo-auto-${numeroLanche}`);
  if (campo) campo.value = config?.observacao || "";

  if (!config) {
    area.innerHTML = "Padrão";

    return;
  }

  const partes = [];

  (config.adicionais || []).forEach((adicional) => {
    partes.push(`+ ${adicional.qtd} ${adicional.nome}`);
  });

  if (config.observacao) {
    partes.push(`Obs: ${config.observacao}`);
  }

  area.innerHTML = partes.join("<br>");
}
function limparConfiguracaoLancheComboAuto(numeroLanche) {
  delete configuracoesLanchesComboAuto[numeroLanche];

  atualizarStatusLancheComboAuto(numeroLanche);

  atualizarPrecoComboAuto();

  fecharConfiguracaoLancheComboAuto(numeroLanche);
}

function fecharConfiguracaoLancheComboAuto(numeroLanche) {
  const area = document.getElementById(`config-lanche-combo-auto-${numeroLanche}`);

  if (area) {
    area.style.display = "none";
  }
}
function atualizarPrecoComboAuto() {
  if (typeof atualizarObservacaoComboUI === "function") atualizarObservacaoComboUI(true);
  if (!comboAutoAtual) {
    return;
  }

  const produto = comboAutoSelecionado();
  const precoBase = Number(produto.preco || 0);
  const descricao = document.getElementById("combo-desc-auto");
  if (descricao) descricao.textContent = produto.descricao || produto.desc || "";

  const qtdLanches = Number(comboAutoAtual.comboQtdLanches || 0);

  let totalAdicionais = 0;

  if (modoPersonalizacaoComboAuto === "todos" && configuracaoTodosComboAuto) {
    (configuracaoTodosComboAuto.adicionais || []).forEach((adicional) => {
      totalAdicionais += Number(adicional.preco || 0) * Number(adicional.qtd || 0) * qtdLanches;
    });
  } else if (modoPersonalizacaoComboAuto === "individual") {
    Object.values(configuracoesLanchesComboAuto).forEach((config) => {
      (config.adicionais || []).forEach((adicional) => {
        totalAdicionais += Number(adicional.preco || 0) * Number(adicional.qtd || 0);
      });
    });
  }

  const precoUnitario = precoBase + totalAdicionais;

  if (comboAutoTemAcrescimos()) {
    quantidadeComboAuto = 1;
    const campoQuantidade = document.getElementById("qtd-combo-auto");
    if (campoQuantidade) campoQuantidade.textContent = "1";
  }
  const quantidade = quantidadeComboAuto;

  const total = precoUnitario * quantidade;

  document.getElementById("combo-preco-auto").textContent = `R$ ${total.toFixed(2)}`;
}
function adicionarComboCarrinhoAuto() {
  if (!comboAutoAtual) {
    return alert("Combo não encontrado.");
  }
  const produto = comboAutoSelecionado();
  if (!varianteNoCardapioLojaUI(produto, turnoCatalogoMesaUI()?.cardapio)) {
    alert("O cardápio desta noite mudou. Reabra o item.");
    return;
  }

  const qtdLanches = Number(comboAutoAtual.comboQtdLanches || 0);

  const temTodos =
    modoPersonalizacaoComboAuto === "todos" &&
    configuracaoTodosComboAuto &&
    ((configuracaoTodosComboAuto.adicionais || []).length > 0 ||
      (configuracaoTodosComboAuto.observacao || "").trim() !== "");

  const temIndividual =
    modoPersonalizacaoComboAuto === "individual" &&
    Object.keys(configuracoesLanchesComboAuto).length > 0;

  const comboPersonalizado = temTodos || temIndividual;

  const quantidade = comboAutoTemAcrescimos() ? 1 : quantidadeComboAuto;

  const lanchesCombo = [];

  for (let numero = 1; numero <= qtdLanches; numero++) {
    let adicionais = [];

    let observacao = "";

    if (temTodos) {
      adicionais = (configuracaoTodosComboAuto.adicionais || []).map((adicional) => ({
        ...adicional,
      }));

      observacao = configuracaoTodosComboAuto.observacao || "";
    } else if (temIndividual) {
      const config = configuracoesLanchesComboAuto[numero];

      if (config) {
        adicionais = (config.adicionais || []).map((adicional) => ({
          ...adicional,
        }));

        observacao = config.observacao || "";
      }
    }

    lanchesCombo.push({
      numero,

      adicionais,

      observacao,
    });
  }

  const totalAdicionais = lanchesCombo.reduce((total, lanche) => {
    const subtotal = (lanche.adicionais || []).reduce((soma, adicional) => {
      return soma + Number(adicional.preco || 0) * Number(adicional.qtd || 0);
    }, 0);

    return total + subtotal;
  }, 0);

  const precoBase = Number(produto.preco || 0);

  const precoUnitario = precoBase + totalAdicionais;

  const novoItem = {
    produtoId: comboAutoAtual.id,

    nome: comboAutoAtual.nome,

    categoria: "combos",
    tipo: produto.tipoCarne || "",

    quantidade,

    precoBase,

    precoUnitario,

    subtotal: precoUnitario * quantidade,

    observacao: document.getElementById("observacao-combo-auto")?.value.trim() || "",

    comboQtdLanches: qtdLanches,
    descricao: produto.desc || produto.descricao || "",
    bebida: comboAutoAtual.bebida || comboAutoAtual.bebidaCombo || "",
    bebidas: comboAutoAtual.bebidas || [],
    comboComponentes: produto.comboComponentes || [],

    comboPersonalizado,

    modoPersonalizacaoCombo: comboPersonalizado ? modoPersonalizacaoComboAuto : "padrao",

    lanchesCombo,

    molhosGratis: [],

    molhosPagos: [],

    totalMolhosPagos: 0,
  };

  const estavaEditando = Number.isInteger(indiceItemAutoEmEdicao);

  if (estavaEditando) {
    carrinhoAutoatendimento[indiceItemAutoEmEdicao] = novoItem;

    indiceItemAutoEmEdicao = null;
  } else {
    carrinhoAutoatendimento.push(novoItem);
  }

  atualizarCarrinhoAuto();

  fecharComboAuto(false);

  // =========================
  // VOLTAR PARA REVISÃO
  // APÓS EDITAR
  // =========================

  if (voltarResumoDepoisEdicaoAuto) {
    voltarResumoDepoisEdicaoAuto = false;

    abrirResumoPedidoAuto();

    return;
  }
}
function fecharComboAuto(voltarResumo = true) {
  const modal = document.getElementById("modal-combo-auto");

  if (modal) {
    modal.style.display = "none";
  }

  // =========================
  // CANCELOU EDIÇÃO
  // =========================

  if (voltarResumo && voltarResumoDepoisEdicaoAuto) {
    indiceItemAutoEmEdicao = null;

    voltarResumoDepoisEdicaoAuto = false;

    abrirResumoPedidoAuto();
  }
}

function fecharModalProdutoAuto(voltarResumo = true) {
  const modal = document.getElementById("modal-produto-auto");

  if (modal) {
    modal.style.display = "none";
  }

  // =========================
  // CANCELOU UMA EDIÇÃO
  // =========================

  if (voltarResumo && voltarResumoDepoisEdicaoAuto) {
    indiceItemAutoEmEdicao = null;

    voltarResumoDepoisEdicaoAuto = false;

    abrirResumoPedidoAuto();
  }
}

function adicionarProdutoCarrinhoAuto() {
  if (!produtoAutoAtual) {
    alert("Produto não encontrado.");

    return;
  }

  // =========================
  // TIPO
  // =========================

  const opcaoTipo = document.querySelector('input[name="tipo-produto-auto"]:checked');

  const padrao = tiposCarneProdutoOperacao(produtoAutoAtual)[0];
  const tipo = opcaoTipo?.value || padrao?.valor || "";
  const precoBase =
    Number(opcaoTipo?.dataset.preco ?? padrao?.preco ?? produtoAutoAtual.preco) || 0;
  if (!varianteNoCardapioLojaUI(produtoAutoAtual, turnoCatalogoMesaUI()?.cardapio, tipo)) {
    alert("O cardápio desta noite mudou. Reabra o item.");
    return;
  }

  // =========================
  // ADICIONAIS
  // =========================

  const adicionais = Object.values(adicionaisAutoSelecionados)
    .filter((adicional) => Number(adicional.qtd || 0) > 0)
    .map((adicional) => ({
      id: adicional.id,

      nome: adicional.nome,

      preco: Number(adicional.preco || 0),

      qtd: Number(adicional.qtd || 0),
    }));

  // =========================
  // SE PERSONALIZADO,
  // 1 UNIDADE POR VEZ
  // =========================

  if (adicionais.length > 0 && quantidadeProdutoAuto > 1) {
    alert("Para adicionais personalizados, selecione apenas 1 unidade por vez.");

    return;
  }

  const totalAdicionais = adicionais.reduce(
    (total, adicional) => total + Number(adicional.preco || 0) * Number(adicional.qtd || 0),

    0,
  );

  const observacao = document.getElementById("obs-produto-auto")?.value.trim() || "";

  const precoUnitario = precoBase + totalAdicionais;

  const novoItem = {
    produtoId: produtoAutoAtual.id,

    nome: produtoAutoAtual.nome,

    categoria: produtoAutoAtual.categoria || "",

    tipo,

    quantidade: quantidadeProdutoAuto,

    precoBase,

    precoUnitario,

    adicionais,

    observacao,

    subtotal: precoUnitario * quantidadeProdutoAuto,

    molhosGratis: [],

    molhosPagos: [],

    totalMolhosPagos: 0,
  };

  const estavaEditando = Number.isInteger(indiceItemAutoEmEdicao);

  if (estavaEditando) {
    carrinhoAutoatendimento[indiceItemAutoEmEdicao] = novoItem;

    indiceItemAutoEmEdicao = null;
  } else {
    carrinhoAutoatendimento.push(novoItem);
  }

  atualizarCarrinhoAuto();
  console.log("Carrinho autoatendimento:", carrinhoAutoatendimento);

  fecharModalProdutoAuto(false);

  if (voltarResumoDepoisEdicaoAuto) {
    voltarResumoDepoisEdicaoAuto = false;

    abrirResumoPedidoAuto();

    return;
  }
}
function abrirResumoPedidoAuto() {
  if (carrinhoAutoatendimento.length === 0) {
    alert("Seu pedido está vazio.");

    return;
  }
  // =========================
  // GARANTIR QUE O MODAL
  // DE PRODUTO NÃO FIQUE
  // POR CIMA DA REVISÃO
  // =========================

  fecharModalProdutoAuto(false);
  const comboAberto = document.getElementById("modal-combo-auto");
  if (comboAberto) comboAberto.style.display = "none";

  const lista = document.getElementById("lista-resumo-auto");

  const totalArea = document.getElementById("total-resumo-auto");

  if (!lista || !totalArea) {
    return;
  }

  let html = "";

  let totalPedido = 0;

  carrinhoAutoatendimento.forEach((item, index) => {
    totalPedido += Number(item.subtotal || 0);

    const adicionaisTexto = (item.adicionais || [])
      .map((adicional) => `+ ${adicional.qtd} ${adicional.nome}`)
      .join("<br>");
    const detalhesCombo = item.categoria === "combos" ? detalhesLanchesComboOperacao(item) : "";

    html += `<article class="resumo-auto-item"><div class="resumo-auto-item-topo"><strong>${Number(item.quantidade || 1)} ${escaparOperacao(item.nome)}</strong><strong class="resumo-auto-preco">${moedaOperacao(item.subtotal || 0)}</strong></div>${item.tipo ? '<p class="resumo-auto-tipo">' + escaparOperacao(item.tipo) + "</p>" : ""}${adicionaisTexto ? '<div class="resumo-auto-extras">' + adicionaisTexto + "</div>" : ""}${detalhesCombo}${item.observacao ? "<p>" + (item.categoria === "combos" ? "Obs. geral: " : "Obs.: ") + escaparOperacao(item.observacao) + "</p>" : ""}<div class="resumo-auto-acoes"><button type="button" onclick="editarItemCarrinhoAuto(${index})">Editar</button><button type="button" onclick="removerItemCarrinhoAuto(${index})">Remover</button></div></article>`;
  });

  lista.innerHTML = html;

  totalArea.textContent = totalPedido.toFixed(2).replace(".", ",");

  const modalResumo = document.getElementById("modal-resumo-auto");

  modalResumo.style.display = "flex";
  modalResumo.querySelector(".modal-conteudo").scrollTop = 0;
  modalResumo.querySelector("button")?.focus({ preventScroll: true });

  modalResumo.style.zIndex = "3000";
}

function editarItemCarrinhoAuto(index) {
  const item = carrinhoAutoatendimento[index];

  if (!item) {
    alert("Item não encontrado.");

    return;
  }

  // =========================
  // COMBO
  // FAREMOS DEPOIS
  // =========================

  if (item.categoria === "combos") {
    editarComboCarrinhoAuto(index);

    return;
  }

  indiceItemAutoEmEdicao = index;

  voltarResumoDepoisEdicaoAuto = true;

  fecharResumoPedidoAuto();

  // =========================
  // ABRIR PRODUTO
  // =========================

  abrirProdutoAutoatendimento(item.produtoId);

  // =========================
  // QUANTIDADE ANTIGA
  // =========================

  quantidadeProdutoAuto = Number(item.quantidade || 1);

  document.getElementById("qtd-produto-auto").textContent = quantidadeProdutoAuto;

  // =========================
  // OBSERVAÇÃO
  // =========================

  document.getElementById("obs-produto-auto").value = item.observacao || "";

  // =========================
  // TIPO
  // =========================

  if (item.tipo) {
    const radioTipo = document.querySelector(
      `input[
                    name="tipo-produto-auto"
                ][
                    value="${item.tipo}"
                ]`,
    );

    if (radioTipo) {
      radioTipo.checked = true;
      atualizarDescricaoProdutoAuto();
    }
  }

  // =========================
  // ADICIONAIS ANTIGOS
  // =========================

  Object.entries(adicionaisAutoSelecionados).forEach(([indexAdicional, adicional]) => {
    const antigo = (item.adicionais || []).find(
      (adicionalAntigo) =>
        adicionalAntigo.id === adicional.id || adicionalAntigo.nome === adicional.nome,
    );

    const quantidade = Number(antigo?.qtd || 0);

    adicional.qtd = quantidade;

    const span = document.getElementById(`qtd-adicional-auto-${indexAdicional}`);

    if (span) {
      span.textContent = quantidade;
    }
  });
  if (typeof atualizarResumoAdicionaisProdutoUI === "function")
    atualizarResumoAdicionaisProdutoUI("lista-adicionais-auto");
}
function editarComboCarrinhoAuto(index) {
  const item = carrinhoAutoatendimento[index];

  if (!item) {
    alert("Combo não encontrado.");

    return;
  }

  const produto = produtosAutoatendimento.find((produto) => produto.id === item.produtoId);

  if (!produto) {
    alert("Produto original do combo não encontrado.");

    return;
  }

  // =========================
  // MARCAR EDIÇÃO
  // =========================

  indiceItemAutoEmEdicao = index;

  voltarResumoDepoisEdicaoAuto = true;

  fecharResumoPedidoAuto();

  // =========================
  // ABRIR COMBO
  // =========================

  abrirComboAutoatendimento(produto);

  const tipoSalvo = String(item.tipo || item.tipoCarne || "").toLowerCase();
  const radioTipo = document.querySelector(`input[name="tipo-combo-auto"][value="${tipoSalvo}"]`);
  if (radioTipo) radioTipo.checked = true;

  // =========================
  // QUANTIDADE
  // =========================

  quantidadeComboAuto = Number(item.quantidade || 1);

  const qtd = document.getElementById("qtd-combo-auto");

  if (qtd) {
    qtd.textContent = quantidadeComboAuto;
  }

  // =========================
  // OBSERVAÇÃO GERAL
  // =========================

  const campoObs = document.getElementById("observacao-combo-auto");

  if (campoObs) {
    campoObs.value = item.observacao || "";
  }

  // =========================
  // RECUPERAR MODO
  // =========================

  const modoSalvo = item.modoPersonalizacaoCombo || "padrao";

  modoPersonalizacaoComboAuto = modoSalvo;

  configuracaoTodosComboAuto = null;

  configuracoesLanchesComboAuto = {};

  // =====================================================
  // APLICAR PARA TODOS
  // =====================================================

  if (modoSalvo === "todos") {
    const primeiroLanche = (item.lanchesCombo || [])[0];

    if (primeiroLanche) {
      configuracaoTodosComboAuto = {
        adicionais: (primeiroLanche.adicionais || []).map((adicional) => ({
          id: adicional.id,

          nome: adicional.nome,

          preco: Number(adicional.preco || 0),

          qtd: Number(adicional.qtd || 0),
        })),

        observacao: primeiroLanche.observacao || "",
      };
    }

    modoPersonalizacaoComboAuto = "todos";

    atualizarResumoTodosComboAuto();
  }

  // =====================================================
  // INDIVIDUAL
  // =====================================================
  else if (modoSalvo === "individual") {
    (item.lanchesCombo || []).forEach((lanche) => {
      const adicionais = (lanche.adicionais || []).map((adicional) => ({
        id: adicional.id,

        nome: adicional.nome,

        preco: Number(adicional.preco || 0),

        qtd: Number(adicional.qtd || 0),
      }));

      const observacao = lanche.observacao || "";

      // Só salva se tiver
      // alguma personalização.

      if (adicionais.length > 0 || observacao) {
        configuracoesLanchesComboAuto[lanche.numero] = {
          adicionais,

          observacao,
        };
      }
    });

    modoPersonalizacaoComboAuto = "individual";

    Object.keys(configuracoesLanchesComboAuto).forEach((numero) => {
      atualizarStatusLancheComboAuto(Number(numero));
    });
  }

  // =====================================================
  // PADRÃO
  // =====================================================
  else {
    modoPersonalizacaoComboAuto = "padrao";

    selecionarModoComboAuto("padrao");
  }

  atualizarPrecoComboAuto();
}

function removerItemCarrinhoAuto(index) {
  carrinhoAutoatendimento.splice(index, 1);

  atualizarCarrinhoAuto();

  if (carrinhoAutoatendimento.length === 0) {
    fecharResumoPedidoAuto();

    return;
  }

  abrirResumoPedidoAuto();
}
function fecharResumoPedidoAuto() {
  const modal = document.getElementById("modal-resumo-auto");

  if (modal) {
    modal.style.display = "none";
  }
}
async function confirmarEnvioPedidoAuto() {
  if (typeof mesaProtegidaUI !== "undefined" && (await mesaProtegidaUI.ativo()))
    return enviarMesaProtegidaUI();
  // =========================
  // VALIDAÇÕES
  // =========================

  if (!sessaoAutoatendimentoAtual) {
    alert("Sessão de atendimento não encontrada.");

    return;
  }

  if (carrinhoAutoatendimento.length === 0) {
    alert("Seu pedido está vazio.");

    return;
  }

  if (sessaoAutoatendimentoAtual.pedidoEnviado === true) {
    alert("Este pedido já foi enviado.");

    mostrarPosPedidoAutoatendimento();

    return;
  }

  // =========================
  // BOTÃO
  // EVITAR CLIQUE DUPLO
  // =========================

  const botao = document.querySelector(
    '#modal-resumo-auto button[onclick*="confirmarEnvioPedidoAuto"]',
  );
  if (botao?.disabled) return;

  if (botao) {
    botao.disabled = true;

    botao.textContent = "Enviando...";
  }
  let pedidoFoiSalvo = false;
  const concluirCarregamento = iniciarCarregamentoUI("Enviando seu pedido para a cozinha…");

  try {
    const agora = new Date();

    const agoraIso = agora.toISOString();

    const agoraMs = agora.getTime();

    // =========================
    // TOTAL
    // =========================

    const valorTotal = carrinhoAutoatendimento.reduce((total, item) => {
      return total + Number(item.subtotal || 0);
    }, 0);

    // =========================
    // PREPARAR ITENS
    //
    // "preco" fica junto
    // para compatibilidade com ADM
    // =========================

    const itens = carrinhoAutoatendimento.map((item) => {
      return {
        ...item,

        quantidade: Number(item.quantidade || 1),

        precoBase: Number(item.precoBase || 0),

        precoUnitario: Number(item.precoUnitario || item.precoBase || 0),

        // O ADM já usa
        // item.preco em pedidos.
        preco: Number(item.precoUnitario || item.precoBase || 0),

        subtotal: Number(item.subtotal || 0),
      };
    });

    // =========================
    // REFERÊNCIAS
    // =========================

    const sessaoRef = db.collection("sessoesMesa").doc(sessaoAutoatendimentoAtual.id);

    const mesaRef = db.collection("mesas").doc(mesaAutoatendimentoId);

    const comandaRef = db.collection("comandas").doc();

    const pedidoRef = db.collection("pedidos").doc();

    const contadorRef = await prepararContadorPedidoOperacao(db);

    // =====================================================
    // TRANSAÇÃO
    //
    // Isso também impede enviar duas vezes
    // apertando o botão rapidamente.
    // =====================================================

    const resultado = await db.runTransaction(async (transaction) => {
      // =========================
      // LER SESSÃO
      // =========================

      const [sessaoDoc, regraLoja] = await Promise.all([
        transaction.get(sessaoRef),
        typeof cardapioNoiteLojaUI === "function"
          ? transaction.get(db.collection("config").doc("loja"))
          : null,
      ]);
      const cardapio = regraLoja?.exists ? cardapioNoiteLojaUI(regraLoja.data()) : null;
      if (cardapio && itens.some((i) => !varianteNoCardapioLojaUI(i, cardapio)))
        throw Error("O cardápio desta noite mudou. Confira os itens do carrinho.");

      if (!sessaoDoc.exists) {
        throw new Error("SESSAO_NAO_EXISTE");
      }

      const sessao = sessaoDoc.data();

      if (sessao.status !== "ativa") {
        throw new Error("SESSAO_ENCERRADA");
      }

      // =========================
      // JÁ ENVIOU
      // =========================

      if (sessao.pedidoEnviado === true) {
        throw new Error("PEDIDO_JA_ENVIADO");
      }

      // =========================
      // GARANTIR MESMA MESA
      // =========================

      if (sessao.mesaId !== mesaAutoatendimentoId) {
        throw new Error("MESA_INVALIDA");
      }

      // =========================
      // LER MESA
      // =========================

      const mesaDoc = await transaction.get(mesaRef);

      if (!mesaDoc.exists) {
        throw new Error("MESA_NAO_EXISTE");
      }

      const mesa = mesaDoc.data();

      // =========================
      // CONTADOR DE PEDIDOS
      // =========================

      const contadorDoc = await transaction.get(contadorRef);

      let numeroPedido = 1;

      if (contadorDoc.exists) {
        numeroPedido = Number(contadorDoc.data().ultimoNumero || 0) + 1;
      }

      transaction.set(
        contadorRef,

        {
          ultimoNumero: numeroPedido,
        },

        {
          merge: true,
        },
      );

      // =====================================================
      // CRIAR COMANDA
      // =====================================================

      transaction.set(
        comandaRef,

        {
          cliente: sessao.nome || "Cliente",

          mesa: Number(mesa.numero),

          mesaId: mesaAutoatendimentoId,

          status: "Aberta",

          // =========================
          // ORIGEM
          // =========================

          origem: "autoatendimento",

          sessaoAutoatendimentoId: sessaoDoc.id,

          pedidoOrigemId: pedidoRef.id,

          // =========================
          // CLIENTE LOGADO
          // =========================

          clienteId: sessao.clienteId || null,
          clienteAuthUid: sessao.clienteAuthUid || null,

          clienteLogado: sessao.clienteLogado === true,

          // =========================
          // ATENDENTE
          // =========================

          atendenteId: null,

          atendenteNome: "Autoatendimento",

          // =========================
          // ITENS
          // =========================

          itens,
          itensEnviadosCozinha: itens,

          valorTotal,

          valorPago: 0,

          // =========================
          // DATA
          // =========================

          criadoEm: agoraMs,
          ...(typeof diasIndiceFinanceiroUI === "function"
            ? { diasConsultaFinanceiro: diasIndiceFinanceiroUI({ criadoEmMs: agoraMs }) }
            : {}),

          criadoEmIso: agoraIso,
        },
      );

      // =====================================================
      // CRIAR PEDIDO
      //
      // É O REGISTRO QUE DEPOIS
      // A COZINHA VAI OUVIR.
      // =====================================================

      transaction.set(
        pedidoRef,

        {
          id: pedidoRef.id,

          numero: numeroPedido,
          numeroDia: numeroPedido,
          diaOperacional: contadorRef.id.replace("contadorPedidos_", ""),

          // =========================
          // CLIENTE
          // =========================

          nome: sessao.nome || "Cliente",

          telefone: "",

          telefoneLimpo: "",

          clienteId: sessao.clienteId || null,
          clienteAuthUid: sessao.clienteAuthUid || null,

          // =========================
          // LOCAL
          // =========================

          tipo: "Local",

          mesa: Number(mesa.numero),

          mesaId: mesaAutoatendimentoId,

          // =========================
          // VÍNCULOS
          // =========================

          comandaId: comandaRef.id,

          sessaoAutoatendimentoId: sessaoDoc.id,

          origem: "autoatendimento",

          // =========================
          // ITENS / VALOR
          // =========================

          itens,

          valorAntesDesconto: valorTotal,

          valorTotal,

          taxaEntrega: 0,

          descontoFidelidade: 0,

          descontoCupom: 0,

          cupomDescontoCodigo: "",

          cupomDescontoNome: "",

          // =========================
          // PAGAMENTO
          //
          // LOCAL PAGA NO FECHAMENTO
          // =========================

          pagamento: "Pendente",

          // =========================
          // COZINHA
          // =========================

          statusCozinha: "novo",

          enviadoCozinhaEm: agoraIso,

          enviadoCozinhaEmMs: agoraMs,

          // =========================
          // CONTROLE
          // =========================

          cancelado: false,

          data: agoraIso,

          dataMs: agoraMs,
          ...(typeof diasIndiceFinanceiroUI === "function"
            ? { diasConsultaFinanceiro: diasIndiceFinanceiroUI({ dataMs: agoraMs }) }
            : {}),
        },
      );

      // =====================================================
      transaction.set(db.collection("filaCozinha").doc(comandaRef.id), {
        origemColecao: "comandas",
        origemId: comandaRef.id,
        numero: numeroPedido,
        numeroDia: numeroPedido,
        diaOperacional: contadorRef.id.replace("contadorPedidos_", ""),
        mesa: Number(mesa.numero),
        cliente: sessao.nome || "Cliente",
        itens,
        status: "aguardando",
        criadoEmMs: agoraMs,
        confirmadoPor: "Autoatendimento",
      });

      // MESA FICA OCUPADA
      // =====================================================

      transaction.update(
        mesaRef,

        {
          ocupada: true,
        },
      );

      // =====================================================
      // SESSÃO NÃO PODE ENVIAR OUTRO
      // PEDIDO SOZINHA
      // =====================================================

      transaction.update(
        sessaoRef,

        {
          pedidoEnviado: true,

          comandaId: comandaRef.id,

          pedidoId: pedidoRef.id,

          atualizadoEm: agoraIso,

          atualizadoEmMs: agoraMs,
        },
      );

      return {
        numeroPedido,

        comandaId: comandaRef.id,

        pedidoId: pedidoRef.id,
      };
    });

    pedidoFoiSalvo = true;
    // =====================================================
    // ATUALIZAR ESTADO LOCAL
    // =====================================================

    sessaoAutoatendimentoAtual.pedidoEnviado = true;

    sessaoAutoatendimentoAtual.comandaId = resultado.comandaId;

    sessaoAutoatendimentoAtual.pedidoId = resultado.pedidoId;

    // =========================
    // LIMPAR CARRINHO
    // =========================

    carrinhoAutoatendimento = [];

    atualizarCarrinhoAuto();

    fecharResumoPedidoAuto();

    // =========================
    // TELA PÓS-PEDIDO
    // =========================

    mostrarPosPedidoAutoatendimento();

    console.log("Pedido enviado:", resultado);
  } catch (erro) {
    console.error("Erro no envio/pós-envio:", erro);

    // =====================================================
    // PEDIDO JÁ FOI SALVO
    // O ERRO FOI SOMENTE NA ATUALIZAÇÃO DA TELA
    // =====================================================

    if (pedidoFoiSalvo) {
      console.warn("Pedido foi salvo corretamente, mas ocorreu erro ao atualizar a interface.");

      try {
        carrinhoAutoatendimento = [];

        fecharResumoPedidoAuto();

        mostrarPosPedidoAutoatendimento();
      } catch (erroTela) {
        console.error("Erro ao recuperar tela pós-pedido:", erroTela);
      }

      return;
    }

    if (erro.message === "PEDIDO_JA_ENVIADO") {
      sessaoAutoatendimentoAtual.pedidoEnviado = true;

      mostrarPosPedidoAutoatendimento();

      return;
    }

    if (erro.message === "SESSAO_ENCERRADA") {
      alert("Esta sessão já foi encerrada.");

      return;
    }

    alert("Não foi possível enviar o pedido. Tente novamente.");
  } finally {
    concluirCarregamento();
    if (botao) {
      botao.disabled = false;

      botao.textContent = "Enviar";
    }
  }
}

function atualizarDescricaoProdutoAuto() {
  const tipo = document.querySelector(
    '#modal-opcoes-tipo-auto input[name="tipo-produto-auto"]:checked',
  );
  document.getElementById("modal-desc-auto").textContent = descricaoProdutoComCarneOperacao(
    produtoAutoAtual,
    tipo?.value,
  );
}
function montarTiposProdutoAuto(produto) {
  const area = document.getElementById("modal-opcoes-tipo-auto");
  if (!area) return;
  const tipos = tiposCarneProdutoOperacao(produto);
  area.dataset.quantidade = tipos.length;
  area.innerHTML =
    tipos.length < 2
      ? ""
      : tipos
          .map(
            (tipo, index) =>
              `<label><input type="radio" name="tipo-produto-auto" value="${tipo.valor}" data-preco="${tipo.preco}" ${index === 0 ? "checked" : ""}><span>${tipo.nome}</span><small>${moedaOperacao(tipo.preco)}</small></label>`,
          )
          .join("");
  area.onchange = atualizarDescricaoProdutoAuto;
  atualizarDescricaoProdutoAuto();
}
function irParaCategoriaAuto(secaoId) {
  const secao = document.getElementById(secaoId);

  if (!secao) {
    return;
  }

  secao.scrollIntoView({
    behavior: "smooth",

    block: "start",
  });
}
function voltarAoTopoCardapio() {
  window.scrollTo({
    top: 0,

    behavior: "smooth",
  });
}
async function abrirLoginAutoatendimento() {
  if (typeof acessoClienteSenhaUI !== "undefined") {
    try {
      if (await window.acessoClienteSenhaUI.ativo()) {
        const cliente = await window.acessoClienteSenhaUI.restaurar();
        if (cliente) {
          await aplicarClienteSenhaUI(cliente);
          await abrirContaAutoatendimento();
          return;
        }
        document.getElementById("modal-login-auto").style.display = "flex";
        return;
      }
    } catch (erro) {
      alert(erro.message);
      return;
    }
  }
  // =========================
  // JÁ ESTÁ LOGADO
  // =========================

  if (sessaoAutoatendimentoAtual?.clienteLogado === true && sessaoAutoatendimentoAtual?.clienteId) {
    await abrirContaAutoatendimento();

    return;
  }
  const modal = document.getElementById("modal-login-auto");

  if (!modal) {
    return;
  }

  const nomeInput = document.getElementById("login-auto-nome");

  const telefoneInput = document.getElementById("login-auto-telefone");

  const status = document.getElementById("status-login-auto");

  if (status) {
    status.innerHTML = "";
  }

  // =====================================================
  // PREENCHER LOGIN SALVO DO SITE
  // =====================================================

  const loginSalvo = localStorage.getItem("clientePedrao");

  if (loginSalvo) {
    try {
      const dados = JSON.parse(loginSalvo);

      if (nomeInput) {
        nomeInput.value = dados.nome || "";
      }

      if (telefoneInput) {
        telefoneInput.value = String(dados.telefone || "")
          .replace(/\D/g, "")
          .slice(0, 11);
      }

      const salvar = document.getElementById("login-auto-salvar");

      if (salvar) {
        salvar.checked = true;
      }
    } catch (erro) {
      console.warn("Login salvo inválido:", erro);
    }
  }

  modal.style.display = "flex";
}
async function abrirContaAutoatendimento() {
  if (!sessaoAutoatendimentoAtual?.clienteId) {
    return;
  }
  if (typeof acessoClienteSenhaUI !== "undefined") {
    try {
      if (await window.acessoClienteSenhaUI.ativo()) {
        const cliente = await window.acessoClienteSenhaUI.restaurar();
        if (!cliente || cliente.telefone !== sessaoAutoatendimentoAtual.clienteId) {
          document.getElementById("modal-login-auto").style.display = "flex";
          return;
        }
      }
    } catch (erro) {
      alert(erro.message);
      return;
    }
  }

  const modal = document.getElementById("modal-conta-auto");

  const area = document.getElementById("conteudo-conta-auto");

  if (!modal || !area) {
    return;
  }

  area.innerHTML = htmlCarregandoUI("Carregando…");

  modal.style.display = "flex";

  try {
    const clienteDoc = await db
      .collection("clientes")
      .doc(sessaoAutoatendimentoAtual.clienteId)
      .get();

    if (!clienteDoc.exists) {
      area.innerHTML = `

                <p>
                    Não foi possível encontrar
                    sua conta.
                </p>

            `;

      return;
    }

    const cliente =
      typeof sincronizarRankMensalClienteUI === "function"
        ? (await sincronizarRankMensalClienteUI(sessaoAutoatendimentoAtual.clienteId)) ||
          clienteDoc.data()
        : clienteDoc.data();

    if (typeof acompanharBeneficiosClientePedraoUI === "function")
      acompanharBeneficiosClientePedraoUI(
        {
          ...cliente,
          telefone: sessaoAutoatendimentoAtual.clienteId,
        },
        atualizarAvataresContaAutoUI,
      );

    const cuponsCliente = await buscarCuponsClienteAuto(sessaoAutoatendimentoAtual.clienteId);

    // =========================
    // AVATAR
    // =========================

    const avatar =
      cliente.avatar ||
      sessaoAutoatendimentoAtual.clienteAvatar ||
      "images/avatares/sem-rank/maionese.webp";

    // =========================
    // BÔNUS
    // =========================

    const bonusDisponivel = Number(cliente.bonusDisponivel || 0);

    const totalFidelidade = Number(cliente.totalFidelidade || 0);

    let htmlBonus = "";

    // Só mostra bloco se
    // fidelidade estiver ativa.
    if (cliente.fidelidadeAtiva === true) {
      // =========================
      // TEM BÔNUS
      // =========================

      if (bonusDisponivel > 0) {
        htmlBonus = `

                    <div
                        class="bloco-conta-auto"
                    >

                        <h3>
                            🎁 Bônus disponível
                        </h3>

                        <strong
                            class="valor-bonus-auto"
                        >
                            R$
                            ${bonusDisponivel.toFixed(2).replace(".", ",")}
                        </strong>

                    </div>

                `;
      } else {
        // =========================
        // QUANTO FALTA
        // =========================

        const progresso = totalFidelidade % 300;

        const falta = progresso === 0 ? 300 : 300 - progresso;

        // Só mostra o valor
        // quando faltar MENOS
        // de R$ 80.
        if (falta < 80) {
          htmlBonus = `

                        <div
                            class="bloco-conta-auto"
                        >

                            <h3>
                                🎁 Falta pouco!
                            </h3>

                            <p>
                                Mais
                                <strong>
                                    R$
                                    ${falta.toFixed(2).replace(".", ",")}
                                </strong>
                                em compras para liberar
                                seu próximo bônus.
                            </p>

                        </div>

                    `;
        } else {
          htmlBonus = `

                        <div
                            class="bloco-conta-auto"
                        >

                            <h3>
                                🎁 Bônus
                            </h3>

                            <p>
                                Continue acumulando
                                benefícios nas suas
                                compras.
                            </p>

                        </div>

                    `;
        }
      }
    }
    let htmlCupons = "";

    if (cuponsCliente.length === 0) {
      htmlCupons = `

        <p>
            Nenhum cupom disponível
            no momento.
        </p>

    `;
    } else {
      htmlCupons = cuponsCliente
        .map((cupom) => {
          let beneficio = "";

          // =========================
          // PEDIDO
          // =========================

          if (cupom.tipo === "pedido" || cupom.tipo === "descontoGeral") {
            if (cupom.modo === "valor") {
              beneficio = `R$ ${Number(cupom.valor || 0)
                .toFixed(2)
                .replace(".", ",")} OFF`;
            } else if (cupom.modo === "porcentagem") {
              beneficio = `${Number(cupom.valor || 0)}% OFF`;
            }
          }

          // =========================
          // TAXA
          // =========================
          else if (cupom.tipo === "taxa") {
            if (cupom.modo === "gratis") {
              beneficio = "Taxa grátis";
            } else if (cupom.modo === "valor") {
              beneficio = `R$ ${Number(cupom.valor || 0)
                .toFixed(2)
                .replace(".", ",")} de desconto`;
            } else if (cupom.modo === "porcentagem") {
              beneficio = `${Number(cupom.valor || 0)}% de desconto`;
            }
          }

          // =========================
          // ITEM
          // =========================
          else if (cupom.tipo === "item") {
            beneficio = cupom.rankRegra?.descontoPorRank
              ? `${cupom.percentualRankAplicado}% OFF em item · ${cupom.rankAplicado}`
              : "Desconto em item";
          }

          return `

                    <div
                        class="cupom-conta-auto"
                    >

                        <strong>
                            ${escaparOperacao(cupom.nome || cupom.codigo)}
                        </strong>


                        ${
                          beneficio
                            ? `

                                    <span>
                                        ${beneficio}
                                    </span>

                                `
                            : ""
                        }


                        <small>
                            Código:
                            ${escaparOperacao(cupom.codigo)}
                        </small>


                        <small>
                            ${
                              cupom.usosRestantes === null
                                ? "Disponível para usar"
                                : cupom.usosRestantes === 1
                                  ? "1 uso disponível"
                                  : `${cupom.usosRestantes} usos disponíveis`
                            }
                        </small>

                    </div>

                `;
        })
        .join("");
    }

    // =========================
    // CONTA
    // =========================

    area.innerHTML = `

            <div
                class="perfil-conta-auto"
            >

                ${typeof htmlAvatarClienteUI === "function" ? htmlAvatarClienteUI(cliente, "avatar-conta-auto", avatar) : `<img src="${avatar}" alt="Avatar" class="avatar-conta-auto">`}


                <h3>
                    ${cliente.nome || "Cliente"}
                </h3>
                <div class="rank-mensal-holder-ui"></div>
                <p>Rank: <button type="button" class="nivel-cliente-ui rank-mensal-abrir-ui" data-nivel="${nivelFidelidadeOperacao(cliente).toLowerCase()}" onclick="abrirRankMensalPerfilUI()" aria-haspopup="dialog">${nivelFidelidadeOperacao(cliente)}</button></p>

            </div>


            ${htmlBonus}
            ${
              cuponsCliente.length && typeof htmlPersonagemRecompensaPedraoUI === "function"
                ? `<section class="cupons-conta-auto-ui" aria-label="Seus cupons"><details><summary>${htmlPersonagemRecompensaPedraoUI("cupom")}<span class="cupons-ver-auto-ui"><span class="cupons-abrir-auto-ui">Ver cupons disponíveis</span><span class="cupons-recolher-auto-ui">Ocultar cupons</span></span></summary><div class="cupons-lista-auto-ui">${htmlCupons}</div></details></section>`
                : ""
            }


            <button
                type="button"
                class="auto-sair-conta-ui"
                onclick="
                    sairContaAutoatendimento()
                "
            >
                🚪 Sair da conta
            </button>

        `;
    if (typeof atualizarAvisoSenhaClienteUI === "function")
      atualizarAvisoSenhaClienteUI(
        { ...cliente, telefone: sessaoAutoatendimentoAtual.clienteId },
        area,
      );
    if (typeof atualizarCartaoRankMensalPerfilUI === "function")
      atualizarCartaoRankMensalPerfilUI({
        ...cliente,
        telefone: sessaoAutoatendimentoAtual.clienteId,
      });
  } catch (erro) {
    console.error("Erro ao abrir conta:", erro);

    area.innerHTML = `

            <p>
                Não foi possível carregar
                sua conta.
            </p>

        `;
  }
}
async function buscarCuponsClienteAuto(clienteId) {
  if (!clienteId) return [];
  try {
    if (typeof checkoutProtegidoUI !== "undefined" && (await checkoutProtegidoUI.ativo())) {
      const dados = await checkoutProtegidoUI.cupons();
      return dados.cupons;
    }
    const clienteRef = db.collection("clientes").doc(String(clienteId));
    const [vinculos, mensagens] = await Promise.all([
      clienteRef.collection("cupons").get(),
      clienteRef.collection("mensagens").where("remetente", "==", "admin").get(),
    ]);
    // Campanhas enviam o código nas mensagens; os vínculos antigos continuam válidos.
    // A leitura da mensagem não consome o cupom nem altera seu limite de usos.
    const porCodigo = new Map();
    for (const mensagem of mensagens.docs) {
      const codigo = String(mensagem.data().cupomCodigo || "").trim();
      if (codigo && !codigo.includes("/")) porCodigo.set(codigo, null);
    }
    for (const docVinculo of vinculos.docs) {
      const vinculo = docVinculo.data();
      const codigo = String(vinculo.codigo || docVinculo.id).trim();
      if (codigo && !codigo.includes("/")) porCodigo.set(codigo, vinculo);
    }
    let clienteRankDoc = null;
    const cuponsDisponiveis = [];
    for (const [codigo, vinculo] of porCodigo) {
      if (vinculo && (vinculo.ativo === false || Number(vinculo.usosRestantes || 0) <= 0)) continue;
      const cupomDoc = await db.collection("cuponsDesconto").doc(codigo).get();
      if (!cupomDoc.exists) continue;
      let cupom = cupomDoc.data();
      if (cupom.rankRegra) {
        clienteRankDoc ||= await clienteRef.get();
        try {
          cupom = resolverCupomRankUI(cupom, clienteRankDoc.exists ? clienteRankDoc.data() : null);
        } catch {
          continue;
        }
      }
      if (
        cupom.ativo !== true ||
        cupom.usadoEm ||
        (cupom.clientesPermitidos && !cupom.clientesPermitidos.includes(String(clienteId)))
      ) {
        continue;
      }
      cuponsDisponiveis.push({
        ...cupom,
        codigo,
        usosRestantes: vinculo ? Number(vinculo.usosRestantes) : cupom.uso === "unico" ? 1 : null,
      });
    }
    return cuponsDisponiveis;
  } catch (erro) {
    console.error("Erro ao buscar cupons do cliente:", erro);

    return [];
  }
}
async function sairContaAutoatendimento() {
  if (typeof mesaProtegidaUI !== "undefined" && (await mesaProtegidaUI.ativo())) {
    if (!sessaoAutoatendimentoAtual) return;
    try {
      await vincularClienteMesaProtegidaUI(true);
      await acessoClienteSenhaUI.sair();
      if (typeof encerrarBeneficiosPedraoUI === "function") encerrarBeneficiosPedraoUI();
      fecharContaAutoatendimento();
    } catch (e) {
      mostrarAvisoUI(e.message, "conferir");
    }
    return;
  }
  if (!sessaoAutoatendimentoAtual) {
    return;
  }

  // =========================
  // PEDIDO JÁ FOI ENVIADO
  // =========================

  if (sessaoAutoatendimentoAtual.pedidoEnviado === true) {
    if (typeof acessoClienteSenhaUI !== "undefined") await window.acessoClienteSenhaUI.sair();
    localStorage.removeItem("clientePedrao");

    alert(
      "O login salvo neste aparelho foi removido. Esta compra continuará vinculada à sua conta.",
    );

    fecharContaAutoatendimento();

    return;
  }

  const confirmar = await confirmarOperacao("Deseja sair da sua conta?");

  if (!confirmar) {
    return;
  }

  try {
    const nomeTemporario =
      sessaoAutoatendimentoAtual.nomeTemporario || sessaoAutoatendimentoAtual.nome || "Cliente";

    // =========================
    // FIREBASE
    // =========================

    await db.collection("sessoesMesa").doc(sessaoAutoatendimentoAtual.id).update({
      nome: nomeTemporario,

      clienteId: null,
      clienteAuthUid: null,

      clienteLogado: false,

      clienteNome: null,

      clienteAvatar: null,

      atualizadoEm: new Date().toISOString(),

      atualizadoEmMs: Date.now(),
    });

    // =========================
    // ESTADO LOCAL
    // =========================

    sessaoAutoatendimentoAtual.nome = nomeTemporario;

    sessaoAutoatendimentoAtual.clienteId = null;
    if (typeof encerrarBeneficiosPedraoUI === "function") encerrarBeneficiosPedraoUI();

    sessaoAutoatendimentoAtual.clienteLogado = false;

    sessaoAutoatendimentoAtual.clienteNome = null;

    sessaoAutoatendimentoAtual.clienteAvatar = null;

    // =========================
    // LOGIN SALVO
    // =========================

    localStorage.removeItem("clientePedrao");
    if (typeof acessoClienteSenhaUI !== "undefined") await window.acessoClienteSenhaUI.sair();

    // =========================
    // NOME NO TOPO
    // =========================

    const nomeTela = document.getElementById("nome-sessao-auto");

    if (nomeTela) {
      nomeTela.textContent = nomeTemporario;
    }

    atualizarIconeLoginAuto();

    fecharContaAutoatendimento();
  } catch (erro) {
    console.error("Erro ao sair da conta:", erro);

    alert("Não foi possível sair da conta.");
  }
}
function fecharContaAutoatendimento() {
  const modal = document.getElementById("modal-conta-auto");

  if (modal) {
    modal.style.display = "none";
  }
}
function fecharLoginAutoatendimento() {
  const modal = document.getElementById("modal-login-auto");

  if (modal) {
    modal.style.display = "none";
  }
}
document.addEventListener("input", (event) => {
  if (event.target.id === "login-auto-telefone") {
    event.target.value = event.target.value.replace(/\D/g, "").slice(0, 11);
  }
});
async function entrarClienteAutoatendimento(clienteAutenticado = null) {
  if (!sessaoAutoatendimentoAtual) {
    alert("Sessão da mesa não encontrada.");

    return;
  }
  if (typeof acessoClienteSenhaUI !== "undefined") {
    try {
      if (await window.acessoClienteSenhaUI.ativo()) {
        // Um argumento do navegador nunca é aceito como prova de identidade.
        if (clienteAutenticado) clienteAutenticado = await window.acessoClienteSenhaUI.restaurar();
        else
          clienteAutenticado = await window.acessoClienteSenhaUI.entrar({
            nome: document.getElementById("login-auto-nome")?.value.trim() || "",
            telefone:
              document.getElementById("login-auto-telefone")?.value.replace(/\D/g, "") || "",
            senha: document.getElementById("login-auto-senha-protegida")?.value || "",
            lembrar: document.getElementById("login-auto-salvar")?.checked === true,
          });
        if (!clienteAutenticado) throw Error("Entre novamente na sua conta.");
        if (clienteAutenticado.precisaCriarSenha === true) {
          await aplicarClienteSenhaUI(clienteAutenticado);
          return;
        }
        document.getElementById("login-auto-nome").value = clienteAutenticado.nome;
        document.getElementById("login-auto-telefone").value = clienteAutenticado.telefone;
      }
    } catch (erro) {
      alert(erro.message);
      return;
    } finally {
      const senha = document.getElementById("login-auto-senha-protegida");
      if (senha) senha.value = "";
    }
  }

  if (typeof mesaProtegidaUI !== "undefined" && (await mesaProtegidaUI.ativo())) {
    try {
      await vincularClienteMesaProtegidaUI();
    } catch (e) {
      mostrarAvisoUI(e.message, "conferir");
    }
    return;
  }
  const nome = document.getElementById("login-auto-nome")?.value.trim() || "";

  const telefone =
    document.getElementById("login-auto-telefone")?.value.replace(/\D/g, "").slice(0, 11) || "";

  const salvarLogin = document.getElementById("login-auto-salvar")?.checked === true;

  // =========================
  // VALIDAR
  // =========================

  if (!nome) {
    alert("Informe seu nome.");

    return;
  }

  if (telefone.length !== 11) {
    alert("Informe o celular completo com DDD.");

    return;
  }

  try {
    // =========================
    // BUSCAR CLIENTE
    // =========================

    const clienteRef = db.collection("clientes").doc(telefone);

    const clienteDoc = await clienteRef.get();

    if (!clienteDoc.exists) {
      alert("Cliente não encontrado. Você pode continuar seu pedido normalmente sem login.");

      return;
    }

    const cliente = clienteDoc.data();
    const nomeConta = cliente.nome || nome;

    const avatarConta = cliente.avatar || "images/avatares/sem-rank/maionese.webp";

    const nomeTemporario =
      sessaoAutoatendimentoAtual.clienteLogado === true
        ? sessaoAutoatendimentoAtual.nomeTemporario || ""
        : sessaoAutoatendimentoAtual.nome || "";

    // =========================
    // CONFERIR NOME
    // MESMA REGRA DO SITE
    // =========================

    const nomeDigitado = nome.toLowerCase().trim();

    const nomeCadastrado = String(cliente.nome || "")
      .toLowerCase()
      .trim();

    if (nomeDigitado !== nomeCadastrado) {
      alert("Nome e telefone não conferem com o cadastro.");

      return;
    }

    // =====================================================
    // ATUALIZAR SESSÃO
    // =====================================================

    await db
      .collection("sessoesMesa")
      .doc(sessaoAutoatendimentoAtual.id)
      .update({
        // Nome que passa a valer
        nome: nomeConta,

        // Nome digitado ao entrar
        // fica só como histórico.
        nomeTemporario: nomeTemporario,

        clienteId: telefone,
        clienteAuthUid: clienteAutenticado?.authUid || null,

        clienteLogado: true,

        clienteNome: nomeConta,

        clienteAvatar: avatarConta,

        atualizadoEm: new Date().toISOString(),

        atualizadoEmMs: Date.now(),
      });

    // =====================================================
    // SE JÁ EXISTE COMANDA,
    // VINCULAR TAMBÉM
    // =====================================================

    if (sessaoAutoatendimentoAtual.comandaId) {
      await db
        .collection("comandas")
        .doc(sessaoAutoatendimentoAtual.comandaId)
        .update({
          // IMPORTANTE:
          // troca "gf" por "Pedro"
          cliente: nomeConta,

          clienteId: telefone,
          clienteAuthUid: clienteAutenticado?.authUid || null,

          clienteLogado: true,

          clienteNomeCadastro: nomeConta,
        });
    }

    // =====================================================
    // SE O PEDIDO JÁ FOI CRIADO,
    // VINCULAR AO HISTÓRICO
    // =====================================================

    if (sessaoAutoatendimentoAtual.pedidoId) {
      await db
        .collection("pedidos")
        .doc(sessaoAutoatendimentoAtual.pedidoId)
        .update({
          nome: nomeConta,

          clienteId: telefone,
          clienteAuthUid: clienteAutenticado?.authUid || null,

          telefone: cliente.telefone || telefone,

          telefoneLimpo: telefone,

          codigoCliente: cliente.codigoAtivacao || "",

          fidelidadeAtivaNoPedido: cliente.fidelidadeAtiva === true,
        });
    }

    // =====================================================
    // ESTADO LOCAL
    // =====================================================

    sessaoAutoatendimentoAtual.nome = nomeConta;

    sessaoAutoatendimentoAtual.nomeTemporario = nomeTemporario;

    sessaoAutoatendimentoAtual.clienteId = telefone;
    sessaoAutoatendimentoAtual.clienteAuthUid = clienteAutenticado?.authUid || null;

    sessaoAutoatendimentoAtual.clienteLogado = true;

    sessaoAutoatendimentoAtual.clienteNome = nomeConta;

    sessaoAutoatendimentoAtual.clienteAvatar = avatarConta;

    // =====================================================
    // SALVAR LOGIN NESTE APARELHO
    // =====================================================

    if (salvarLogin) {
      localStorage.setItem(
        "clientePedrao",

        JSON.stringify({
          telefone: cliente.telefone || telefone,

          nome: cliente.nome || nome,

          avatar: cliente.avatar || "images/avatares/sem-rank/maionese.webp",
        }),
      );
    } else {
      localStorage.removeItem("clientePedrao");
    }
    sessaoAutoatendimentoAtual.nome = nomeConta;

    sessaoAutoatendimentoAtual.nomeTemporario = nomeTemporario;

    sessaoAutoatendimentoAtual.clienteId = telefone;

    sessaoAutoatendimentoAtual.clienteLogado = true;

    sessaoAutoatendimentoAtual.clienteNome = nomeConta;

    sessaoAutoatendimentoAtual.clienteAvatar = avatarConta;

    // =========================
    // ATUALIZAR NOME NA TELA
    // =========================

    const nomeTela = document.getElementById("nome-sessao-auto");

    if (nomeTela) {
      nomeTela.textContent = nomeConta;
    }

    // =========================
    // ATUALIZAR AVATAR
    // =========================

    atualizarIconeLoginAuto();

    fecharLoginAutoatendimento();

    mostrarBoasVindasUI(nomeConta);
    if (typeof acompanharBeneficiosClientePedraoUI === "function")
      acompanharBeneficiosClientePedraoUI({ ...cliente, telefone }, atualizarAvataresContaAutoUI);
  } catch (erro) {
    console.error("Erro no login do autoatendimento:", erro);

    alert("Não foi possível realizar o login.");
  }
}
function atualizarAvataresContaAutoUI(cliente) {
  if (
    !sessaoAutoatendimentoAtual?.clienteLogado ||
    String(sessaoAutoatendimentoAtual.clienteId) !== String(cliente.telefone) ||
    typeof aplicarAvatarClienteUI !== "function"
  )
    return;
  sessaoAutoatendimentoAtual.clienteAvatar = dadosAvatarClienteUI(cliente).src;
  sessaoAutoatendimentoAtual.clienteNivel = cliente.nivelCliente;
  sessaoAutoatendimentoAtual.clienteFidelidadeAtiva = cliente.fidelidadeAtiva;
  aplicarAvatarClienteUI(document.querySelector("#modal-conta-auto .avatar-conta-auto"), cliente);
  const nivel = document.querySelector("#modal-conta-auto .nivel-cliente-ui");
  if (nivel) {
    nivel.textContent = nivelFidelidadeOperacao(cliente);
    nivel.dataset.nivel = nivel.textContent.toLowerCase();
  }
  atualizarIconeLoginAuto();
}

function atualizarIconeLoginAuto() {
  const botao = document.getElementById("btn-login-auto");

  if (!botao) {
    return;
  }

  if (sessaoAutoatendimentoAtual?.clienteLogado === true) {
    const avatar =
      sessaoAutoatendimentoAtual.clienteAvatar || "images/avatares/sem-rank/maionese.webp";

    botao.innerHTML = `

            <img
                src="${avatar}"
                alt="Minha conta"
                class="avatar-login-auto"
            >

        `;

    botao.title = "Minha conta";
    if (typeof aplicarAvatarClienteUI === "function")
      aplicarAvatarClienteUI(botao.querySelector("img"), {
        avatar,
        nivelCliente: sessaoAutoatendimentoAtual.clienteNivel,
        fidelidadeAtiva: sessaoAutoatendimentoAtual.clienteFidelidadeAtiva,
      });
  } else {
    botao.innerHTML = "👤";

    botao.title = "Entrar";
  }
}

function htmlAbasMesaAutoUI() {
  return `<section class="auto-minha-mesa" id="superficie-mesa-auto" hidden></section>
    <div class="auto-abas-fixas">
      <button type="button" id="btn-enviar-pedido-auto" class="auto-total-carrinho" onclick="abrirResumoPedidoAuto()" hidden>
        <span aria-hidden="true">🛒</span> <span id="valor-carrinho-casinha-auto"></span>
      </button>
      <nav aria-label="Autoatendimento" class="auto-abas-mesa">
        <button type="button" id="aba-cardapio-auto" aria-label="Cardápio" aria-pressed="true" title="Cardápio" onclick="mostrarAbaMesaAutoUI('cardapio')"><span aria-hidden="true">🍔</span></button>
        <button type="button" id="aba-mesa-auto" aria-label="Minha mesa" aria-pressed="false" title="Minha mesa" onclick="mostrarAbaMesaAutoUI('mesa')"><span aria-hidden="true">🏠</span></button>
      </nav>
    </div>`;
}

function pedidoPendenteCasinhaAutoUI() {
  const sessao = sessaoAutoatendimentoAtual;
  const id = sessao?.pedidoId;
  if (!id) return null;
  return (sessao.pedidosMesa || []).find(
    (pedido) =>
      pedido.id === id &&
      !pedido.cancelado &&
      !pedido.pagamentoConfirmado &&
      (sessao.pagamentoAntecipado || pedido.onlineContaMesa || pedido.aguardandoBalcao),
  );
}

function desenharCasinhaAutoUI() {
  const painel = document.getElementById("superficie-mesa-auto");
  const s = sessaoAutoatendimentoAtual;
  if (!painel || painel.hidden || !s) return;
  const pedidos = (s.pedidosMesa || []).filter((p) => !p.cancelado);
  const saldo = Number(s.saldoMesa || 0);
  const pago = Number(s.totalPagoMesa || 0);
  const pendente = pedidoPendenteCasinhaAutoUI();
  const solicitarConta = !s.pagamentoAntecipado && saldo > 0;
  painel.innerHTML = `<header class="auto-minha-mesa-topo">
    <img src="images/personagens-pedrao/ui/mago-tranquilo.webp" alt="" width="88" height="88" decoding="async">
    <h2>Mesa ${Number(s.mesaNumero)}</h2><p>${pedidos.length ? "Comanda de " : ""}${escaparOperacao(s.nome || "Cliente")}</p>
  </header>
  ${pedidos.length ? `<div class="auto-minha-mesa-saldo"><span>${saldo > 0 ? (s.pagamentoAntecipado ? "Falta pagar" : "Em aberto") : "Total pago"}</span><strong>${moedaOperacao(saldo > 0 ? saldo : pago)}</strong></div>` : ""}
  <div class="auto-minha-mesa-acoes">
    <button type="button" class="auto-mesa-chamado ${s.atendenteChamado ? "chamado-enviado" : ""}" data-chamar-atendente onclick="chamarAtendenteAuto()">Chamar atendente</button>
    ${solicitarConta ? '<button type="button" data-pedir-conta onclick="pedirContaCasinhaAutoUI()">Pedir a conta</button>' : ""}
  </div>
  ${pendente ? `<button type="button" class="auto-mesa-pagamento" onclick="mostrarPagamentoCasinhaAutoUI()">${pendente.aguardandoBalcao ? "Aguardando pagamento no balcão · Ver" : "Continuar pagamento"}</button>` : ""}
  <section class="auto-minha-mesa-pedidos" aria-labelledby="auto-mesa-pedidos-titulo"><h3 id="auto-mesa-pedidos-titulo">Pedidos enviados</h3>
    ${
      pedidos.length
        ? pedidos
            .map(
              (p) => `<article>
      <header><strong>Pedido${Number(p.numero) > 0 ? ` ${Number(p.numero)}` : ""}</strong><span class="${p.pagamentoConfirmado ? "auto-mesa-pago" : ""}">${p.pagamentoConfirmado ? "✓ Pago" : p.enviadoCozinhaEmMs ? "Enviado à cozinha" : "Aguardando pagamento"}</span></header>
      <ul>${(p.itens || []).map((i) => `<li><span>${Number(i.quantidade || i.qtd || 1)} ${escaparOperacao(i.nome || "Item")}</span><strong>${moedaOperacao(i.subtotal || 0)}</strong></li>`).join("")}</ul>
    </article>`,
            )
            .join("")
        : '<p class="auto-mesa-sem-pedidos">Nenhum item enviado ainda.</p>'
    }
  </section>`;
}

let leituraCasinhaAutoUI;
let ultimaLeituraCasinhaAutoUI = 0;
async function atualizarCasinhaAutoUI(forcar = false) {
  const atual = sessaoAutoatendimentoAtual;
  if (!atual?.pedidoEnviado || typeof mesaProtegidaUI?.minhaMesa !== "function") return;
  if (leituraCasinhaAutoUI) return leituraCasinhaAutoUI;
  if (!forcar && Date.now() - ultimaLeituraCasinhaAutoUI < 20000) return;
  ultimaLeituraCasinhaAutoUI = Date.now();
  leituraCasinhaAutoUI = (async () => {
    try {
      const dados = await mesaProtegidaUI.minhaMesa(atual.mesaNumero);
      if (sessaoAutoatendimentoAtual !== atual) return;
      if (dados.sessaoEncerrada) return mostrarAtendimentoEncerradoAutoUI();
      if (dados.sessao) {
        sessaoAutoatendimentoAtual = { ...atual, ...dados.sessao };
        desenharCasinhaAutoUI();
      }
    } catch (erro) {
      if (erro.status === 410 && sessaoAutoatendimentoAtual === atual)
        mostrarAtendimentoEncerradoAutoUI();
    } finally {
      leituraCasinhaAutoUI = null;
    }
  })();
  return leituraCasinhaAutoUI;
}

function mostrarAbaMesaAutoUI(aba, consultar = true) {
  const painel = document.getElementById("superficie-mesa-auto");
  const cardapio = document.getElementById("superficie-cardapio-auto");
  if (!painel || !cardapio) return;
  painel.hidden = aba !== "mesa";
  cardapio.hidden = !painel.hidden;
  document.getElementById("aba-mesa-auto").setAttribute("aria-pressed", String(!painel.hidden));
  document.getElementById("aba-cardapio-auto").setAttribute("aria-pressed", String(painel.hidden));
  atualizarCarrinhoAuto();
  if (!painel.hidden) {
    desenharCasinhaAutoUI();
    if (consultar) atualizarCasinhaAutoUI();
  }
  if (consultar) window.scrollTo(0, 0);
}

function mostrarPosPedidoAutoatendimento() {
  if (Array.isArray(sessaoAutoatendimentoAtual?.pedidosMesa)) {
    ultimaLeituraCasinhaAutoUI = Date.now();
    mostrarAbaMesaAutoUI("mesa", false);
    acompanharSessaoEnviadaAutoUI();
    window.scrollTo(0, 0);
    if (pedidoPendenteCasinhaAutoUI()) return mostrarPagamentoCasinhaAutoUI();
    return;
  }
  if (sessaoAutoatendimentoAtual?.pagamentoAntecipado) return mostrarPagamentoMesaAntecipadoUI();
  const area = document.getElementById("area-autoatendimento");
  if (!area || !sessaoAutoatendimentoAtual) return;
  area.innerHTML = `<section class="auto-pos-pedido">
    <div class="auto-pos-pedido-topo"><h2>🍔 PEDRÃO LANCHES</h2><p>Mesa ${Number(sessaoAutoatendimentoAtual.mesaNumero)}</p></div>
    <div class="auto-pedido-enviado">
      ${typeof imagemPersonagemPedraoUI === "function" ? `<img class="auto-personagem-pedido-ui" src="${imagemPersonagemPedraoUI("pedido")}" alt="" width="132" height="132" decoding="async">` : ""}
      <div><h2>✅ Pedido enviado!</h2><p>Seu pedido foi enviado para preparo.</p></div>
    </div>
    <div class="auto-acoes-pos-pedido"><button type="button" onclick="chamarAtendenteAuto()">🔔 Chamar atendente</button><button type="button" onclick="pedirContaAuto()">💰 Pedir a conta</button></div>
  </section>`;
  acompanharSessaoEnviadaAutoUI();
  window.scrollTo(0, 0);
}

let carregamentoPagamentoMesaUI;
function carregarPagamentoMesaUI() {
  carregamentoPagamentoMesaUI ||= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "js/pagamentos-online-ui.js?v=20261210-1";
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject(Error("Não foi possível abrir o pagamento. Confira a conexão e tente de novo."));
    };
    document.head.append(script);
  }).catch((erro) => {
    carregamentoPagamentoMesaUI = null;
    throw erro;
  });
  return carregamentoPagamentoMesaUI;
}

function abrirJanelaMesaAutoUI(id, titulo, aoVoltar) {
  if (document.getElementById(id)) return null;
  const dialog = document.createElement("dialog");
  dialog.id = id;
  dialog.className = "auto-dialogo-mesa";
  dialog.setAttribute("aria-labelledby", `${id}-titulo`);
  dialog.innerHTML = `<header>${aoVoltar ? '<button class="auto-mesa-voltar" type="button">← Voltar</button>' : ""}
    <h2 id="${id}-titulo">${escaparOperacao(titulo)}</h2><button class="auto-mesa-fechar ui-x" type="button" aria-label="Fechar janela">×</button></header>
    <div class="auto-dialogo-mesa-conteudo"></div>`;
  dialog.querySelector(".auto-mesa-fechar").onclick = () => dialog.close();
  if (aoVoltar) {
    const voltar = dialog.querySelector(".auto-mesa-voltar");
    voltar.onclick = async () => {
      voltar.disabled = true;
      try {
        if ((await aoVoltar()) !== false && dialog.open) dialog.close();
      } finally {
        voltar.disabled = false;
      }
    };
  }
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

let solicitandoContaCasinhaAutoUI = false;
async function solicitarContaCasinhaAutoUI() {
  if (solicitandoContaCasinhaAutoUI) return;
  solicitandoContaCasinhaAutoUI = true;
  try {
    if (await criarChamadoAutoatendimento("conta"))
      mostrarAvisoUI("Conta solicitada. O atendente vai levar a conta até você.", "chamado");
  } finally {
    solicitandoContaCasinhaAutoUI = false;
  }
}

function pedirContaCasinhaAutoUI() {
  const sessao = sessaoAutoatendimentoAtual;
  if (!sessao || sessao.pagamentoAntecipado) return;
  if (sessao.modoPagamento !== "opcional") return solicitarContaCasinhaAutoUI();
  const dialog = abrirJanelaMesaAutoUI("opcoes-conta-casinha", "Como deseja pagar?");
  if (!dialog) return;
  const area = dialog.querySelector(".auto-dialogo-mesa-conteudo");
  area.innerHTML = `<div class="auto-mesa-opcoes-conta"><button type="button" data-conta-atendente>Pagar com o atendente</button><button type="button" data-conta-online>Pagar online</button></div><p data-erro role="status"></p>`;
  area.querySelector("[data-conta-atendente]").onclick = () => {
    dialog.close();
    solicitarContaCasinhaAutoUI();
  };
  area.querySelector("[data-conta-online]").onclick = async () => {
    const botoes = [...area.querySelectorAll("button")];
    if (botoes.some((b) => b.disabled)) return;
    botoes.forEach((b) => (b.disabled = true));
    try {
      await carregarPagamentoMesaUI();
      if (!dialog.open) return;
      const dados = await mesaProtegidaUI.prepararConta(sessao.mesaNumero);
      if (sessaoAutoatendimentoAtual?.id !== sessao.id) return;
      sessaoAutoatendimentoAtual = { ...sessaoAutoatendimentoAtual, ...dados.sessao };
      desenharCasinhaAutoUI();
      if (!dialog.open) return;
      dialog.close();
      mostrarPagamentoCasinhaAutoUI();
    } catch (erro) {
      area.querySelector("[data-erro]").textContent = erro.message;
    } finally {
      botoes.forEach((b) => (b.disabled = false));
    }
  };
}

function somaValoresMesaAutoUI(pedidos, campo, atual) {
  return (
    pedidos.reduce(
      (soma, p) => soma + Math.round(Number(p[campo] || 0) * 100),
      Math.round(atual * 100),
    ) / 100
  );
}

async function mostrarPagamentoCasinhaAutoUI() {
  const sessao = sessaoAutoatendimentoAtual;
  if (!sessao) return;
  const dialog = abrirJanelaMesaAutoUI("pagamento-casinha-auto", "Conferir pagamento", () =>
    sessao.pagamentoAntecipado ? voltarPagamentoMesaAntecipadoUI() : true,
  );
  if (!dialog) return;
  const painel = dialog.querySelector(".auto-dialogo-mesa-conteudo");
  painel.innerHTML = htmlCarregandoUI("Abrindo pagamento…");
  try {
    await carregarPagamentoMesaUI();
  } catch (erro) {
    painel.textContent = erro.message;
    return;
  }
  if (!dialog.open || sessaoAutoatendimentoAtual?.id !== sessao.id) return;
  montarPagamentoAntecipadoUI(
    painel,
    mesaProtegidaUI.credencialPagamento(Number(sessao.mesaNumero)),
    async () => {
      if (dialog.open) dialog.close();
      await atualizarCasinhaAutoUI(true);
      mostrarAbaMesaAutoUI("mesa", false);
    },
    null,
    {
      beneficiosMesa: true,
      nome: sessao.nome,
      aoAtualizar(p) {
        const atual = sessaoAutoatendimentoAtual;
        if (!atual || atual.pedidoId !== p.pedidoId) return;
        const pedido = atual.pedidosMesa.find((v) => v.id === p.pedidoId);
        if (!pedido) return;
        const outros = atual.pedidosMesa.filter((v) => v.id !== p.pedidoId);
        pedido.aguardandoBalcao = p.balcao;
        pedido.pagamentoConfirmado = p.quitado;
        pedido.saldoPendente = p.saldo;
        pedido.valorPago = p.recebido;
        atual.saldoMesa = somaValoresMesaAutoUI(outros, "saldoPendente", p.saldo);
        atual.totalPagoMesa = somaValoresMesaAutoUI(outros, "valorPago", p.recebido);
        desenharCasinhaAutoUI();
      },
    },
  );
}

async function mostrarPagamentoMesaAntecipadoUI() {
  document.body?.classList.add("auto-pagamento-ativo-ui");
  const area = document.getElementById("area-autoatendimento");
  const sessao = sessaoAutoatendimentoAtual;
  if (!area || !sessao) return;
  area.innerHTML =
    '<section class="auto-pos-pedido"><div class="auto-pagamento-cabecalho"><button type="button" class="auto-pagamento-voltar" onclick="voltarPagamentoMesaAntecipadoUI()">← Voltar</button><h2>Pagamento</h2></div><div data-pagamento-mesa></div></section>';
  const painel = area.querySelector("[data-pagamento-mesa]");
  painel.innerHTML = htmlCarregandoUI("Abrindo pagamento…");
  try {
    await carregarPagamentoMesaUI();
  } catch {
    painel.innerHTML =
      '<p>Não foi possível abrir o pagamento.</p><button type="button" onclick="mostrarPagamentoMesaAntecipadoUI()">Tentar novamente</button>';
    return;
  }
  if (!painel.isConnected || sessaoAutoatendimentoAtual !== sessao) return;
  montarPagamentoAntecipadoUI(
    painel,
    mesaProtegidaUI.credencialPagamento(Number(sessao.mesaNumero)),
    (p) => {
      area.innerHTML = `<section class="auto-pos-pedido pagamento-online-ui pagamento-cliente-ui"><div class="pagamento-online-sucesso"><img src="images/personagens-pedrao/mago-pedido-confirmado.webp" alt=""><h2>✓ Pedido enviado à cozinha</h2><p>Mesa ${Number(p.mesa)}</p><p>Pagamento confirmado: ${moedaOperacao(p.recebido)}</p></div><div class="pagamento-itens-confirmados" data-itens-pedido></div><button type="button" data-pedir-novamente>Pedir novamente</button></section>`;
      for (const i of p.itens) {
        const linha = document.createElement("p");
        linha.textContent = `${i.quantidade || i.qtd || 1} ${i.nome}`;
        area.querySelector("[data-itens-pedido]").append(linha);
      }
      area.querySelector("[data-pedir-novamente]").onclick = async (e) => {
        e.target.disabled = true;
        try {
          mesaProtegidaUI.apagar(Number(sessao.mesaNumero));
          carrinhoAutoatendimento = [];
          await criarSessaoMesaProtegidaUI(sessao.nome);
        } catch (erro) {
          mostrarAvisoUI(erro.message, "conferir");
        } finally {
          if (e.target.isConnected) e.target.disabled = false;
        }
      };
      const chamar = document.createElement("button");
      chamar.type = "button";
      chamar.textContent = "👋 Chamar atendente";
      chamar.dataset.chamarAtendente = "";
      chamar.onclick = () => chamarAtendenteAuto();
      if (sessaoAutoatendimentoAtual.atendenteChamado) chamar.classList.add("chamado-enviado");
      area.querySelector(".auto-pos-pedido").append(chamar);
    },
  );
}
async function voltarPagamentoMesaAntecipadoUI() {
  const n = Number(sessaoAutoatendimentoAtual?.mesaNumero);
  if (!n) return false;
  try {
    await carregarPagamentoMesaUI();
    const cred = mesaProtegidaUI.credencialPagamento(n);
    await chamarPagamentoOnlineUI("trocarCobranca", cred);
    const { pedido: p } = await chamarPagamentoOnlineUI("estado", cred);
    const casinha = Array.isArray(sessaoAutoatendimentoAtual.pedidosMesa);
    if (p.enviadoCozinha || p.quitado) {
      if (!casinha) return mostrarPagamentoMesaAntecipadoUI();
      await atualizarCasinhaAutoUI(true);
      return true;
    }
    if (
      casinha &&
      !p.recebido &&
      (p.beneficiosMesaPendentes || p.descontoCupom || p.descontoFidelidade || p.dinheiroPrevisto)
    )
      await chamarPagamentoOnlineUI("liberarBeneficiosMesa", cred);
    carrinhoAutoatendimento = p.itens.map((i) => ({
      ...i,
      id: i.produtoId,
      produtoId: i.produtoId,
      qtd: i.quantidade,
      quantidade: i.quantidade,
      obs: i.observacao,
    }));
    sessaoAutoatendimentoAtual = {
      ...sessaoAutoatendimentoAtual,
      pedidoEnviado: false,
      editandoPagamento: true,
    };
    if (casinha) mostrarAbaMesaAutoUI("cardapio");
    else {
      await mostrarSessaoAutoatendimento();
      atualizarCarrinhoAuto();
    }
    return true;
  } catch (e) {
    mostrarAvisoUI(e.message, "conferir");
    return false;
  }
}

let solicitacaoMesaEmAndamentoAutoUI = false;
async function acompanharSolicitacaoMesaAutoUI(tipo, enviar) {
  if (solicitacaoMesaEmAndamentoAutoUI) return false;
  const concluir = iniciarCarregamentoUI(
    tipo === "conta" ? "Solicitando a conta…" : "Chamando o atendente…",
  );
  solicitacaoMesaEmAndamentoAutoUI = true;
  try {
    return await enviar();
  } catch {
    mostrarAvisoUI("Não foi possível enviar a solicitação. Tente novamente.", "conferir");
    return false;
  } finally {
    concluir();
    solicitacaoMesaEmAndamentoAutoUI = false;
  }
}

function criarChamadoAutoatendimento(tipo) {
  return acompanharSolicitacaoMesaAutoUI(tipo, () => enviarChamadoAutoatendimento(tipo));
}

async function enviarChamadoAutoatendimento(tipo) {
  if (typeof mesaProtegidaUI !== "undefined" && (await mesaProtegidaUI.ativo()))
    return solicitarMesaProtegidaUI(tipo);
  if (!sessaoAutoatendimentoAtual) {
    alert("Sessão não encontrada.");

    return false;
  }

  if (!(await validarAcaoSessaoEnviadaAutoUI())) return false;

  try {
    // =========================
    // VER SE JÁ EXISTE CHAMADO
    // DESTA SESSÃO
    // =========================

    const snap = await db
      .collection("chamadosMesa")
      .where("sessaoAutoatendimentoId", "==", sessaoAutoatendimentoAtual.id)
      .where("status", "==", "aberto")
      .get();

    // =========================
    // JÁ EXISTE UM ABERTO
    // =========================

    if (!snap.empty) {
      const chamadoExistente = snap.docs[0].data();

      if (chamadoExistente.tipo === tipo) {
        alert(
          tipo === "conta"
            ? "A conta já foi solicitada. Aguarde o atendente."
            : "O atendente já foi chamado. Aguarde um momento.",
          "pressa",
        );

        return false;
      }

      alert("Você já possui uma solicitação aberta. Aguarde o atendente.", "solicitacao");

      return false;
    }

    const agora = new Date();

    await db.collection("chamadosMesa").add({
      mesaId: mesaAutoatendimentoId,

      mesaNumero: Number(sessaoAutoatendimentoAtual.mesaNumero),

      sessaoAutoatendimentoId: sessaoAutoatendimentoAtual.id,

      comandaId: sessaoAutoatendimentoAtual.comandaId || null,

      cliente: sessaoAutoatendimentoAtual.nome || "Cliente",

      tipo,

      origem: "autoatendimento",

      status: "aberto",

      criadoEm: agora.toISOString(),

      criadoEmMs: agora.getTime(),
    });

    return true;
  } catch (erro) {
    console.error("Erro ao criar chamado:", erro);

    alert("Não foi possível enviar a solicitação.");

    return false;
  }
}
let chamadoAtendenteAutoEmAndamento = false;
async function chamarAtendenteAuto() {
  if (chamadoAtendenteAutoEmAndamento) return;
  chamadoAtendenteAutoEmAndamento = true;
  try {
    await confirmarChamadoAtendenteAutoUI();
  } finally {
    chamadoAtendenteAutoEmAndamento = false;
  }
}
async function confirmarChamadoAtendenteAutoUI() {
  const confirmar = await new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "ui-caixa auto-confirmar-chamado";
    dialog.innerHTML =
      '<span class="auto-confirmar-chamado-retrato" aria-hidden="true"><img class="auto-confirmar-chamado-mascote" src="images/personagens-pedrao/ui/mago-pensando.webp" alt="" width="174" height="264"></span><h3>Deseja chamar o atendente?</h3><div><button type="button" data-sim>Sim</button><button type="button" data-nao>Não</button></div>';
    dialog.querySelector("[data-sim]").onclick = () => dialog.close("sim");
    dialog.querySelector("[data-nao]").onclick = () => dialog.close("nao");
    dialog.addEventListener(
      "close",
      () => {
        const sim = dialog.returnValue === "sim";
        dialog.remove();
        resolve(sim);
      },
      { once: true },
    );
    document.body.append(dialog);
    dialog.showModal();
  });
  if (!confirmar) return;
  const enviado = await criarChamadoAutoatendimento("atendente");

  if (!enviado) {
    return;
  }

  document.querySelectorAll("[data-chamar-atendente]").forEach((b) => {
    b.classList.add("chamado-enviado");
    b.setAttribute("aria-label", "Atendente chamado");
  });
  if (sessaoAutoatendimentoAtual) {
    sessaoAutoatendimentoAtual.atendenteChamado = true;
    try {
      sessionStorage.setItem("pedrao-chamado-mesa:" + sessaoAutoatendimentoAtual.id, "1");
    } catch {}
  }
  mostrarAvisoUI("O atendente foi avisado.", "chamado");
}
async function pedirContaAuto() {
  const confirmar = await confirmarOperacao("Deseja solicitar a conta?");

  if (!confirmar) {
    return;
  }

  const enviado = await criarChamadoAutoatendimento("conta");

  if (!enviado) {
    return;
  }

  alert("💰 Conta solicitada! O atendente irá até sua mesa.");
}

function mostrarMesaBloqueadaAutoatendimento() {
  const area = document.getElementById("area-autoatendimento");

  if (!area) {
    return;
  }

  area.innerHTML = `

        <div
            style="
                max-width:420px;
                margin:40px auto;
                padding:20px;
                text-align:center;
            "
        >

            <h2>
                Mesa ${mesaAutoatendimentoAtual.numero}
            </h2>


            <p>
                Esta mesa já está
                em atendimento.
            </p>


            <p>
                Para entrar neste atendimento,
                chame um atendente.
            </p>


            <button
                type="button"
                onclick="
                    chamarAtendenteMesaBloqueada()
                "
            >
                🔔 Chamar atendente
            </button>

        </div>

    `;
}
function atualizarCarrinhoAuto() {
  const valor = document.getElementById("valor-carrinho-casinha-auto");
  if (valor) {
    const total = carrinhoAutoatendimento.reduce((s, item) => s + Number(item.subtotal || 0), 0);
    const botao = document.getElementById("btn-enviar-pedido-auto");
    botao.hidden = total <= 0 || document.getElementById("superficie-cardapio-auto").hidden;
    valor.textContent = `Total: ${moedaOperacao(total)}`;
    botao.setAttribute("aria-label", `Abrir carrinho. ${valor.textContent}`);
    return;
  }
  const contador = document.getElementById("contador-carrinho-auto");

  if (!contador) {
    return;
  }

  const quantidadeTotal = carrinhoAutoatendimento.reduce((total, item) => {
    return total + Number(item.quantidade || 0);
  }, 0);

  if (quantidadeTotal <= 0) {
    contador.style.display = "none";

    contador.textContent = "0";

    return;
  }

  contador.style.display = "inline-flex";

  contador.textContent = quantidadeTotal;
}

function obterJanelaChamadosAutoatendimento() {
  return obterJanelaDiaOperacional();
}

async function chamarAtendenteMesaBloqueada() {
  const enviado = await acompanharSolicitacaoMesaAutoUI(
    "atendente",
    enviarChamadoMesaBloqueadaAutoUI,
  );
  if (enviado) mostrarAvisoUI("Atendente chamado! Aguarde um momento.", "chamado");
}

async function enviarChamadoMesaBloqueadaAutoUI() {
  if (typeof mesaProtegidaUI !== "undefined" && (await mesaProtegidaUI.ativo()))
    return solicitarMesaProtegidaUI("atendente", true);
  try {
    // =========================
    // EVITAR CHAMADO DUPLICADO
    // =========================

    const snapAberto = await db
      .collection("chamadosMesa")
      .where("mesaId", "==", mesaAutoatendimentoId)
      .where("status", "==", "aberto")
      .get();

    const janela = obterJanelaChamadosAutoatendimento();

    let existeChamadoAtual = false;

    const chamadosAntigos = [];

    snapAberto.forEach((doc) => {
      const chamado = doc.data();

      const criadoEmMs = Number(chamado.criadoEmMs || 0);

      // =========================
      // CHAMADO DO DIA ATUAL
      // =========================

      if (criadoEmMs >= janela.inicioMs && criadoEmMs < janela.fimMs) {
        existeChamadoAtual = true;
      }

      // =========================
      // CHAMADO VELHO ABERTO
      // =========================
      else {
        chamadosAntigos.push(doc.ref);
      }
    });

    // =========================
    // LIMPAR CHAMADOS FANTASMAS
    // =========================

    for (const ref of chamadosAntigos) {
      await ref.update({
        status: "expirado",

        expiradoEm: new Date().toISOString(),

        expiradoEmMs: Date.now(),
      });
    }

    // =========================
    // JÁ EXISTE CHAMADO ATUAL
    // =========================

    if (existeChamadoAtual) {
      alert("O atendente já foi chamado. Aguarde um momento.", "pressa");

      return;
    }

    const agora = new Date();

    await db.collection("chamadosMesa").add({
      mesaId: mesaAutoatendimentoId,

      mesaNumero: Number(mesaAutoatendimentoAtual.numero),

      tipo: "atendente",

      origem: "autoatendimento",

      status: "aberto",

      criadoEm: agora.toISOString(),

      criadoEmMs: agora.getTime(),
    });

    return true;
  } catch (erro) {
    console.error("Erro ao chamar atendente:", erro);

    alert("Não foi possível chamar o atendente.");
  }
}
document.addEventListener("DOMContentLoaded", () => {
  iniciarAutoatendimento().catch(() => {
    document.getElementById("area-autoatendimento").innerHTML =
      '<section class="ambiente-local-ui"><h2>Não foi possível abrir sua mesa</h2><p>Confira sua conexão e tente novamente.</p><button onclick="location.reload()">Tentar novamente</button></section>';
  });
});
