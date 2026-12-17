const destaqueFotoLojaUI = (id) => db.collection("bannersLoja").doc(id);
const destaqueConfigLojaUI = () => db.collection("config").doc("destaques");
const destaqueIdLojaUI = () => crypto.randomUUID();
const destaqueArquivoValidoUI = (src) =>
  /^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(src) && src.length < 230000;

async function comprimirBannerLojaUI(arquivo) {
  if (!/^image\/(png|jpeg|webp)$/.test(arquivo.type) || arquivo.size > 15 * 1024 * 1024)
    throw Error("Escolha uma imagem JPG, PNG ou WebP de até 15 MB.");
  const bitmap = await createImageBitmap(arquivo);
  try {
    const canvas = document.createElement("canvas");
    const escala = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * escala));
    canvas.height = Math.max(1, Math.round(bitmap.height * escala));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const qualidade of [0.86, 0.72, 0.56, 0.4]) {
      const imagem = canvas.toDataURL("image/webp", qualidade);
      if (destaqueArquivoValidoUI(imagem)) return imagem;
    }
    throw Error("A imagem ficou grande. Tente uma versão menor.");
  } finally {
    bitmap.close();
  }
}

async function abrirDestaquesLojaAdminUI() {
  const box = janelaProducaoOperacao("destaques-loja-admin", "Banners do site");
  box.classList.add("destaques-admin-loja");
  box.textContent = "Carregando banners…";
  const ref = destaqueConfigLojaUI();
  try {
    const [doc, catalogo] = await Promise.all([
      ref.get(),
      db.collection("produtos").where("ativo", "==", true).get(),
    ]);
    if (!box.isConnected) return;
    const anterior = doc.data() || {};
    const arquivos = new Map();
    const itens = (anterior.itens || []).map((item) => ({ ...item }));
    const produtos = catalogo.docs
      .map((p) => ({ id: p.id, ...p.data() }))
      .filter((p) => !p.somenteAtendente);
    produtos.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    box.innerHTML = `<form><label class="loja-check"><input type="checkbox" data-mostrar ${anterior.mostrar ? "checked" : ""}>Mostrar no site</label><div class="destaques-admin-grade"><label>Título<input data-titulo maxlength="80" value="${escaparOperacao(anterior.titulo || "Destaques")}" required></label><label>Tempo por imagem<select data-tempo>${[5, 10, 15, 20].map((seg) => `<option value="${seg}" ${seg === (anterior.tempo || 5) ? "selected" : ""}>${seg} segundos</option>`).join("")}</select></label></div><div data-lista></div><div class="controle-loja-acoes"><button type="button" data-novo>Adicionar banner</button><button type="submit">Salvar banners</button></div><p data-status role="status"></p></form>`;
    const lista = box.querySelector("[data-lista]");
    const status = box.querySelector("[data-status]");
    const novo = box.querySelector("[data-novo]");
    const render = () => {
      lista.replaceChildren();
      novo.disabled = itens.length >= 10;
      for (const item of itens) {
        const linha = document.createElement("fieldset");
        linha.innerHTML = `<legend>Banner ${itens.indexOf(item) + 1}</legend><label class="destaques-arquivo">${item.fotoId ? "Trocar imagem" : "Escolher imagem"}<input data-arquivo type="file" accept="image/png,image/jpeg,image/webp"></label><p data-imagem>${item.fotoId ? "Imagem pronta" : "Nenhuma imagem escolhida"}</p>
          <label>Ao tocar no banner<select data-tipo><option value="item">Escolher item</option><option value="cupom">Cupom</option><option value="informativo">Informativo</option></select></label>
          <label data-bloco-produto>Item do cardápio<select data-produto><option value="">Escolha um item</option>${produtos.map((p) => `<option value="${escaparOperacao(p.id)}">${escaparOperacao(p.nome)}</option>`).join("")}</select></label>
          <label class="loja-check" data-bloco-edicao><input type="checkbox" data-edicao ${item.personalizar ? "checked" : ""}>Cliente pode personalizar</label>
          <label data-bloco-cupom>Código do cupom<input data-cupom maxlength="40" value="${escaparOperacao(item.codigo || "")}"></label>
          <label>Texto abaixo da imagem<textarea data-texto rows="3" maxlength="700">${escaparOperacao(item.texto || "")}</textarea></label><button type="button" data-remover>Remover banner</button>`;
        const campo = (nome) => linha.querySelector(`[data-${nome}]`);
        campo("tipo").value = item.tipo;
        campo("produto").value = item.produtoId || "";
        const atualizar = () => {
          item.tipo = campo("tipo").value;
          campo("bloco-produto").hidden = item.tipo !== "item";
          campo("bloco-edicao").hidden = item.tipo !== "item";
          campo("bloco-cupom").hidden = item.tipo !== "cupom";
        };
        campo("tipo").onchange = atualizar;
        campo("produto").onchange = () => {
          item.produtoId = campo("produto").value;
        };
        campo("edicao").onchange = () => {
          item.personalizar = campo("edicao").checked;
        };
        campo("cupom").oninput = () => {
          item.codigo = campo("cupom").value.trim().toUpperCase();
        };
        campo("texto").oninput = () => {
          item.texto = campo("texto").value.trim();
        };
        campo("arquivo").onchange = async () => {
          const arq = campo("arquivo").files[0];
          if (!arq) return;
          const carga = Symbol();
          item.carregando = carga;
          campo("imagem").textContent = "Preparando imagem…";
          try {
            const src = await comprimirBannerLojaUI(arq);
            if (!itens.includes(item) || item.carregando !== carga) return;
            arquivos.delete(item.fotoId);
            item.fotoId = destaqueIdLojaUI();
            arquivos.set(item.fotoId, src);
            campo("imagem").textContent = "Imagem pronta";
          } catch (e) {
            if (item.carregando === carga) campo("imagem").textContent = e.message;
          } finally {
            if (item.carregando === carga) item.carregando = false;
          }
        };
        campo("remover").onclick = () => {
          itens.splice(itens.indexOf(item), 1);
          arquivos.delete(item.fotoId);
          render();
        };
        atualizar();
        lista.append(linha);
      }
    };
    novo.onclick = () => {
      if (itens.length >= 10) return;
      itens.push({ id: destaqueIdLojaUI(), tipo: "informativo", personalizar: true });
      render();
    };
    box.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      const mostrar = box.querySelector("[data-mostrar]").checked;
      if (mostrar && !itens.length) {
        status.textContent = "Adicione pelo menos um banner.";
        return;
      }
      if (
        itens.some(
          (i) =>
            i.carregando ||
            !i.fotoId ||
            (i.tipo === "item" && !i.produtoId) ||
            (i.tipo === "cupom" && !i.codigo) ||
            ((i.tipo === "informativo" || (i.tipo === "item" && !i.personalizar)) && !i.texto),
        )
      ) {
        status.textContent = "Complete a imagem e os campos necessários de cada banner.";
        return;
      }
      const novoConfig = {
        mostrar,
        titulo: box.querySelector("[data-titulo]").value.trim(),
        tempo: Number(box.querySelector("[data-tempo]").value),
        itens: itens.map((i) => ({
          id: i.id,
          fotoId: i.fotoId,
          tipo: i.tipo,
          produtoId: i.tipo === "item" ? i.produtoId : "",
          codigo: i.tipo === "cupom" ? i.codigo : "",
          personalizar: i.personalizar === true,
          texto: i.texto || "",
        })),
      };
      const botao = box.querySelector('button[type="submit"]');
      if (botao.disabled) return;
      const liberados = [...box.querySelectorAll("input,select,textarea,button")].filter(
        (c) => !c.disabled,
      );
      liberados.forEach((c) => {
        c.disabled = true;
      });
      status.textContent = "Salvando…";
      try {
        const loja = db.collection("config").doc("loja");
        await db.runTransaction(async (t) => {
          const atual = (await t.get(ref)).data() || {};
          if (serializarOperacao(atual) !== serializarOperacao(anterior))
            throw Error("Outra tela alterou os banners. Reabra esta janela.");
          for (const [id, imagem] of arquivos) t.set(destaqueFotoLojaUI(id), { imagem });
          for (const item of anterior.itens || []) {
            if (!novoConfig.itens.some((i) => i.fotoId === item.fotoId))
              t.delete(destaqueFotoLojaUI(item.fotoId));
          }
          t.set(ref, novoConfig);
          t.set(
            loja,
            { destaquesAtivos: mostrar, destaquesVersao: destaqueIdLojaUI() },
            { merge: true },
          );
        });
        Object.assign(anterior, novoConfig);
        arquivos.clear();
        status.textContent = "Banners salvos.";
      } catch (e) {
        status.textContent = e.message || "Não foi possível salvar.";
      } finally {
        liberados.forEach((c) => {
          c.disabled = false;
        });
      }
    };
    render();
  } catch {
    box.textContent = "Não foi possível carregar os banners. Reabra esta janela.";
  }
}

