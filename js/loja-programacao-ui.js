const mesesProgramacaoLojaUI = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

function montarVisoesAgendaLojaUI(box, datas, escolher) {
  let [ano, mes] = dataLojaUI(Date.now()).split("-").map(Number);
  let visao = "data";
  const calendario = box.querySelector("[data-calendario]");
  const botoes = [...box.querySelectorAll("[data-visao-agenda]")];
  const secoes = {
    semana: box.querySelector("#loja-agenda-semana"),
    data: box.querySelector("#loja-agenda-data"),
    feriados: box.querySelector("#loja-agenda-feriados"),
  };
  const salvar = box.querySelector("[data-salvar-agenda]");
  const abrir = (aba) => {
    visao = aba;
    for (const [nome, secao] of Object.entries(secoes)) secao.hidden = aba !== nome;
    salvar.hidden = aba !== "data" && aba !== "semana";
    calendario.hidden = !["mes", "ano"].includes(aba);
    for (const botao of botoes)
      botao.setAttribute("aria-pressed", String(botao.dataset.visaoAgenda === aba));
    desenhar();
  };
  const desenhar = () => {
    if (calendario.hidden) return;
    const tit = visao === "ano" ? String(ano) : mesesProgramacaoLojaUI[mes - 1] + " de " + ano;
    calendario.innerHTML = `
      <div class="loja-calendario-nav">
        <button type="button" data-anterior aria-label="Período anterior">‹</button>
        <strong>${tit}</strong>
        <button type="button" data-proximo aria-label="Próximo período">›</button>
      </div>
      <div class="${visao === "ano" ? "loja-meses" : "loja-calendario-dias"}" data-celulas></div>`;
    for (const [chave, direcao] of [
      ["anterior", -1],
      ["proximo", 1],
    ])
      calendario.querySelector("[data-" + chave + "]").onclick = () => {
        const d = new Date(Date.UTC(ano, mes - 1 + (visao === "mes" ? direcao : direcao * 12), 1));
        if (d.getUTCFullYear() < 1900 || d.getUTCFullYear() > 9999) return;
        ano = d.getUTCFullYear();
        mes = d.getUTCMonth() + 1;
        desenhar();
        calendario.querySelector("[data-" + chave + "]").focus();
      };
    const celulas = calendario.querySelector("[data-celulas]");
    const prefixo = ano + "-" + String(mes).padStart(2, "0");
    const agendadas = datas();
    if (visao === "ano") {
      mesesProgramacaoLojaUI.forEach((nome, i) => {
        const chave = ano + "-" + String(i + 1).padStart(2, "0") + "-";
        const total = Object.keys(agendadas).filter((dia) => dia.startsWith(chave)).length;
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = nome;
        if (total)
          b.append(
            Object.assign(document.createElement("small"), { textContent: total + " data(s)" }),
          );
        b.onclick = () => {
          mes = i + 1;
          abrir("mes");
        };
        celulas.append(b);
      });
      return;
    }
    ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].forEach((nome) =>
      celulas.append(Object.assign(document.createElement("small"), { textContent: nome })),
    );
    const primeiro = new Date(Date.UTC(ano, mes - 1, 1)).getUTCDay();
    for (let i = 0; i < primeiro; i++) celulas.append(document.createElement("span"));
    const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
    for (let dia = 1; dia <= ultimo; dia++) {
      const chave = prefixo + "-" + String(dia).padStart(2, "0");
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = dia;
      b.setAttribute(
        "aria-label",
        dia +
          " de " +
          mesesProgramacaoLojaUI[mes - 1] +
          (agendadas[chave] ? ", data especial" : ""),
      );
      if (agendadas[chave]) b.classList.add("loja-dia-programado");
      b.onclick = () => {
        abrir("data");
        escolher(chave);
      };
      celulas.append(b);
    }
  };
  for (const botao of botoes) botao.onclick = () => abrir(botao.dataset.visaoAgenda);
  abrir(visao);
  return { abrir, desenhar };
}

