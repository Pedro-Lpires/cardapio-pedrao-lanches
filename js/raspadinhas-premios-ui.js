/* Escolha de prêmios do catálogo. Alterações só entram na campanha ao tocar em Pronto. */
let premiosSelecionadosRaspadinhaUI = [];
function chavePremioCatalogoRaspadinhaUI(premio) {
  return premio.produtoId ? "produto:" + premio.produtoId : "nome:" + premio.nome;
}
function carregarPremiosCatalogoRaspadinhaUI(regra = {}) {
  const legado = regra.premioModo === "aleatorio" ? regra.premios || [] : [regra.premio];
  premiosSelecionadosRaspadinhaUI =
    Array.isArray(regra.premiosCatalogo) && regra.premiosCatalogo.length
      ? regra.premiosCatalogo.map((p) => ({ ...p }))
      : legado
          .filter(Boolean)
          .map((nome) => ({ nome, produtoId: "", imagem: regra.imagemPremio || "" }));
  atualizarResumoPremiosRaspadinhaUI();
}
function dadosPremiosCatalogoRaspadinhaUI() {
  return premiosSelecionadosRaspadinhaUI.map((p) => ({ ...p }));
}
function atualizarResumoPremiosRaspadinhaUI() {
  const box = document.getElementById("raspa-premios-selecionados");
  if (!box) return;
  const aleatorio = document.getElementById("raspa-premio-modo").value === "aleatorio";
  if (!aleatorio) premiosSelecionadosRaspadinhaUI = premiosSelecionadosRaspadinhaUI.slice(0, 1);
  const premios = premiosSelecionadosRaspadinhaUI;
  document.getElementById("raspa-premio").value = aleatorio
    ? "Prêmio aleatório"
    : premios[0]?.nome || "";
  document.getElementById("raspa-premios").value = premios.map((p) => p.nome).join("\n");
  document.getElementById("raspa-imagem").value = aleatorio ? "" : premios[0]?.imagem || "";
  document.getElementById("raspa-premios-ajuda").textContent = aleatorio
    ? "Escolha de 2 a 20 produtos. Cada raspadinha sorteia um deles, todos com a mesma chance."
    : "Escolha um produto. Todas as raspadinhas desta campanha terão esse prêmio.";
  box.replaceChildren();
  if (!premios.length) {
    box.textContent = "Nenhum prêmio escolhido.";
    return;
  }
  for (const premio of premios) {
    const card = document.createElement("div");
    card.className = "raspa-premio-resumo-ui";
    if (premio.imagem) {
      const imagem = document.createElement("img");
      imagem.src = premio.imagem;
      imagem.alt = "";
      card.append(imagem);
    }
    const nome = document.createElement("span");
    nome.textContent = premio.nome;
    const remover = document.createElement("button");
    remover.type = "button";
    remover.textContent = "Remover";
    remover.setAttribute("aria-label", "Remover " + premio.nome);
    remover.onclick = () => {
      premiosSelecionadosRaspadinhaUI = premiosSelecionadosRaspadinhaUI.filter((p) => p !== premio);
      atualizarResumoPremiosRaspadinhaUI();
    };
    card.append(nome, remover);
    box.append(card);
  }
}
function produtosParaPremiosRaspadinhaUI(docs) {
  return docs
    .map((doc) => ({ ...doc.data(), id: doc.id }))
    .filter((p) => p.ativo && !p.somenteAtendente && !p.esgotado && String(p.nome || "").trim())
    .sort(
      (a, b) =>
        Number(a.ordem || 0) - Number(b.ordem || 0) || a.nome.localeCompare(b.nome, "pt-BR"),
    )
    .map((p) => ({
      produtoId: p.id,
      nome: p.nome.trim(),
      imagem: p.imagem || p.img ? resolverImagemProduto(p.imagem || p.img) : "",
      categoria: String(p.categoria || "outros").toLowerCase(),
    }));
}
async function abrirEscolhaPremiosRaspadinhaUI() {
  acessoAdminRaspa();
  if (document.querySelector(".raspa-escolha-premios-ui")) return;
  const aleatorio = document.getElementById("raspa-premio-modo").value === "aleatorio";
  const rascunho = new Map(
    premiosSelecionadosRaspadinhaUI.map((p) => [chavePremioCatalogoRaspadinhaUI(p), { ...p }]),
  );
  const d = document.createElement("dialog");
  d.className = "ui-caixa raspa-escolha-premios-ui";
  d.innerHTML =
    '<header><button type="button" data-voltar>← Voltar</button><h2>Escolher prêmios</h2><button type="button" class="ui-x" aria-label="Fechar">×</button></header><div class="raspa-escolha-conteudo-ui"><label>Buscar produto<input type="search" placeholder="Ex.: baguncinha, coca…" data-busca></label><label>Categoria<select data-categoria><option value="">Todas</option><option value="lanches">Lanches</option><option value="combos">Combos</option><option value="batatas">Batatas</option><option value="bebidas">Bebidas</option></select></label><p data-status role="status" aria-live="polite">Carregando produtos…</p><div class="raspa-escolha-lista-ui"></div></div><footer><span data-contagem></span><button type="button" data-pronto disabled>Pronto</button></footer>';
  d.querySelectorAll("header button").forEach((b) => (b.onclick = () => d.close()));
  d.addEventListener("close", () => d.remove(), { once: true });
  document.body.append(d);
  d.showModal();
  const lista = d.querySelector(".raspa-escolha-lista-ui");
  const status = d.querySelector("[data-status]");
  const pronto = d.querySelector("[data-pronto]");
  const atualizarContagem = () => {
    d.querySelector("[data-contagem]").textContent =
      `${rascunho.size} ${rascunho.size === 1 ? "prêmio escolhido" : "prêmios escolhidos"}`;
    pronto.disabled = rascunho.size < (aleatorio ? 2 : 1);
  };
  atualizarContagem();
  try {
    const snap = await db.collection("produtos").get();
    if (!d.isConnected) return;
    const produtos = produtosParaPremiosRaspadinhaUI(snap.docs);
    const normalizar = (texto) =>
      String(texto)
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
    const renderizar = () => {
      const busca = normalizar(d.querySelector("[data-busca]").value);
      const categoria = d.querySelector("[data-categoria]").value;
      lista.replaceChildren();
      const filtrados = produtos.filter(
        (p) => (!categoria || p.categoria === categoria) && normalizar(p.nome).includes(busca),
      );
      status.textContent = !filtrados.length
        ? "Nenhum produto disponível neste filtro."
        : aleatorio
          ? "Selecione os produtos que podem sair no sorteio."
          : "Selecione o produto que será o prêmio.";
      for (const produto of filtrados) {
        const chave = chavePremioCatalogoRaspadinhaUI(produto);
        const card = document.createElement("label");
        card.className = "raspa-escolha-produto-ui";
        const check = document.createElement("input");
        check.type = "checkbox";
        check.checked = rascunho.has(chave);
        check.dataset.chave = chave;
        const imagem = document.createElement("img");
        imagem.src = produto.imagem || "images/logo-trailer.webp";
        imagem.alt = "";
        imagem.loading = "lazy";
        const nome = document.createElement("span");
        nome.textContent = produto.nome;
        check.onchange = () => {
          if (check.checked) {
            if (aleatorio && rascunho.size >= 20) {
              check.checked = false;
              status.textContent = "Você já escolheu 20 prêmios. Desmarque um para trocar.";
              return;
            }
            if (!aleatorio) rascunho.clear();
            rascunho.set(chave, {
              nome: produto.nome,
              produtoId: produto.produtoId,
              imagem: produto.imagem,
            });
          } else rascunho.delete(chave);
          atualizarContagem();
          lista.querySelectorAll("input").forEach((campo) => {
            campo.checked = rascunho.has(campo.dataset.chave);
          });
        };
        card.append(check, imagem, nome);
        lista.append(card);
      }
    };
    d.querySelector("[data-busca]").oninput = renderizar;
    d.querySelector("[data-categoria]").onchange = renderizar;
    pronto.onclick = () => {
      premiosSelecionadosRaspadinhaUI = [...rascunho.values()];
      atualizarResumoPremiosRaspadinhaUI();
      d.close();
    };
    renderizar();
  } catch {
    status.textContent =
      "Não foi possível carregar os produtos. Feche e tente novamente; suas escolhas foram mantidas.";
    pronto.disabled = true;
  }
}
