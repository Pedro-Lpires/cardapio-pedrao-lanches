/**
 * Configuração de produtos e combos do atendente. Mantém a mesma personalização ao adicionar ou editar itens da comanda.
 *
 * Organização e caminhos: consulte GUIA-DO-CODIGO.md.
 */
/*

=====================================

PAINEL UNIVERSAL DO PRODUTO

Usado por:

- Cliente

- Atendente

- Edição da Comanda

- Combos

=====================================

*/
let configuracoesLanchesCombo = {};
let configuracaoTodosCombo = null;
let itemComandaEmEdicao = null;
let quantidadeLanchesComboAtual = 0;
let modoPersonalizacaoCombo = "";
let contextoPainelProduto = "comanda";
let produtoPainelAtual = null;
let adicionaisPainelCacheUI = null;
let adicionaisPainelBuscaUI = null;
let catalogoProdutosAtendenteUI = null;
let buscaProdutosAtendenteUI = null;
let ultimoCliqueAdicionarComandaUI = null;
const comandasGravandoItemUI = new Set();
function selecionarProdutoCatalogoAtendenteUI(evento, comandaId, produtoId) {
  const anterior = ultimoCliqueAdicionarComandaUI;
  if (
    evento.detail &&
    anterior?.comandaId === comandaId &&
    Date.now() - anterior.horario < 350 &&
    Math.hypot(evento.clientX - anterior.x, evento.clientY - anterior.y) <= 12
  )
    return;
  return abrirPainelProduto(comandaId, produtoId);
}
async function buscarCatalogoProdutosAtendenteUI() {
  if (catalogoProdutosAtendenteUI?.expira > Date.now()) return catalogoProdutosAtendenteUI.docs;
  if (!buscaProdutosAtendenteUI)
    buscaProdutosAtendenteUI = lerComPrazoUI(db.collection("produtos").get())
      .then((snap) => {
        const docs = new Map(snap.docs.map((doc) => [doc.id, doc]));
        catalogoProdutosAtendenteUI = { docs, expira: Date.now() + 30000 };
        return docs;
      })
      .finally(() => {
        buscaProdutosAtendenteUI = null;
      });
  return buscaProdutosAtendenteUI;
}
async function buscarAdicionaisPainelUI() {
  if (adicionaisPainelCacheUI && Date.now() - adicionaisPainelCacheUI.em < 30000)
    return adicionaisPainelCacheUI.snap;
  if (!adicionaisPainelBuscaUI)
    adicionaisPainelBuscaUI = lerComPrazoUI(db.collection("adicionais").get())
      .then((snap) => {
        adicionaisPainelCacheUI = { snap, em: Date.now() };
        return snap;
      })
      .finally(() => {
        adicionaisPainelBuscaUI = null;
      });
  return adicionaisPainelBuscaUI;
}

let cachePrecosAtendenteUI;
async function programacaoAtendenteUI() {
  if (typeof precosNoiteLojaUI !== "function") return {};
  if (!cachePrecosAtendenteUI || cachePrecosAtendenteUI.expira <= Date.now()) {
    const consulta = lerComPrazoUI(db.collection("config").doc("loja").get());
    cachePrecosAtendenteUI = { consulta, expira: Date.now() + 15000 };
    consulta.catch(() => {
      if (cachePrecosAtendenteUI?.consulta === consulta) cachePrecosAtendenteUI = null;
    });
  }
  const loja = (await cachePrecosAtendenteUI.consulta).data() || {};
  const agora = Date.now();
  return {
    precos: precosNoiteLojaUI(loja, agora).produtos,
    cardapio: cardapioNoiteLojaUI(loja, agora),
  };
}
async function produtoAtendenteComPrecoUI(doc, preservarItemDaComanda = false) {
  const { precos, cardapio } = await programacaoAtendenteUI();
  const produto = { ...doc.data(), id: doc.id };
  return produtoDaDataLojaUI(produto, preservarItemDaComanda ? null : cardapio, precos);
}
async function abrirPainelProduto(comandaId, produtoId) {
  const doc =
    (catalogoProdutosAtendenteUI?.expira > Date.now() &&
      catalogoProdutosAtendenteUI.docs.get(produtoId)) ||
    (await lerComPrazoUI(db.collection("produtos").doc(produtoId).get()));

  if (!doc.exists) return;

  const dados = doc.data();
  if (
    (dados.somenteAtendente ? !dados.disponivelAtendimento : dados.ativo === false) ||
    dados.esgotado
  ) {
    mostrarAvisoUI("Produto indisponível no momento.");
    return;
  }
  const editandoComanda =
    contextoPainelProduto === "comanda" && itemComandaEmEdicao?.comandaId === comandaId;
  const produto = await produtoAtendenteComPrecoUI(doc, editandoComanda);
  if (!produto) {
    mostrarAvisoUI("Este item está fora do cardápio desta noite.");
    return;
  }
  modoPersonalizacaoCombo = "";
  configuracoesLanchesCombo = {};
  configuracaoTodosCombo = null;

  if (produto.categoria === "combos") {
    configuracoesLanchesCombo = {};
    configuracaoTodosCombo = null;
    modoPersonalizacaoCombo = "";
  }

  let htmlAdicionais = "";

  if (produto.categoria === "combos") {
    htmlAdicionais = montarPersonalizacaoCombo(produto);
  } else {
    htmlAdicionais = await montarAdicionaisProduto(produto);
  }

  let painel = null;

  // =========================
  // ENTREGA
  // =========================

  if (contextoPainelProduto === "entrega") {
    painel = obterPainelProdutoPedidoUI();
  }

  // =========================
  // RETIRADA
  // =========================
  else if (contextoPainelProduto === "retirada") {
    painel = obterPainelProdutoPedidoUI();
  }

  // =========================
  // COMANDA
  // =========================
  else {
    painel = document.getElementById("area-comanda-atendente");

    const areaProdutos = document.getElementById("area-produtos-comanda");

    if (areaProdutos) {
      areaProdutos.style.display = "none";
    }
  }

  if (!painel) {
    return;
  }

  painel.style.display = "block";

  // =========================
  // OPÇÕES DE TIPO
  // =========================

  const tipos = tiposCarneProdutoOperacao(produto);
  const precoInicial = Number(tipos[0]?.preco ?? produto.preco ?? 0);
  produtoPainelAtual = produto;
  const htmlOpcoes =
    tipos.length > 1
      ? '<hr><h3>Escolha o tipo</h3><div class="tipos-carne-ui" data-quantidade="' +
        tipos.length +
        '">' +
        tipos
          .map(
            (tipo, index) =>
              `<label class="tipo-produto-opcao"><input type="radio" name="tipo-produto" value="${tipo.valor}" data-preco="${tipo.preco}" ${index === 0 ? "checked" : ""} onchange="${produto.categoria === "combos" ? "atualizarPrecoComboPersonalizado" : "atualizarPrecoProduto"}()"><span>${tipo.nome}</span><small>${moedaOperacao(tipo.preco)}</small></label>`,
          )
          .join("") +
        "</div><hr>"
      : "";

  // =========================
  // HTML DO PRODUTO
  // =========================

  painel.innerHTML = `

 <button
    type="button"
    onclick="
        ${
          contextoPainelProduto === "entrega"
            ? `abrirProdutosPedidoEntrega()`
            : contextoPainelProduto === "retirada"
              ? `abrirProdutosPedidoRetirada()`
              : itemComandaEmEdicao
                ? `cancelarEdicaoItemComanda('${comandaId}')`
                : `abrirBuscaProdutos('${comandaId}')`
        }
    "
>
    ${
      contextoPainelProduto === "entrega"
        ? "⬅ Voltar aos Produtos"
        : contextoPainelProduto === "retirada"
          ? "⬅ Voltar aos Produtos"
          : itemComandaEmEdicao
            ? "⬅ Voltar para Comanda"
            : "⬅ Voltar aos Produtos"
    }
</button>


        <h2 class="produto-nome-painel-ui">
            ${produto.nome}
            ${produto.imagem || produto.img ? `<button type="button" class="foto-produto-atalho-ui" data-imagem="${escaparOperacao(resolverImagemProduto(produto.imagem || produto.img))}" data-nome="${escaparOperacao(produto.nome)}" onclick="abrirFotoProdutoUI(this)">Ver foto</button>` : ""}
        </h2>

        ${produto.categoria === "lanches" ? `<p id="descricao-produto-config">${escaparOperacao(descricaoProdutoComCarneOperacao(produto))}</p>` : ""}

        <h3
    id="preco-produto-config"
    data-preco-base="${precoInicial}"
>
            R$ ${precoInicial.toFixed(2)}
        </h3>


        ${htmlOpcoes}


        ${htmlAdicionais}
        <hr>

<h3>
    Observação
</h3>

<textarea
    id="observacao-produto-config"
    placeholder="${/batata/i.test(produto.categoria || "") ? "Ex.: caprichada, embalar separada..." : /bebida/i.test(produto.categoria || "") ? "Ex.: mandar canudo, copo..." : "Ex.: sem tomate, sem cebola..."}"
    rows="3"
    style="
        width:100%;
        max-width:400px;
        box-sizing:border-box;
    "
></textarea>

<hr>
        <h3>
            Quantidade
        </h3>

        <button
            onclick="
                alterarQuantidadeProduto(-1)
            "
        >
            −
        </button>

        <strong
            id="quantidade-produto-config"
            style="
                margin-left:15px;
                margin-right:15px;
            "
        >
            1
        </strong>

        <button
            onclick="
                alterarQuantidadeProduto(1)
            "
        >
            +
        </button>


        <br><br>


 <button
    type="button"
    onclick="
        ${
          contextoPainelProduto === "entrega"
            ? `adicionarProdutoConfiguradoPedido('${produtoId}', 'entrega', this)`
            : contextoPainelProduto === "retirada"
              ? `adicionarProdutoConfiguradoPedido('${produtoId}', 'retirada', this)`
              : `adicionarProdutoConfiguradoComanda(
                        '${comandaId}',
                        '${produtoId}',
                        this,
                        event
                    )`
        }
    "
>
    ${
      contextoPainelProduto === "entrega"
        ? "➕ Adicionar ao Pedido"
        : contextoPainelProduto === "retirada"
          ? "➕ Adicionar ao Pedido"
          : itemComandaEmEdicao
            ? "💾 Salvar Alterações"
            : "➕ Adicionar"
    }
</button>
    ${contextoPainelProduto === "comanda" ? '<p data-status-gravar-item role="status" hidden></p>' : ""}

    `;
}