function editarCardapioDataLojaUI(atual, aplicar) {
  const box = janelaProducaoOperacao("cardapio-noite-loja", "Cardápio da data");
  box.classList.add("controle-loja-ui");
  box.innerHTML = `
    <fieldset><legend>Itens disponíveis ${botaoAjudaAgendaLojaUI("cardapio")}</legend>
      <label class="loja-check"><input type="radio" name="cardapio-data" value="todos"><span>Cardápio completo</span></label>
      <label class="loja-check"><input type="radio" name="cardapio-data" value="alguns"><span>Só itens selecionados</span></label>
      <div data-seletor hidden>
        <label>Buscar item<input type="search" placeholder="Nome do lanche, combo ou bebida"></label>
        <div class="loja-cardapio-lista" data-itens></div>
      </div>
    </fieldset>
    <div class="loja-cardapio-rodape">
      <p data-feedback role="status"></p>
      <button type="button" data-aplicar>Aplicar cardápio</button>
    </div>`;
  const alguns = box.querySelector('[value="alguns"]');
  const campos = box.querySelector("[data-seletor]");
  const lista = box.querySelector("[data-itens]");
  const busca = box.querySelector('[type="search"]');
  const feedback = box.querySelector("[data-feedback]");
  const marcados = new Map((atual || []).map((item) => [idItemAgendaLojaUI(item), item]));
  prepararAjudasAgendaLojaUI(box);
  let catalogo;
  const mostrarSelecao = () => {
    feedback.textContent =
      marcados.size === 1 ? "1 item selecionado." : `${marcados.size} itens selecionados.`;
  };
  alguns.checked = Array.isArray(atual);
  box.querySelector('[value="todos"]').checked = !alguns.checked;
  const linhaItem = (produto) => {
    const { id, nome } = produto;
    const registro = marcados.get(id);
    const tipos = variantesCarneLojaUI(produto);
    const checkbox = (tipo, rotulo) => {
      const marcado =
        marcados.has(id) && (!registro?.variantes || registro.variantes.includes(tipo));
      return `<label class="loja-check"><input type="checkbox" data-item="${escaparOperacao(id)}" value="${tipo}" ${marcado ? "checked" : ""}><span>${escaparOperacao(rotulo)}</span></label>`;
    };
    if (tipos.length < 2) {
      const unico = tipos[0];
      const rotulo = unico && unico.valor !== "artesanal" ? `${nome} · ${unico.nome}` : nome;
      return checkbox(unico?.valor || "", rotulo);
    }
    return `<div class="loja-item-variantes" role="group" aria-label="${escaparOperacao(nome)}">
      <strong>${escaparOperacao(nome)}</strong>
      <div class="loja-variantes-cardapio">${tipos.map(({ valor, nome }) => checkbox(valor, nome)).join("")}</div>
    </div>`;
  };
  const desenhar = () => {
    if (!catalogo) return;
    const termo = normalizarBuscaUI(busca.value);
    lista.innerHTML =
      Object.entries({
        lanches: "Lanches",
        combos: "Combos",
        batatas: "Batatas",
        bebidas: "Bebidas",
      })
        .map(([categoria, nome]) => {
          const itens = catalogo.filter(
            (p) => p.categoria === categoria && normalizarBuscaUI(p.nome).includes(termo),
          );
          return itens.length
            ? `<section><h4>${nome}</h4>${itens.map(linhaItem).join("")}</section>`
            : "";
        })
        .join("") || "<p>Nenhum item encontrado.</p>";
    mostrarSelecao();
  };
  const mostrar = async () => {
    campos.hidden = !alguns.checked;
    feedback.textContent = "";
    if (!alguns.checked) return;
    lista.textContent = "Carregando cardápio…";
    try {
      if (!catalogo) {
        const snap = await carregarCatalogoConsultaFinanceiroUI();
        if (!box.isConnected) return;
        catalogo = snap.docs
          .map((d) => ({ ...d.data(), id: d.id }))
          .filter((p) => p.ativo || p.disponivelAtendimento || marcados.has(p.id))
          .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
      }
      if (alguns.checked) desenhar();
    } catch {
      lista.textContent = "Não foi possível carregar. Selecione a opção novamente para tentar.";
    }
  };
  box.querySelectorAll('input[type="radio"]').forEach((r) => (r.onchange = mostrar));
  busca.oninput = desenhar;
  lista.onchange = (evento) => {
    const check = evento.target;
    const id = check.dataset.item;
    if (id === undefined) return;
    const grupo = check.closest(".loja-item-variantes") || check.closest("label");
    const selecao = [...grupo.querySelectorAll("input:checked")].map((campo) => campo.value);
    if (!selecao.length) marcados.delete(id);
    else marcados.set(id, selecao[0] ? { id, variantes: selecao } : id);
    mostrarSelecao();
  };
  box.querySelector("[data-aplicar]").onclick = () => {
    if (alguns.checked && (!catalogo || !marcados.size)) {
      feedback.textContent = "Marque pelo menos um item para esta noite.";
      return;
    }
    aplicar(alguns.checked ? [...marcados.values()] : null);
    box.closest("dialog").close();
  };
  mostrar();
}