let versaoDestaquesLojaUI;
let pararDestaquesLojaUI;
async function atualizarDestaquesLojaUI(config) {
  const box = document.getElementById("destaques-loja");
  if (!box) return;
  const versao = config.destaquesAtivos ? config.destaquesVersao : "";
  if (versaoDestaquesLojaUI === versao) return;
  versaoDestaquesLojaUI = versao;
  pararDestaquesLojaUI?.();
  box.hidden = true;
  const informacoes = document.querySelector(".info-rapida-loja");
  if (informacoes) informacoes.hidden = false;
  if (!versao) return;
  try {
    const dados = (await destaqueConfigLojaUI().get()).data();
    if (versaoDestaquesLojaUI !== versao || !dados?.mostrar || !dados.itens?.length) return;
    const itens = dados.itens.slice(0, 10);
    box.innerHTML =
      '<h2></h2><div class="destaques-controles"><button type="button" data-banner><img alt=""></button></div><nav class="destaques-paginacao" aria-label="Banners"></nav>';
    box.querySelector("h2").textContent = dados.titulo || "Destaques";
    const slide = box.querySelector("[data-banner]");
    const img = slide.querySelector("img");
    const paginacao = box.querySelector(".destaques-paginacao");
    paginacao.hidden = itens.length === 1;
    const cache = new Map();
    let posicao = 0;
    let emCarga = 0;
    let toque;
    let deslizouEm = 0;
    let pausa = false;
    const botoes = itens.map((_, i) => {
      const botao = document.createElement("button");
      botao.type = "button";
      botao.setAttribute("aria-label", `Ver banner ${i + 1} de ${itens.length}`);
      botao.onclick = () => mostrar(i);
      return botao;
    });
    paginacao.append(...botoes);
    const mostrar = async (indice) => {
      posicao = (indice + itens.length) % itens.length;
      const item = itens[posicao];
      const carga = ++emCarga;
      if (!cache.has(item.fotoId))
        cache.set(
          item.fotoId,
          destaqueFotoLojaUI(item.fotoId)
            .get()
            .then((d) => d.data()?.imagem)
            .catch(() => null),
        );
      const src = await cache.get(item.fotoId);
      if (
        !destaqueArquivoValidoUI(src || "") ||
        carga !== emCarga ||
        versaoDestaquesLojaUI !== versao
      )
        return;
      img.src = src;
      slide.setAttribute("aria-label", `Abrir banner ${posicao + 1} de ${itens.length}`);
      botoes.forEach((botao, i) => botao.setAttribute("aria-current", String(i === posicao)));
      slide.onclick = (e) => {
        if (e.detail === 0 || Date.now() - deslizouEm >= 400)
          abrirDetalheDestaqueLojaUI(item, src, dados.titulo);
      };
      box.hidden = false;
      if (informacoes) informacoes.hidden = true;
    };
    slide.onkeydown = (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      mostrar(posicao + (e.key === "ArrowLeft" ? -1 : 1));
    };
    slide.ontouchstart = (e) => {
      toque = e.touches.length === 1 ? e.touches[0] : null;
      deslizouEm = 0;
    };
    slide.ontouchcancel = () => {
      toque = null;
    };
    slide.ontouchend = (e) => {
      if (!toque) return;
      const fim = e.changedTouches[0];
      const dx = fim.clientX - toque.clientX;
      const dy = fim.clientY - toque.clientY;
      toque = null;
      if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(dy)) {
        deslizouEm = Date.now();
        mostrar(posicao + (dx < 0 ? 1 : -1));
      }
    };
    box.onpointerenter = (e) => {
      pausa = e.pointerType === "mouse";
    };
    box.onpointerleave = () => {
      pausa = false;
    };
    await mostrar(0);
    if (
      versaoDestaquesLojaUI !== versao ||
      itens.length === 1 ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const timer = setInterval(
      () => {
        if (
          !pausa &&
          !document.hidden &&
          (document.body.dataset.telaLoja || "inicio") === "inicio" &&
          !box.querySelector(":focus-visible") &&
          !document.getElementById("detalhe-destaque-loja")
        )
          mostrar(posicao + 1);
      },
      ([5, 10, 15, 20].includes(dados.tempo) ? dados.tempo : 5) * 1000,
    );
    pararDestaquesLojaUI = () => clearInterval(timer);
  } catch {}
}