function atualizarPrecoProduto() {
  // =========================
  // PREÇO BASE
  // =========================

  const opcaoTipo = document.querySelector('input[name="tipo-produto"]:checked');

  const precoTela = document.getElementById("preco-produto-config");

  if (!precoTela) {
    return;
  }
  const descricao = document.getElementById("descricao-produto-config");
  if (descricao && produtoPainelAtual)
    descricao.textContent = descricaoProdutoComCarneOperacao(produtoPainelAtual, opcaoTipo?.value);

  let precoBase = 0;

  if (opcaoTipo) {
    precoBase = Number(opcaoTipo.dataset.preco || 0);
  } else {
    precoBase = Number(precoTela.dataset.precoBase || 0);
  }

  // =========================
  // ADICIONAIS
  // =========================

  let totalAdicionais = 0;

  document.querySelectorAll(".adicional-produto-config").forEach((adicional) => {
    const preco = Number(adicional.dataset.preco || 0);

    const id = adicional.dataset.id;

    const elementoQuantidade = document.getElementById(`qtd-adicional-${id}`);

    const quantidade = Number(elementoQuantidade?.textContent || 0);

    let multiplicadorCombo = 1;

    const campoQtdCombo = document.getElementById("qtd-lanches-acrescimos-combo");

    if (campoQtdCombo) {
      multiplicadorCombo = Number(campoQtdCombo.value || 1);
    }

    totalAdicionais += preco * quantidade * multiplicadorCombo;
  });

  // =========================
  // PREÇO UNITÁRIO CONFIGURADO
  // =========================

  const precoFinal = precoBase + totalAdicionais;

  precoTela.textContent = `R$ ${precoFinal.toFixed(2)}`;
  if (typeof atualizarResumoAdicionaisProdutoUI === "function")
    atualizarResumoAdicionaisProdutoUI("area-acrescimos-produto");
}