function camposFaixasEntregaUI(limites, valores, padrao = {}) {
  return limites
    .map((km, i) => {
      const rotulo = i ? `Acima de ${limites[i - 1]} até ${km} km` : `Até ${km} km`;
      const valor = valores?.[km];
      const exemplo = padrao[km];
      return `<label class="loja-faixa-entrega"><span>${rotulo}</span>
      <input type="number" aria-label="${rotulo} em reais" data-km="${km}" min="0" max="1000" step="0.01" inputmode="decimal"
        value="${Number.isSafeInteger(valor) ? valor / 100 : ""}" ${Number.isSafeInteger(exemplo) ? 'placeholder="' + (exemplo / 100).toFixed(2) + '"' : ""} required></label>`;
    })
    .join("");
}
function lerFaixasEntregaUI(area) {
  return Object.fromEntries(
    [...area.querySelectorAll("[data-km]")].map((c) => [
      c.dataset.km,
      Math.round(Number(c.value) * 100),
    ]),
  );
}
function camposMinimoEntregaAgendaUI(atual, padrao, especial = false) {
  const valor = atual || padrao || tabelaPadraoEntregaUI().minimo;
  const modo = atual === undefined ? "padrao" : atual ? "proprio" : "nenhum";
  return `<fieldset data-compra-minima><legend>Compra mínima ${botaoAjudaAgendaLojaUI("compra")}</legend>
    ${
      especial
        ? `<label>Regra desta data<select data-regra-minimo>
          <option value="padrao" ${modo === "padrao" ? "selected" : ""}>Usar a regra padrão</option>
          <option value="proprio" ${modo === "proprio" ? "selected" : ""}>Definir compra mínima</option>
          <option value="nenhum" ${modo === "nenhum" ? "selected" : ""}>Sem compra mínima</option>
        </select></label>`
        : `<label class="loja-check"><input type="checkbox" data-regra-minimo ${atual !== null ? "checked" : ""}> Exigir compra mínima</label>`
    }
    <div class="loja-par-campos" data-valores-minimo>
      <label>Valor mínimo (R$)<input data-minimo-valor type="number" min="0.01" max="100000" step="0.01" inputmode="decimal" value="${valor.centavos / 100}"></label>
      <label>Acima de (km)<input data-minimo-km type="number" min="0" max="200" step="0.01" inputmode="decimal" value="${valor.acimaKm}"></label>
    </div>
  </fieldset>`;
}

function configurarMinimoEntregaAgendaUI(box) {
  const escolha = box.querySelector("[data-regra-minimo]");
  const campos = box.querySelector("[data-valores-minimo]");
  const valor = box.querySelector("[data-minimo-valor]");
  const km = box.querySelector("[data-minimo-km]");
  const obterModo = () =>
    escolha.type === "checkbox" ? (escolha.checked ? "proprio" : "nenhum") : escolha.value;
  const atualizar = (ativa = true) => {
    const mostrar = ativa && obterModo() === "proprio";
    campos.hidden = !mostrar;
    for (const campo of [valor, km]) {
      campo.disabled = !mostrar;
      campo.required = mostrar;
    }
  };
  escolha.onchange = () => atualizar();
  atualizar();
  return {
    atualizar,
    ler() {
      const modo = obterModo();
      if (modo === "padrao") return undefined;
      if (modo === "nenhum") return null;
      return { acimaKm: km.valueAsNumber, centavos: Math.round(valor.valueAsNumber * 100) };
    },
  };
}