function abrirDetalheDestaqueLojaUI(item, src, titulo) {
  const box = janelaProducaoOperacao("detalhe-destaque-loja", titulo || "Destaque");
  box.classList.add("destaques-detalhe-loja");
  const janela = box.closest("dialog");
  janela.classList.add("destaques-janela");
  janela.querySelector(".ui-x").focus();
  const fechar = () => janela.close();
  const ampliar = document.createElement("button");
  ampliar.type = "button";
  ampliar.className = "destaque-foto";
  ampliar.dataset.nome = titulo || "Destaque";
  ampliar.setAttribute("aria-label", "Ampliar imagem do banner");
  ampliar.onclick = () => abrirFotoProdutoUI(ampliar);
  const foto = document.createElement("img");
  foto.alt = "";
  foto.src = src;
  ampliar.append(foto);
  const descricao = document.createElement("div");
  descricao.className = "destaque-descricao";
  const texto = document.createElement("p");
  texto.textContent = item.texto || "";
  const botao = document.createElement("button");
  botao.type = "button";
  botao.className = "destaque-acao";
  if (texto.textContent) descricao.append(texto);
  if (item.tipo === "cupom") {
    const codigo = document.createElement("strong");
    codigo.className = "destaque-cupom";
    codigo.textContent = item.codigo;
    const ajuda = document.createElement("p");
    ajuda.textContent = "Cole o código no campo de cupom ao fechar o pedido.";
    descricao.append(codigo, ajuda);
    botao.textContent = "Copiar código";
    botao.onclick = async () => {
      try {
        await navigator.clipboard.writeText(item.codigo);
        botao.textContent = "Código copiado";
      } catch {
        botao.textContent = "Selecione o código para copiar";
      }
    };
  } else if (item.tipo === "item") {
    const produto = window.catalogoProdutosDeliveryUI?.get(item.produtoId);
    const ajuda = document.createElement("p");
    ajuda.textContent = item.personalizar
      ? "Abra o item para escolher suas opções."
      : "Este item vem pronto. Você pode mudar a quantidade no carrinho.";
    if (!item.personalizar) ajuda.className = "destaque-sem-edicao";
    descricao.append(ajuda);
    botao.textContent = item.personalizar ? "Personalizar item" : "Adicionar ao carrinho";
    if (!produto || produto.esgotado) {
      botao.disabled = true;
      botao.textContent = "Item indisponível";
    }
    botao.onclick = () => {
      fechar();
      if (!permitirPedidoLojaUI()) return;
      const categoria = {
        lanches: "Lanches",
        combos: "Combos",
        batatas: "Batatas",
        bebidas: "Bebidas",
      }[produto.categoria];
      if (item.personalizar) abrirProduto(produto, categoria);
      else adicionarBannerProntoLojaUI(produto, categoria, item.id);
    };
  } else {
    botao.textContent = "Entendi";
    botao.classList.add("destaque-entendi");
    botao.onclick = fechar;
  }
  box.replaceChildren(ampliar);
  if (descricao.childElementCount) box.append(descricao);
  box.append(botao);
}