async function buscarProdutosVisiveisAtendenteUI() {
  const [catalogo, { cardapio, precos }] = await Promise.all([
    buscarCatalogoProdutosAtendenteUI(),
    programacaoAtendenteUI(),
  ]);
  return [...catalogo.values()]
    .map((doc) => produtoDaDataLojaUI({ ...doc.data(), id: doc.id }, cardapio, precos))
    .filter(
      (p) => p && (p.somenteAtendente ? p.disponivelAtendimento : p.ativo !== false) && !p.esgotado,
    )
    .sort(
      (a, b) =>
        Number(a.ordem ?? 999) - Number(b.ordem ?? 999) ||
        String(a.nome).localeCompare(String(b.nome), "pt-BR"),
    );
}
function produtoCorrespondeBuscaAtendenteUI(produto, categoria, busca) {
  if (categoria && produto.categoria !== categoria) return false;
  const palavras = String(busca).trim().split(/\s+/).map(normalizarBuscaUI).filter(Boolean);
  const nomes = [produto.nome];
  if (produto.categoria === "combos")
    nomes.push(
      produto.descricao || produto.desc,
      ...(produto.comboComponentes || []).map((item) => item.nome),
    );
  const texto = normalizarBuscaUI(nomes.join(" "));
  return palavras.every((palavra) => texto.includes(palavra));
}
function htmlCatalogoAtendenteUI(idBusca) {
  return `<label class="pedido-busca-ui">Buscar item<input type="search" id="${idBusca}" placeholder="Nome do lanche, combo, bebida…" autocomplete="off"></label>
    <div class="pedido-categorias-ui" aria-label="Categorias"></div>
    <div class="pedido-catalogo-lista-ui" aria-live="polite">${htmlCarregandoUI("Carregando cardápio…")}</div>`;
}
async function montarFiltroCatalogoAtendenteUI(area, abrirProduto, estado = {}) {
  const busca = area.querySelector("input[type=search]");
  const categorias = area.querySelector(".pedido-categorias-ui");
  const lista = area.querySelector(".pedido-catalogo-lista-ui");
  busca.value = estado.buscaAtivaUi || "";
  let produtos;
  const renderizar = () => {
    estado.buscaAtivaUi = busca.value;
    const categoria = estado.categoriaAtivaUi || "";
    categorias.querySelectorAll("button").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.categoria === categoria));
    });
    if (!produtos) return;
    const encontrados = produtos.filter((p) =>
      produtoCorrespondeBuscaAtendenteUI(p, categoria, busca.value),
    );
    lista.innerHTML =
      encontrados
        .map(
          (p) =>
            `<article class="pedido-catalogo-card-ui"><div><strong>${escaparOperacao(p.nome)}</strong><small>${moedaOperacao(tiposCarneProdutoOperacao(p)[0]?.preco ?? p.preco)}</small></div><button type="button" data-produto="${escaparOperacao(p.id)}" aria-label="Adicionar ${escaparOperacao(p.nome)}">Adicionar</button></article>`,
        )
        .join("") || "<p>Nenhum item encontrado.</p>";
  };
  for (const [id, titulo] of [
    ["lanches", "Lanches"],
    ["combos", "Combos"],
    ["batatas", "Batatas"],
    ["bebidas", "Bebidas"],
  ]) {
    const botao = document.createElement("button");
    botao.type = "button";
    botao.dataset.categoria = id;
    botao.textContent = titulo;
    botao.onclick = () => {
      estado.categoriaAtivaUi = estado.categoriaAtivaUi === id ? "" : id;
      renderizar();
    };
    categorias.append(botao);
  }
  busca.oninput = renderizar;
  lista.onclick = async (evento) => {
    const botao = evento.target.closest("button[data-produto]");
    if (!botao || botao.disabled) return;
    botao.disabled = true;
    try {
      await abrirProduto(evento, botao.dataset.produto);
    } catch {
      mostrarAvisoUI("Não foi possível abrir o item. Tente novamente.");
    } finally {
      botao.disabled = false;
    }
  };
  renderizar();
  try {
    produtos = await buscarProdutosVisiveisAtendenteUI();
    if (lista.isConnected) renderizar();
  } catch {
    if (lista.isConnected)
      lista.textContent = "Não foi possível carregar. Feche e tente novamente.";
  }
}
async function montarAdicionaisProduto(produto) {
  if (String(produto.categoria).toLowerCase() === "bebidas" || !produto.permiteAdicionais) {
    return "";
  }

  const snap = await buscarAdicionaisPainelUI();

  let adicionais = [];

  snap.forEach((doc) => {
    const adicional = {
      id: doc.id,
      ...doc.data(),
    };

    if (!adicional.ativo) return;

    if (adicional.esgotado) return;

    if (
      produto.modoAdicional === "selecionar" &&
      !(produto.adicionaisPermitidos || []).includes(doc.id)
    ) {
      return;
    }

    adicionais.push(adicional);
  });

  adicionais.sort((a, b) => Number(a.ordem || 999) - Number(b.ordem || 999));

  if (adicionais.length === 0) {
    return "";
  }

  const qtdLanchesCombo = Number(produto.comboQtdLanches || 1);

  const ehCombo = produto.categoria === "combos" && qtdLanchesCombo > 1;

  let htmlQuantidadeCombo = "";

  if (ehCombo) {
    htmlQuantidadeCombo = `

            <div
                id="area-aplicar-acrescimos-combo"
                style="margin-bottom:15px;"
            >

                <h4>
                    Aplicar os acréscimos em:
                </h4>

                <select
                    id="qtd-lanches-acrescimos-combo"
                    onchange="
                        atualizarPrecoProduto()
                    "
                >

                    <option
                        value="${qtdLanchesCombo}"
                    >
                        Todos os ${qtdLanchesCombo} lanches
                    </option>

        `;

    for (let i = 1; i < qtdLanchesCombo; i++) {
      htmlQuantidadeCombo += `

                <option value="${i}">
                    ${i} ${i === 1 ? "lanche" : "lanches"}
                </option>

            `;
    }

    htmlQuantidadeCombo += `

                </select>

            </div>

        `;
  }

  let htmlLista = "";

  adicionais.forEach((adicional) => {
    const preco = Number(precoAdicionalProdutoLojaUI(produto, adicional)) || 0;
    htmlLista += `

            <div
                class="adicional-produto-config adicional-combo-auto"
                data-id="${adicional.id}"
                data-nome="${adicional.nome}"
                data-preco="${preco}"
                style="
                    margin-bottom:15px;
                "
            >
<div class="info-adicional-combo-auto">

                    <strong>
                        ${adicional.nome}
                    </strong>

                    <span>${moedaOperacao(preco)}</span>

                </div>


                <div class="controle-adicional-combo-auto">

                    <button
                        type="button"
                        onclick="
                            alterarQuantidadeAdicional(
                                '${adicional.id}',
                                -1
                            )
                        "
                    >
                        −
                    </button>


                    <strong
                        id="qtd-adicional-${adicional.id}"
                        class="qtd-adicional-produto"
                        data-adicional-id="${adicional.id}"
                        style="
                            margin-left:12px;
                            margin-right:12px;
                        "
                    >
                        0
                    </strong>


                    <button
                        type="button"
                        onclick="
                            alterarQuantidadeAdicional(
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
  });

  return `

        <hr>

        <div class="acrescimos-opcoes-atendente"><button type="button" onclick="mostrarAcrescimosProduto(true)">Acréscimos</button></div>


        <div
            id="area-acrescimos-produto"
            style="
                display:none;
                margin-top:15px;
            "
        >

            ${htmlQuantidadeCombo}

            <h3>
                Adicionais
            </h3>

            <div class="adicionais-grade-atendente">${htmlLista}</div>

        </div>

    `;
}
function configuracaoComboTemAlteracoes(configuracao) {
  return (
    !!configuracao &&
    ((configuracao.adicionais || []).some((a) => Number(a.qtd ?? a.quantidade ?? 0) > 0) ||
      !!(configuracao.observacao || "").trim())
  );
}
function configuracoesAtivasCombo() {
  return modoPersonalizacaoCombo === "todos"
    ? [configuracaoTodosCombo]
    : modoPersonalizacaoCombo === "individual"
      ? Object.values(configuracoesLanchesCombo)
      : [];
}
function alterarQuantidadeProduto(valor) {
  const elemento = document.getElementById("quantidade-produto-config");

  if (!elemento) return;

  const configuracoes = configuracoesAtivasCombo();
  const temAcrescimos =
    produtoTemAcrescimos() ||
    configuracoes.some((c) =>
      (c?.adicionais || []).some((a) => Number(a.qtd ?? a.quantidade ?? 0) > 0),
    );
  if (valor > 0 && (temAcrescimos || configuracoes.some(configuracaoComboTemAlteracoes))) {
    elemento.textContent = "1";
    alert(
      temAcrescimos
        ? "Retire os acréscimos para aumentar a quantidade."
        : "Remova as observações dos lanches para aumentar a quantidade.",
    );
    return;
  }

  let quantidade = Number(elemento.textContent) || 1;

  quantidade += valor;

  if (quantidade < 1) {
    quantidade = 1;
  }

  elemento.textContent = quantidade;
}
function alterarQuantidadeAdicional(adicionalId, valor) {
  const elemento = document.getElementById(`qtd-adicional-${adicionalId}`);

  if (!elemento) {
    return;
  }

  let quantidade = Number(elemento.textContent) || 0;

  quantidade += valor;

  if (quantidade < 0) {
    quantidade = 0;
  }

  elemento.textContent = quantidade;

  atualizarPrecoProduto();
  ajustarQuantidadePorAcrescimos();
}

function produtoTemAcrescimos() {
  let temAcrescimo = false;

  document.querySelectorAll(".adicional-produto-config").forEach((adicional) => {
    const id = adicional.dataset.id;

    const elementoQuantidade = document.getElementById(`qtd-adicional-${id}`);

    const quantidade = Number(elementoQuantidade?.textContent || 0);

    if (quantidade > 0) {
      temAcrescimo = true;
    }
  });

  return temAcrescimo;
}
function ajustarQuantidadePorAcrescimos() {
  const quantidadePrincipal = document.getElementById("quantidade-produto-config");

  if (!quantidadePrincipal) return;

  if (produtoTemAcrescimos()) {
    quantidadePrincipal.textContent = "1";
  }
}
function obterAcrescimosSelecionados() {
  const adicionais = [];
  let qtdLanchesAplicados = 1;

  const campoQtdCombo = document.getElementById("qtd-lanches-acrescimos-combo");

  if (campoQtdCombo) {
    qtdLanchesAplicados = Number(campoQtdCombo.value || 1);
  }
  document.querySelectorAll(".adicional-produto-config").forEach((adicional) => {
    const id = adicional.dataset.id;

    const quantidade = Number(document.getElementById(`qtd-adicional-${id}`)?.textContent || 0);

    if (quantidade <= 0) return;

    adicionais.push({
      id,

      nome: adicional.dataset.nome,

      preco: Number(adicional.dataset.preco || 0),

      qtd: quantidade,

      qtdLanchesAplicados,
    });
  });

  return adicionais;
}
async function adicionarProdutoConfiguradoComanda(comandaId, produtoId, botao, evento) {
  if (comandasGravandoItemUI.has(comandaId) || botao?.disabled) return;
  comandasGravandoItemUI.add(comandaId);
  if (evento?.detail)
    ultimoCliqueAdicionarComandaUI = {
      comandaId,
      horario: Date.now(),
      x: evento.clientX,
      y: evento.clientY,
    };
  const painel = botao?.closest("#area-comanda-atendente");
  const status = painel?.querySelector("[data-status-gravar-item]");
  const rotulo = botao?.textContent;
  const edicao = itemComandaEmEdicao?.comandaId === comandaId ? itemComandaEmEdicao : null;
  const navegacao = typeof navegacaoAtendenteUI === "number" ? navegacaoAtendenteUI : null;
  const telaAtual = () =>
    !botao ||
    (botao.isConnected &&
      !painel?.hidden &&
      painel?.style.display !== "none" &&
      (navegacao === null || navegacao === navegacaoAtendenteUI));
  if (botao) {
    botao.disabled = true;
    botao.textContent = edicao ? "Salvando…" : "Adicionando…";
    botao.setAttribute("aria-busy", "true");
  }
  if (status) {
    status.hidden = false;
    status.textContent = "Aguardando a confirmação da comanda.";
  }
  const avisoDemora = status
    ? setTimeout(() => {
        status.textContent =
          "Está demorando para confirmar. Aguarde ou confira a comanda antes de adicionar novamente.";
      }, 5000)
    : null;
  try {
    const produto =
      botao && produtoPainelAtual?.id === produtoId
        ? produtoPainelAtual
        : await buscarProdutoParaComandaUI(produtoId);
    if (
      !produto ||
      (produto.somenteAtendente ? !produto.disponivelAtendimento : produto.ativo === false) ||
      produto.esgotado
    ) {
      mostrarAvisoUI("Produto indisponível no momento.");
      return;
    }
    const opcaoTipo = document.querySelector('input[name="tipo-produto"]:checked');
    const padrao = tiposCarneProdutoOperacao(produto)[0];
    const tipo = opcaoTipo?.value || padrao?.valor || "";
    if (!edicao && !(await conferirItemProgramadoAtendenteUI(produto, tipo))) return;
    if (!telaAtual()) return;
    const quantidade = Number(
      document.getElementById("quantidade-produto-config")?.textContent || 1,
    );
    const observacao = document.getElementById("observacao-produto-config")?.value.trim() || "";
    if (produto.categoria === "combos") {
      await adicionarComboConfiguradoComanda(
        comandaId,
        produtoId,
        produto,
        quantidade,
        observacao,
        edicao,
        telaAtual,
      );
      return;
    }
    const precoBase = Number(opcaoTipo?.dataset.preco ?? padrao?.preco ?? produto.preco) || 0;
    const adicionais = obterAcrescimosSelecionados();
    const precoUnitario =
      precoBase +
      adicionais.reduce(
        (total, adicional) => total + Number(adicional.preco || 0) * Number(adicional.qtd || 0),
        0,
      );
    await salvarItemConfiguradoComandaUI(
      comandaId,
      {
        produtoId,
        nome: produto.nome,
        categoria: produto.categoria || "",
        tipo,
        quantidade,
        precoBase,
        precoUnitario,
        adicionais,
        observacao,
        subtotal: precoUnitario * quantidade,
      },
      edicao,
      telaAtual,
    );
  } catch (erro) {
    mostrarAvisoUI(
      erro?.message === "A comanda não está aberta." ||
        erro?.message === "O item mudou. Reabra a comanda para editar."
        ? erro.message
        : "Não foi possível confirmar a alteração. Confira a comanda e a conexão antes de tentar novamente.",
    );
  } finally {
    if (avisoDemora !== null) clearTimeout(avisoDemora);
    comandasGravandoItemUI.delete(comandaId);
    if (botao?.isConnected) {
      botao.disabled = false;
      botao.textContent = rotulo;
      botao.removeAttribute("aria-busy");
    }
    if (status) status.hidden = true;
  }
}
async function conferirItemProgramadoAtendenteUI(produto, tipo) {
  const { cardapio } = await programacaoAtendenteUI();
  if (varianteNoCardapioLojaUI(produto, cardapio, tipo)) return true;
  mostrarAvisoUI("O cardápio desta noite mudou. Reabra o item.");
  return false;
}

async function buscarProdutoParaComandaUI(produtoId) {
  const doc = await db.collection("produtos").doc(produtoId).get();
  return doc.exists ? produtoAtendenteComPrecoUI(doc) : null;
}

const precoPaoLanchePersonalizadoUI = 2;
function adicionalLanchePersonalizadoUI(doc) {
  const dados = doc.data() || {};
  const preco = Number(dados.preco);
  if (
    !dados.ativo ||
    dados.esgotado ||
    typeof dados.nome !== "string" ||
    !dados.nome.trim() ||
    normalizarBuscaUI(dados.nome) === "pao" ||
    dados.preco == null ||
    !Number.isFinite(preco) ||
    preco < 0
  )
    return null;
  return {
    id: doc.id,
    nome: dados.nome,
    preco: centavosOperacao(preco) / 100,
    ordem: Number(dados.ordem || 999),
  };
}
function podeEditarLanchePersonalizadoUI(comanda, index) {
  return !(comanda.pagamentos || []).some((pagamento) => {
    const itens = pagamento.itens || [];
    return (
      itens.some((item) => Number(item.itemIndex) === index && Number(item.quantidade) > 0) ||
      (!itens.length && Number(pagamento.valorQuitado ?? pagamento.valor ?? 0) > 0)
    );
  });
}
async function prepararLanchePersonalizadoComandaUI(t, rascunho, comanda, edicao) {
  if (edicao && !podeEditarLanchePersonalizadoUI(comanda, edicao.index))
    throw Error("O lanche já tem pagamento associado e não pode ser alterado.");
  const ingredientes = rascunho.adicionais;
  if (
    !ingredientes?.length ||
    new Set(ingredientes.map((a) => a.id)).size !== ingredientes.length ||
    ingredientes.some(
      (a) =>
        typeof a.id !== "string" ||
        !a.id ||
        a.id.includes("/") ||
        !Number.isSafeInteger(a.qtd) ||
        a.qtd < 1 ||
        a.qtd > 99,
    )
  )
    throw Error("Selecione quantidades válidas para os ingredientes.");
  const docs = await Promise.all(
    ingredientes.map((a) => t.get(db.collection("adicionais").doc(a.id))),
  );
  const adicionais = docs.map((doc, index) => {
    const atual = adicionalLanchePersonalizadoUI(doc);
    if (!atual) throw Error("Um ingrediente ficou indisponível. Reabra a montagem.");
    if (centavosOperacao(atual.preco) !== centavosOperacao(ingredientes[index].preco))
      throw Error("O preço de um ingrediente mudou. Reabra a montagem.");
    return { id: atual.id, nome: atual.nome, preco: atual.preco, qtd: ingredientes[index].qtd };
  });
  const comPao = rascunho.comPao === true;
  const precoBase = comPao ? precoPaoLanchePersonalizadoUI : 0;
  const precoUnitario =
    (centavosOperacao(precoBase) +
      adicionais.reduce((n, a) => n + centavosOperacao(a.preco) * a.qtd, 0)) /
    100;
  return {
    lanchePersonalizado: true,
    adicaoId: rascunho.adicaoId,
    nome: comPao ? "Lanche personalizado" : "Lanche personalizado (sem pão)",
    comPao,
    categoria: "lanches",
    tipo: "",
    quantidade: 1,
    precoBase,
    precoUnitario,
    subtotal: precoUnitario,
    adicionais,
    observacao: String(rascunho.observacao || "")
      .trim()
      .slice(0, 500),
  };
}
async function salvarItemConfiguradoComandaUI(comandaId, rascunho, edicao, telaAtual) {
  const ref = db.collection("comandas").doc(comandaId);
  await db.runTransaction(async (t) => {
    const doc = await t.get(ref);
    const comanda = doc.data();
    if (!doc.exists || comanda.status !== "Aberta" || comanda.pagamentoAntecipado)
      throw Error("A comanda não está aberta.");

    const itens = [...(comanda.itens || [])];
    if (
      rascunho.lanchePersonalizado &&
      !edicao &&
      itens.some((item) => item.adicaoId === rascunho.adicaoId)
    )
      return;
    const novoItem = rascunho.lanchePersonalizado
      ? await prepararLanchePersonalizadoComandaUI(t, rascunho, comanda, edicao)
      : rascunho;
    const patch = { itens };
    if (edicao) {
      const antigo = itens[edicao.index];
      if (!antigo || (edicao.assinatura && edicao.assinatura !== serializarOperacao(antigo)))
        throw Error("O item mudou. Reabra a comanda para editar.");
      patch.edicoesPendentesCozinha = registrarEdicaoPreparoComandaOperacao(
        comanda,
        edicao.index,
        novoItem,
      );
      if (antigo.pedidoOrigemId) {
        const origem = db.collection("pedidos").doc(antigo.pedidoOrigemId);
        const pedido = await t.get(origem);
        itens[edicao.index] = {
          ...novoItem,
          pedidoOrigemId: antigo.pedidoOrigemId,
          pedidoOrigemNumero: antigo.pedidoOrigemNumero || null,
          origemPedidoExistente: true,
        };
        if (pedido.exists)
          t.update(origem, dadosPedidoOrigemDaComandaUI(itens, antigo.pedidoOrigemId));
      } else {
        itens[edicao.index] = novoItem;
      }
    } else {
      const indice =
        !novoItem.comboPersonalizado && !novoItem.adicionais?.length
          ? itens.findIndex(
              (item) =>
                item.produtoId === novoItem.produtoId &&
                (item.tipo || "") === novoItem.tipo &&
                !item.pedidoOrigemId &&
                !item.comboPersonalizado &&
                !item.adicionais?.length &&
                (item.observacao || "") === novoItem.observacao &&
                Number(item.precoUnitario) === novoItem.precoUnitario,
            )
          : -1;
      if (indice < 0) itens.push(novoItem);
      else {
        const quantidade = Number(itens[indice].quantidade || 0) + novoItem.quantidade;
        itens[indice] = {
          ...itens[indice],
          quantidade,
          subtotal: novoItem.precoUnitario * quantidade,
        };
      }
    }
    patch.valorTotal = itens.reduce((total, item) => total + Number(item.subtotal || 0), 0);
    t.update(ref, patch);
  });

  if (edicao && itemComandaEmEdicao === edicao) {
    itemComandaEmEdicao = null;
    modoEditarItem = false;
  }
  if (telaAtual()) {
    if (edicao) abrirComandaVisual(comandaId);
    else abrirBuscaProdutos(comandaId);
  }
}
function mostrarAcrescimosProduto(mostrar) {
  const area = document.getElementById("area-acrescimos-produto");

  if (!area) return;

  area.style.display = mostrar ? "block" : "none";

  if (!mostrar) {
    document.querySelectorAll(".qtd-adicional-produto").forEach((elemento) => {
      elemento.textContent = "0";
    });

    atualizarPrecoProduto();

    ajustarQuantidadePorAcrescimos();
  }
}
function montarPersonalizacaoCombo(produto) {
  const qtdLanches = Number(produto.comboQtdLanches || 0);
  quantidadeLanchesComboAtual = qtdLanches;

  if (qtdLanches <= 0) {
    return `
            <p>
                Este combo não possui
                lanches configuráveis.
            </p>
        `;
  }

  let htmlLanches = "";

  for (let i = 1; i <= qtdLanches; i++) {
    htmlLanches += `

    <div
        class="lanche-combo-config"
        id="lanche-combo-${i}"
        style="
            border:1px solid #ccc;
            padding:10px;
            margin-bottom:10px;
            border-radius:8px;
        "
    >

        <strong>
            Lanche ${i}
        </strong>

        <span
            id="status-lanche-combo-${i}"
        >
            — Padrão
        </span>

        <br><br>

        <button
            type="button"
            onclick="
                abrirConfiguracaoLancheCombo(
                    ${i}
                )
            "
        >
            Escolher
        </button>

        <button
            type="button"
            onclick="
                limparConfiguracaoLancheCombo(
                    ${i}
                )
            "
        >
            Limpar
        </button>

        <div
            id="modal-config-lanche-combo-${i}"
            style="
                display:none;
                position:relative;
                margin-top:15px;
                border:2px solid #444;
                padding:15px;
                border-radius:10px;
            "
        ></div>

    </div>

`;
  }

  return `

        <hr>

        <h3>
            Acréscimos
        </h3>

        <p>
            Como deseja configurar
            os lanches?
        </p>


        <button
            type="button"
            onclick="
                selecionarModoCombo(
                    'todos'
                )
            "
        >
            Todos
        </button>


        <button
            type="button"
            onclick="
                selecionarModoCombo(
                    'individual'
                )
            "
        >
            Individual
        </button>


        <div
            id="config-todos-combo"
            style="
                display:none;
                margin-top:15px;
            "
        >

            <h4>
    Todos os ${qtdLanches} lanches
</h4>

<p>
    A mesma configuração será
    aplicada em todos.
</p>

<div
    id="resumo-todos-combo"
    style="
        margin-bottom:15px;
    "
>
    Padrão
</div>

<button
    type="button"
    onclick="
        abrirConfiguracaoTodosCombo()
    "
>
    Escolher
</button>

<button
    type="button"
    onclick="
        limparConfiguracaoTodosCombo()
    "
>
    Limpar
</button>

<div
    id="modal-config-todos-combo"
    style="
        display:none;
        position:relative;
        margin-top:15px;
        border:2px solid #444;
        padding:15px;
        border-radius:10px;
    "
></div>

        </div>


        <div
            id="config-individual-combo"
            style="
                display:none;
                margin-top:15px;
            "
        >

            ${htmlLanches}

        </div>

        <div
    id="modal-config-lanche-combo"
    style="
        display:none;
        border:2px solid #444;
        padding:15px;
        margin-top:15px;
        border-radius:10px;
    "
></div>

    `;
}
async function selecionarModoCombo(modo) {
  const areaTodos = document.getElementById("config-todos-combo");

  const areaIndividual = document.getElementById("config-individual-combo");

  if (!areaTodos || !areaIndividual) {
    return;
  }

  // =========================
  // SE JÁ ESTÁ NO MESMO MODO
  // =========================

  if (modoPersonalizacaoCombo === modo) {
    return;
  }

  // =========================
  // TROCAR DE TODOS
  // PARA INDIVIDUAL
  // =========================

  if (
    modo === "individual" &&
    configuracaoTodosCombo &&
    ((configuracaoTodosCombo.adicionais || []).length > 0 ||
      (configuracaoTodosCombo.observacao || "").trim() !== "")
  ) {
    const confirmar = await confirmarOperacao(
      "Ao mudar para Individual, a configuração aplicada a todos será apagada. Continuar?",
    );

    if (!confirmar) {
      return;
    }

    configuracaoTodosCombo = null;
    atualizarResumoTodosCombo();
  }

  // =========================
  // TROCAR DE INDIVIDUAL
  // PARA TODOS
  // =========================

  if (modo === "todos" && Object.keys(configuracoesLanchesCombo).length > 0) {
    const confirmar = await confirmarOperacao(
      "Ao mudar para Aplicar para todos, as personalizações individuais serão apagadas. Continuar?",
    );

    if (!confirmar) {
      return;
    }

    configuracoesLanchesCombo = {};
    atualizarTodosStatusLanchesCombo();
    atualizarResumoTodosCombo();
  }

  // =========================
  // SALVAR MODO ATUAL
  // =========================

  modoPersonalizacaoCombo = modo;

  // =========================
  // MOSTRAR ÁREA
  // =========================

  if (modo === "todos") {
    areaTodos.style.display = "block";

    areaIndividual.style.display = "none";
  }

  if (modo === "individual") {
    areaTodos.style.display = "none";

    areaIndividual.style.display = "block";
  }

  // =========================
  // ATUALIZAR PREÇO
  // =========================

  atualizarPrecoComboPersonalizado();
}
async function abrirConfiguracaoLancheCombo(numeroLanche) {
  document.querySelectorAll('[id^="modal-config-lanche-combo-"]').forEach((area) => {
    area.style.display = "none";
  });

  const modal = document.getElementById(`modal-config-lanche-combo-${numeroLanche}`);

  if (!modal) return;

  modal.style.display = "block";

  modal.innerHTML = htmlCarregandoUI("Carregando…");

  const snap = await buscarAdicionaisPainelUI();

  let adicionais = [];

  snap.forEach((doc) => {
    const adicional = {
      id: doc.id,
      ...doc.data(),
    };

    if (!adicional.ativo) return;

    if (adicional.esgotado) return;

    if (!adicionalPermitidoProdutoLojaUI(produtoPainelAtual, adicional)) return;
    adicionais.push(adicional);
  });

  adicionais.sort((a, b) => Number(a.ordem || 999) - Number(b.ordem || 999));

  const configuracaoAtual = configuracoesLanchesCombo[numeroLanche] || {
    adicionais: [],
    observacao: "",
  };

  let htmlAdicionais = "";

  adicionais.forEach((adicional) => {
    const preco = Number(precoAdicionalProdutoLojaUI(produtoPainelAtual, adicional)) || 0;
    const salvo = configuracaoAtual.adicionais.find((item) => item.id === adicional.id);

    const quantidade = salvo ? Number(salvo.qtd || 0) : 0;

    htmlAdicionais += `

            <div class="adicional-lanche-combo adicional-combo-auto" data-id="${adicional.id}" data-nome="${adicional.nome}" data-preco="${preco}">
<div class="info-adicional-combo-auto"><strong>${adicional.nome}</strong><span>${moedaOperacao(preco)}</span></div>
<div class="controle-adicional-combo-auto"><button type="button" onclick="alterarAdicionalLancheCombo('${adicional.id}', -1)">−</button><span id="qtd-combo-adicional-${adicional.id}">${quantidade}</span><button type="button" onclick="alterarAdicionalLancheCombo('${adicional.id}', 1)">+</button></div>
</div>

        `;
  });

  modal.innerHTML = `

    <button
        type="button"
        onclick="
            fecharConfiguracaoLancheCombo(
                ${numeroLanche}
            )
        "
        style="
            position:absolute;
            top:8px;
            right:8px;
        "
    >
        ✕
    </button>

    <label class="combo-observacao-ui">Obs. deste lanche<textarea id="observacao-lanche-combo-${numeroLanche}" placeholder="Ex.: sem tomate">${escaparOperacao(configuracaoAtual.observacao || "")}</textarea></label>
    <h4 class="combo-acrescimos-titulo-ui">Acréscimos deste lanche</h4>
    ${htmlAdicionais}

    <br>
    <hr>


    

    <button
        type="button"
        onclick="
            salvarConfiguracaoLancheCombo(
                ${numeroLanche}
            )
        "
    >
        OK
    </button>

`;
}
async function abrirConfiguracaoTodosCombo() {
  const modal = document.getElementById("modal-config-todos-combo");

  if (!modal) return;

  modal.style.display = "block";

  modal.innerHTML = htmlCarregandoUI("Carregando…");

  const snap = await buscarAdicionaisPainelUI();

  let adicionais = [];

  snap.forEach((doc) => {
    const adicional = {
      id: doc.id,
      ...doc.data(),
    };

    if (!adicional.ativo) return;

    if (adicional.esgotado) return;

    if (!adicionalPermitidoProdutoLojaUI(produtoPainelAtual, adicional)) return;
    adicionais.push(adicional);
  });

  adicionais.sort((a, b) => Number(a.ordem || 999) - Number(b.ordem || 999));

  let htmlAdicionais = "";

  adicionais.forEach((adicional) => {
    const preco = Number(precoAdicionalProdutoLojaUI(produtoPainelAtual, adicional)) || 0;
    const salvo = configuracaoTodosCombo?.adicionais?.find((item) => item.id === adicional.id);

    const quantidade = salvo ? Number(salvo.qtd || 0) : 0;

    htmlAdicionais += `

            <div class="adicional-todos-combo adicional-combo-auto" data-id="${adicional.id}" data-nome="${adicional.nome}" data-preco="${preco}">
<div class="info-adicional-combo-auto"><strong>${adicional.nome}</strong><span>${moedaOperacao(preco)}</span></div>
<div class="controle-adicional-combo-auto"><button type="button" onclick="alterarAdicionalTodosCombo('${adicional.id}', -1)">−</button><span id="qtd-todos-adicional-${adicional.id}">${quantidade}</span><button type="button" onclick="alterarAdicionalTodosCombo('${adicional.id}', 1)">+</button></div>
</div>

        `;
  });

  modal.innerHTML = `

    <button
        type="button"
        onclick="
            fecharConfiguracaoTodosCombo()
        "
        style="
            position:absolute;
            top:8px;
            right:8px;
        "
    >
        ✕
    </button>

    <h3>
        Todos os ${quantidadeLanchesComboAtual} lanches
    </h3>

    <p>
        Os acréscimos abaixo serão
        aplicados em cada lanche.
    </p>

    ${htmlAdicionais}
    <hr>



    <br>

    <button
        type="button"
        onclick="
            salvarConfiguracaoTodosCombo()
        "
    >
        OK
    </button>

`;
}
function alterarAdicionalLancheCombo(adicionalId, valor) {
  const elemento = document.getElementById(`qtd-combo-adicional-${adicionalId}`);

  if (!elemento) return;

  let quantidade = Number(elemento.textContent) || 0;

  quantidade += valor;

  if (quantidade < 0) {
    quantidade = 0;
  }

  elemento.textContent = quantidade;
}

function salvarConfiguracaoLancheCombo(numeroLanche) {
  const adicionais = [];

  // =========================
  // PEGAR ADICIONAIS
  // =========================

  document.querySelectorAll(".adicional-lanche-combo").forEach((adicional) => {
    const id = adicional.dataset.id;

    const quantidade = Number(
      document.getElementById(`qtd-combo-adicional-${id}`)?.textContent || 0,
    );

    if (quantidade <= 0) {
      return;
    }

    adicionais.push({
      id,

      nome: adicional.dataset.nome,

      preco: Number(adicional.dataset.preco || 0),

      qtd: quantidade,
    });
  });

  // =========================
  // PEGAR OBSERVAÇÃO
  // =========================

  const observacao =
    document.getElementById(`observacao-lanche-combo-${numeroLanche}`)?.value.trim() || "";

  // =========================
  // SALVAR CONFIGURAÇÃO
  // =========================

  if (adicionais.length === 0 && !observacao) {
    // Sem adicional e sem observação:
    // continua sendo lanche padrão

    delete configuracoesLanchesCombo[numeroLanche];
  } else {
    configuracoesLanchesCombo[numeroLanche] = {
      adicionais,

      observacao,
    };
  }

  // =========================
  // ATUALIZAR TELA
  // =========================

  atualizarStatusLancheCombo(numeroLanche);

  atualizarPrecoComboPersonalizado();

  // =========================
  // FECHAR E VOLTAR AO LANCHE
  // =========================

  fecharConfiguracaoLancheCombo(numeroLanche);
}
function atualizarStatusLancheCombo(numeroLanche) {
  const status = document.getElementById(`status-lanche-combo-${numeroLanche}`);

  if (!status) return;

  const configuracao = configuracoesLanchesCombo[numeroLanche];
  const campo = document.getElementById(`observacao-lanche-combo-${numeroLanche}`);
  if (campo) campo.value = configuracao?.observacao || "";

  if (!configuracao || ((configuracao.adicionais || []).length === 0 && !configuracao.observacao)) {
    status.innerHTML = "— Padrão";

    return;
  }

  let partesResumo = [];

  if (configuracao.adicionais && configuracao.adicionais.length > 0) {
    const resumoAdicionais = configuracao.adicionais
      .map((adicional) => {
        return `${adicional.qtd} ${adicional.nome}`;
      })
      .join(", ");

    partesResumo.push(resumoAdicionais);
  }

  if (configuracao.observacao) {
    partesResumo.push(`Obs: ${configuracao.observacao}`);
  }

  status.innerHTML = `— ✅ ${partesResumo.join(" | ")}`;
}
function fecharConfiguracaoLancheCombo(numeroLanche) {
  const modal = document.getElementById(`modal-config-lanche-combo-${numeroLanche}`);

  if (!modal) return;

  modal.style.display = "none";

  modal.innerHTML = "";

  const cardLanche = document.getElementById(`lanche-combo-${numeroLanche}`);

  if (cardLanche) {
    cardLanche.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }
}
function alterarAdicionalTodosCombo(adicionalId, valor) {
  const elemento = document.getElementById(`qtd-todos-adicional-${adicionalId}`);

  if (!elemento) return;

  let quantidade = Number(elemento.textContent) || 0;

  quantidade += valor;

  if (quantidade < 0) {
    quantidade = 0;
  }

  elemento.textContent = quantidade;
}

function salvarConfiguracaoTodosCombo() {
  const adicionais = [];

  document.querySelectorAll(".adicional-todos-combo").forEach((adicional) => {
    const id = adicional.dataset.id;

    const quantidade = Number(
      document.getElementById(`qtd-todos-adicional-${id}`)?.textContent || 0,
    );

    if (quantidade <= 0) return;

    adicionais.push({
      id,

      nome: adicional.dataset.nome,

      preco: Number(adicional.dataset.preco || 0),

      qtd: quantidade,
    });
  });
  const observacao = configuracaoTodosCombo?.observacao || "";

  configuracaoTodosCombo = adicionais.length || observacao ? { adicionais, observacao } : null;

  atualizarResumoTodosCombo();

  atualizarPrecoComboPersonalizado();

  fecharConfiguracaoTodosCombo();
}

function atualizarResumoTodosCombo() {
  const resumo = document.getElementById("resumo-todos-combo");

  if (!resumo) return;

  if (!configuracaoTodosCombo) {
    resumo.innerHTML = "Padrão";

    return;
  }

  const adicionais = configuracaoTodosCombo.adicionais || [];

  const observacao = configuracaoTodosCombo.observacao || "";

  if (adicionais.length === 0 && !observacao) {
    resumo.innerHTML = "Padrão";

    return;
  }

  let partes = [];

  // =========================
  // ADICIONAIS
  // =========================

  adicionais.forEach((adicional) => {
    partes.push(`+ ${adicional.qtd} ${adicional.nome}`);
  });

  // =========================
  // OBSERVAÇÃO
  // =========================

  if (observacao) {
    partes.push(`Obs: ${observacao}`);
  }

  resumo.innerHTML = partes.join("<br>");
}
function atualizarPrecoComboPersonalizado() {
  if (typeof atualizarObservacaoComboUI === "function") atualizarObservacaoComboUI();
  if (configuracoesAtivasCombo().some(configuracaoComboTemAlteracoes)) {
    const quantidade = document.getElementById("quantidade-produto-config");
    if (quantidade) quantidade.textContent = "1";
  }
  const precoTela = document.getElementById("preco-produto-config");

  if (!precoTela) return;

  const opcaoTipo = document.querySelector('input[name="tipo-produto"]:checked');
  const precoBase = Number(opcaoTipo?.dataset.preco || precoTela.dataset.precoBase || 0);

  let totalAdicionais = 0;

  // =========================
  // APLICAR PARA TODOS
  // =========================

  if (configuracaoTodosCombo && configuracaoTodosCombo.adicionais) {
    configuracaoTodosCombo.adicionais.forEach((adicional) => {
      totalAdicionais +=
        Number(adicional.preco || 0) * Number(adicional.qtd || 0) * quantidadeLanchesComboAtual;
    });
  }

  // =========================
  // PERSONALIZADO
  // =========================

  Object.values(configuracoesLanchesCombo).forEach((configuracao) => {
    (configuracao.adicionais || []).forEach((adicional) => {
      totalAdicionais += Number(adicional.preco || 0) * Number(adicional.qtd || 0);
    });
  });

  const total = precoBase + totalAdicionais;

  precoTela.textContent = `R$ ${total.toFixed(2)}`;
}
function limparConfiguracaoLancheCombo(numeroLanche) {
  delete configuracoesLanchesCombo[numeroLanche];

  atualizarStatusLancheCombo(numeroLanche);

  atualizarPrecoComboPersonalizado();

  fecharConfiguracaoLancheCombo(numeroLanche);
}
function fecharConfiguracaoTodosCombo() {
  const modal = document.getElementById("modal-config-todos-combo");

  if (!modal) return;

  modal.style.display = "none";

  modal.innerHTML = "";
}
function limparConfiguracaoTodosCombo() {
  configuracaoTodosCombo = null;

  atualizarResumoTodosCombo();

  atualizarPrecoComboPersonalizado();

  fecharConfiguracaoTodosCombo();
}
function atualizarTodosStatusLanchesCombo() {
  const cards = document.querySelectorAll('[id^="status-lanche-combo-"]');

  cards.forEach((status) => {
    const numero = Number(status.id.replace("status-lanche-combo-", ""));

    atualizarStatusLancheCombo(numero);
  });
}
async function adicionarComboConfiguradoComanda(
  comandaId,
  produtoId,
  produto,
  quantidade,
  observacao,
  edicao = itemComandaEmEdicao?.comandaId === comandaId ? itemComandaEmEdicao : null,
  telaAtual = () => true,
) {
  produto = aplicarTipoComboOperacao(
    produto,
    document.querySelector('input[name="tipo-produto"]:checked')?.value,
  );
  const qtdLanches = Number(produto.comboQtdLanches || 0);

  // =========================
  // VER SE EXISTE
  // PERSONALIZAÇÃO
  // =========================

  const temConfiguracaoTodos =
    modoPersonalizacaoCombo === "todos" && configuracaoComboTemAlteracoes(configuracaoTodosCombo);

  const temConfiguracaoIndividual =
    modoPersonalizacaoCombo === "individual" &&
    Object.values(configuracoesLanchesCombo).some(configuracaoComboTemAlteracoes);

  const comboPersonalizado = temConfiguracaoTodos || temConfiguracaoIndividual;

  // Combo personalizado
  // sempre representa 1 combo específico

  if (comboPersonalizado) {
    quantidade = 1;
  }

  // =========================
  // MONTAR LANCHES DO COMBO
  // =========================

  const lanchesCombo = [];

  for (let numero = 1; numero <= qtdLanches; numero++) {
    let adicionais = [];

    // =========================
    // APLICAR PARA TODOS
    // =========================

    if (temConfiguracaoTodos) {
      adicionais = (configuracaoTodosCombo.adicionais || []).map((adicional) => ({
        id: adicional.id,

        nome: adicional.nome,

        preco: Number(adicional.preco || 0),

        qtd: Number(adicional.qtd || 0),
      }));
    }

    // =========================
    // PERSONALIZADO
    // =========================
    else if (modoPersonalizacaoCombo === "individual") {
      const configuracao = configuracoesLanchesCombo[numero];

      if (configuracao) {
        adicionais = (configuracao.adicionais || []).map((adicional) => ({
          id: adicional.id,

          nome: adicional.nome,

          preco: Number(adicional.preco || 0),

          qtd: Number(adicional.qtd || 0),
        }));
      }
    }

    let observacaoLanche = "";

    // =========================
    // OBSERVAÇÃO PARA TODOS
    // =========================

    if (temConfiguracaoTodos) {
      observacaoLanche = configuracaoTodosCombo?.observacao || "";
    }

    // =========================
    // OBSERVAÇÃO INDIVIDUAL
    // =========================
    else if (modoPersonalizacaoCombo === "individual") {
      const configuracao = configuracoesLanchesCombo[numero];

      if (configuracao) {
        observacaoLanche = configuracao.observacao || "";
      }
    }
    //SALVAR LANCHE NO COMBO

    lanchesCombo.push({
      numero,

      adicionais,

      observacao: observacaoLanche,
    });
  }

  // =========================
  // CALCULAR ACRÉSCIMOS
  // =========================

  const totalAdicionais = lanchesCombo.reduce((totalLanches, lanche) => {
    const totalLanche = (lanche.adicionais || []).reduce((total, adicional) => {
      return total + Number(adicional.preco || 0) * Number(adicional.qtd || 0);
    }, 0);

    return totalLanches + totalLanche;
  }, 0);

  const precoBase = Number(produto.preco || 0);

  const precoUnitario = precoBase + totalAdicionais;

  const novoItem = {
    produtoId,

    nome: produto.nome,

    categoria: produto.categoria || "combos",
    tipo: produto.tipoCarne || "",

    quantidade,

    precoBase,

    precoUnitario,

    subtotal: precoUnitario * quantidade,

    observacao,

    descricao: produto.desc || produto.descricao || "",
    bebida: produto.bebida || produto.bebidaCombo || "",
    bebidas: produto.bebidas || [],
    comboComponentes: produto.comboComponentes || [],
    comboQtdLanches: qtdLanches,

    comboPersonalizado,

    modoPersonalizacaoCombo: comboPersonalizado ? modoPersonalizacaoCombo : "padrao",

    lanchesCombo,
  };
  await salvarItemConfiguradoComandaUI(comandaId, novoItem, edicao, telaAtual);
}
function cancelarEdicaoItemComanda(comandaId) {
  itemComandaEmEdicao = null;

  configuracoesLanchesCombo = {};

  configuracaoTodosCombo = null;

  modoPersonalizacaoCombo = "";

  abrirComandaVisual(comandaId);
}