function editarEntregaDataLojaUI(atual, base, aplicar) {
  const box = janelaProducaoOperacao("entrega-noite-loja", "Entrega da data");
  box.classList.add("controle-loja-ui");
  const padrao = tabelaPadraoEntregaUI();
  const faixasPadrao = base?.dia?.faixas || padrao.dia.faixas;
  box.innerHTML = `<form>
    <div class="loja-linha-ajuda"><label class="loja-check"><input type="checkbox" data-ativa> Ter entrega nesta noite</label>${botaoAjudaAgendaLojaUI("entrega")}</div>
    <div class="loja-entrega-config" data-config>
      <fieldset><legend>Distância ${botaoAjudaAgendaLojaUI("alcance")}</legend>
        <label>Alcance<select data-alcance><option value="padrao">Padrão da loja</option><option value="limite">Definir limite da data</option></select></label>
        <label data-limite-linha hidden>Até quantos km<input type="number" data-limite min="1" max="30" step="1" value="4"></label>
      </fieldset>
      <fieldset><legend>Preço do frete ${botaoAjudaAgendaLojaUI("frete")}</legend>
        <label>Como cobrar<select data-modo><option value="padrao">Tabela padrão</option><option value="acrescimo">Mesmo acréscimo em todas as faixas</option><option value="faixas">Valores fixos por faixa</option></select></label>
        <label data-mais hidden>Acréscimo por entrega (R$)<input type="number" data-valor min="0" max="1000" step="0.01"></label>
        <div data-fixas hidden><div data-faixas></div>
          <label data-excedente hidden>Valor por km acima da última faixa (R$)<input type="number" data-por-km min="0" max="1000" step="0.01"></label>
        </div>
      </fieldset>
      ${camposMinimoEntregaAgendaUI(atual?.minimo, base?.minimo ?? padrao.minimo, true)}
    </div>
    <button type="submit">Aplicar entrega</button>
  </form>`;
  const campo = (chave) => box.querySelector("[data-" + chave + "]");
  prepararAjudasAgendaLojaUI(box);
  const minimo = configurarMinimoEntregaAgendaUI(box);
  const ativa = campo("ativa"),
    modo = campo("modo"),
    alcance = campo("alcance"),
    limite = campo("limite");
  const ajustes = { ...atual?.faixas };
  ativa.checked = atual?.ativa !== false;
  alcance.value = atual?.limiteKm ? "limite" : "padrao";
  limite.value = atual?.limiteKm || 4;
  modo.value = atual?.modo || "padrao";
  campo("valor").value = (atual?.centavos || 0) / 100;
  campo("por-km").value = (atual?.porKm ?? base?.dia?.porKm ?? padrao.dia.porKm) / 100;
  campo("faixas").oninput = (e) => {
    const km = e.target.dataset.km;
    if (km)
      ajustes[km] = e.target.value === "" ? undefined : Math.round(Number(e.target.value) * 100);
  };
  const render = () => {
    const limitado = alcance.value === "limite";
    const fixo = modo.value === "faixas";
    const maximo = limitado ? Math.min(30, Math.max(1, Number(limite.value) || 1)) : 10;
    const limites = maximo === 1 ? [1] : Array.from({ length: maximo - 1 }, (_, i) => i + 2);
    campo("config").hidden = !ativa.checked;
    minimo.atualizar(ativa.checked);
    campo("limite-linha").hidden = !limitado;
    limite.required = ativa.checked && limitado;
    campo("mais").hidden = modo.value !== "acrescimo";
    campo("valor").required = ativa.checked && modo.value === "acrescimo";
    campo("fixas").hidden = !fixo;
    campo("excedente").hidden = limitado;
    campo("por-km").required = ativa.checked && fixo && !limitado;
    campo("faixas").innerHTML =
      ativa.checked && fixo ? camposFaixasEntregaUI(limites, ajustes, faixasPadrao) : "";
  };
  for (const input of [ativa, modo, alcance, limite]) input.onchange = render;
  box.querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    if (!ativa.checked) aplicar({ ativa: false });
    else {
      const regra = { ativa: true, modo: modo.value };
      const compraMinima = minimo.ler();
      if (compraMinima !== undefined) regra.minimo = compraMinima;
      if (alcance.value === "limite") regra.limiteKm = Number(limite.value);
      if (modo.value === "acrescimo")
        regra.centavos = Math.round(Number(campo("valor").value) * 100);
      if (modo.value === "faixas") {
        regra.faixas = lerFaixasEntregaUI(campo("faixas"));
        if (!regra.limiteKm) regra.porKm = Math.round(Number(campo("por-km").value) * 100);
      }
      aplicar(regra);
    }
    box.closest("dialog").close();
  };
  render();
}

async function abrirTabelaEntregaFinanceiroUI() {
  if (!financeiroLiberado) return;
  const box = janelaProducaoOperacao("entrega-padrao-loja", "Tabela padrão de entrega");
  box.classList.add("controle-loja-ui");
  box.textContent = "Carregando tabela…";
  const ref = db.collection("config").doc("loja");
  try {
    const atual = (await ref.get()).data()?.entregaPadrao || null;
    if (!box.isConnected) return;
    const padrao = tabelaPadraoEntregaUI();
    const dia = { ...padrao.dia, ...atual?.dia };
    const noite = { ...padrao.noite, ...atual?.noite };
    box.innerHTML = `<form>
      <fieldset><legend>Das 6h às 23h ${botaoAjudaAgendaLojaUI("freteDia")}</legend>
        <div data-dia>${camposFaixasEntregaUI([2, 3, 4, 5, 6, 7, 8, 9, 10], dia.faixas)}</div>
        <label class="loja-check"><input data-cortar-dia type="checkbox" ${dia.limiteKm === 10 ? "checked" : ""}> Limitar entregas a 10 km</label>
        <div data-longa>
          <label>Valor por km acima de 10 km (R$)<input type="number" data-por-km min="0" max="1000" step="0.01" value="${dia.porKm / 100}" required></label>
        </div>
        <label>Acréscimo em fim de semana ou feriado (R$)<input type="number" data-fim-semana min="0" max="1000" step="0.01" value="${(atual?.fimSemana ?? padrao.fimSemana) / 100}" required></label>
      </fieldset>
      <fieldset><legend>Das 23h às 6h ${botaoAjudaAgendaLojaUI("freteNoite")}</legend>
        <label>Limite noturno (km)<input type="number" data-limite min="1" max="30" step="1" value="${noite.limiteKm}" required></label>
        <div data-noite></div>
      </fieldset>
      ${camposMinimoEntregaAgendaUI(atual?.minimo === undefined ? padrao.minimo : atual.minimo, padrao.minimo)}
      <button type="submit">Salvar tabela padrão</button>
      <p data-status role="status"></p>
    </form>`;
    const campo = (chave) => box.querySelector("[data-" + chave + "]");
    prepararAjudasAgendaLojaUI(box);
    const minimo = configurarMinimoEntregaAgendaUI(box);
    const faixas = { ...noite.faixas };
    const render = () => {
      const max = campo("limite").valueAsNumber;
      if (!Number.isInteger(max) || max < 1 || max > 30) return;
      const limites = max === 1 ? [1] : Array.from({ length: max - 1 }, (_, i) => i + 2);
      campo("noite").innerHTML = camposFaixasEntregaUI(limites, faixas);
    };
    campo("noite").oninput = (e) => {
      if (e.target.dataset.km)
        faixas[e.target.dataset.km] =
          e.target.value === "" ? undefined : Math.round(e.target.valueAsNumber * 100);
    };
    campo("limite").onchange = render;
    campo("cortar-dia").onchange = () => {
      campo("longa").hidden = campo("cortar-dia").checked;
      campo("por-km").disabled = campo("cortar-dia").checked;
    };
    campo("cortar-dia").onchange();
    render();
    let anterior = atual;
    box.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      const botao = box.querySelector('button[type="submit"]');
      if (botao.disabled) return;
      const ler = (chave) => Math.round(campo(chave).valueAsNumber * 100);
      const entregaPadrao = {
        dia: {
          faixas: lerFaixasEntregaUI(campo("dia")),
          porKm: Number.isFinite(ler("por-km")) ? ler("por-km") : dia.porKm,
          ...(campo("cortar-dia").checked ? { limiteKm: 10 } : {}),
        },
        noite: {
          faixas: lerFaixasEntregaUI(campo("noite")),
          limiteKm: campo("limite").valueAsNumber,
        },
        fimSemana: ler("fim-semana"),
        minimo: minimo.ler(),
      };
      botao.disabled = true;
      try {
        await db.runTransaction(async (t) => {
          const doc = await t.get(ref);
          if (
            serializarOperacao(doc.data()?.entregaPadrao || null) !== serializarOperacao(anterior)
          )
            throw Error("A tabela mudou em outra tela. Reabra para conferir.");
          if (doc.exists) t.update(ref, { entregaPadrao });
          else t.set(ref, { entregaPadrao });
        });
        anterior = entregaPadrao;
        campo("status").textContent = "Tabela padrão salva.";
      } catch (erro) {
        campo("status").textContent = erro.message || "Não foi possível salvar a tabela.";
      } finally {
        botao.disabled = false;
      }
    };
  } catch {
    box.textContent = "Não foi possível carregar a tabela. Reabra para tentar novamente.";
  }
}
