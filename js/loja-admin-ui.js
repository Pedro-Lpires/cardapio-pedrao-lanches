function acaoControleGeralLojaUI(config, em = Date.now()) {
  return ["site", "mesa"].some((canal) => estadoCanalLojaUI(config, canal, em).aberta)
    ? "fechar"
    : "abrir";
}
function abrirAgendaLojaFinanceiroUI() {
  return abrirControleLojaUI(true);
}

function editarPrecosNoiteLojaUI(atuais, salvar, somenteItens = false) {
  const box = janelaProducaoOperacao("precos-noite-loja", "Preços da noite");
  box.classList.add("controle-loja-ui");
  const precos = { ...atuais };
  const mostrar = () => {
    box.innerHTML = `<div class="controle-loja-acoes"><button type="button" data-produtos>Itens</button><button type="button" data-entrega ${somenteItens ? "hidden" : ""}>Taxa de entrega</button></div>
      <p>Itens: ${precos.produtos ? "ajuste definido" : "seguir a regra anterior"}.${somenteItens ? "" : " Entrega: " + (precos.entrega ? "ajuste definido." : "seguir a regra anterior.")}</p>
      <div data-editor></div><button type="button" data-concluir>Aplicar à programação</button>`;
    box.querySelector("[data-concluir]").onclick = () => {
      const formulario = box.querySelector("[data-editor] form");
      if (formulario?.dataset.alterado) {
        if (!formulario.reportValidity()) return;
        formulario.requestSubmit();
      }
      salvar(precos);
      box.closest("dialog").close();
    };
    const editor = box.querySelector("[data-editor]");
    const textoAjuste = "Acréscimo (R$)";
    const lerCentavos = (campo) => Math.round(Number(campo.value) * 100);
    box.querySelector("[data-produtos]").onclick = async () => {
      editor.textContent = "Carregando itens…";
      try {
        const snap = await db.collection("produtos").where("ativo", "==", true).get();
        if (!editor.isConnected) return;
        const lista = snap.docs.map((d) => ({ id: d.id, nome: d.data().nome }));
        lista.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
        const atual = precos.produtos || {};
        editor.innerHTML = `<form><label>Aplicar em<select data-alvo><option value="todos">Todos os itens</option><optgroup label="Por categoria"><option value="cat:lanches">Todos os lanches</option><option value="cat:combos">Todos os combos</option><option value="cat:batatas">Todas as batatas</option><option value="cat:bebidas">Todas as bebidas</option></optgroup><optgroup label="Item único">${lista.map(({ id, nome }) => `<option value="item:${escaparOperacao(id)}">${escaparOperacao(nome)}</option>`).join("")}</optgroup></select></label>
          <label>${textoAjuste}<input data-valor type="number" min="0" max="1000" step="0.01" required></label>
          <button type="submit">Guardar preço</button><button type="button" data-limpar>Remover ajustes de itens</button></form>
          <p>${(atual.itens || []).length} item(ns) com preço específico. O valor específico prevalece sobre o ajuste geral.</p>`;
        const alvo = editor.querySelector("[data-alvo]");
        const valor = editor.querySelector("[data-valor]");
        alvo.value = atual.categoria ? "cat:" + atual.categoria : "todos";
        alvo.onchange = () => {
          const item = atual.itens?.find((i) => "item:" + i.id === alvo.value);
          const n = alvo.value.startsWith("item:") ? item?.centavos : atual.centavos;
          valor.value = Number.isSafeInteger(n) ? n / 100 : "";
        };
        alvo.onchange();
        const formulario = editor.querySelector("form");
        valor.oninput = () => (formulario.dataset.alterado = "true");
        formulario.onsubmit = (e) => {
          e.preventDefault();
          const centavos = lerCentavos(valor);
          if (alvo.value.startsWith("item:")) {
            const id = alvo.value.slice(5);
            const itens = (atual.itens || []).filter((i) => i.id !== id);
            itens.push({ id, centavos });
            precos.produtos = { ...atual, itens };
          } else
            precos.produtos = {
              ...atual,
              centavos,
              categoria: alvo.value.startsWith("cat:") ? alvo.value.slice(4) : "",
            };
          mostrar();
        };
        editor.querySelector("[data-limpar]").onclick = () => {
          delete precos.produtos;
          mostrar();
        };
      } catch {
        editor.textContent = "Não foi possível buscar os itens. Tente novamente.";
      }
    };
    box.querySelector("[data-entrega]").onclick = () => {
      const atual = precos.entrega || {};
      editor.innerHTML = `<p>Valores de dia: R$ 6 até 2 km, R$ 7 até 3 km, R$ 8 até 4 km, R$ 10 até 5 km, R$ 11 até 6 km, R$ 13 até 7 km, R$ 14 até 8 km, R$ 15 até 9 km e R$ 16 até 10 km. Acima disso, R$ 2/km.</p>
        <p>Fins de semana e feriados somam R$ 1 de dia. Das 23h às 6h, a tabela muda para R$ 10, R$ 12 e R$ 15, com limite de 4 km. O acréscimo vale também nessa tabela. Substituir uma faixa vale para o preço-base de dia.</p>
        <form><label>Aplicar em<select data-alvo><option value="todos">Aumentar todas as taxas</option>${[2, 3, 4, 5, 6, 7, 8, 9, 10].map((km) => `<option value="${km}">Definir base até ${km} km</option>`).join("")}</select></label>
        <label><span data-rotulo>${textoAjuste}</span><input data-valor type="number" min="0" max="1000" step="0.01" required></label>
        <button type="submit">Guardar taxa</button><button type="button" data-limpar>Remover ajustes de entrega</button></form>`;
      const alvo = editor.querySelector("[data-alvo]");
      const valor = editor.querySelector("[data-valor]");
      alvo.onchange = () => {
        const geral = alvo.value === "todos";
        editor.querySelector("[data-rotulo]").textContent = geral ? textoAjuste : "Preço-base (R$)";
        const n = geral ? atual.centavos : atual.faixas?.[alvo.value];
        valor.value = Number.isSafeInteger(n) ? n / 100 : "";
      };
      alvo.onchange();
      const formulario = editor.querySelector("form");
      valor.oninput = () => (formulario.dataset.alterado = "true");
      formulario.onsubmit = (e) => {
        e.preventDefault();
        const centavos = lerCentavos(valor);
        precos.entrega =
          alvo.value === "todos"
            ? { ...atual, centavos }
            : { ...atual, faixas: { ...atual.faixas, [alvo.value]: centavos } };
        mostrar();
      };
      editor.querySelector("[data-limpar]").onclick = () => {
        delete precos.entrega;
        mostrar();
      };
    };
  };
  mostrar();
}
async function abrirTiposPedidoLojaUI() {
  const box = telaSuporteAdmin("tipos-pedido-loja-ui", "Tipos disponíveis no site");
  box.classList.add("controle-loja-ui");
  box.textContent = "Carregando…";
  try {
    const ref = db.collection("config").doc("loja");
    const config = (await ref.get()).data() || {};
    if (!box.isConnected) return;
    box.innerHTML =
      '<p>Marque os tipos que o cliente pode escolher no site. Desmarcar não cancela pedidos existentes nem fecha o QR das mesas ou o atendimento dos funcionários.</p><form><fieldset><legend>Tipos abertos</legend><div data-tipos></div></fieldset><button type="submit">Salvar tipos disponíveis</button></form><p data-status role="status" aria-live="polite"></p>';
    const tipos = [
      ["entrega", "Entrega"],
      ["retirada", "Retirada"],
      ["local", "Consumir no local"],
    ];
    box.querySelector("[data-tipos]").innerHTML = tipos
      .map(
        ([chave, nome]) =>
          `<label class="loja-check loja-tipo-opcao"><input type="checkbox" data-tipo="${chave}" ${config.tiposPedido?.[chave] !== false ? "checked" : ""}>${nome}</label>`,
      )
      .join("");
    box.querySelector("form").onsubmit = async (evento) => {
      evento.preventDefault();
      const botao = box.querySelector('button[type="submit"]');
      const status = box.querySelector("[data-status]");
      botao.disabled = true;
      status.textContent = "Salvando…";
      const tiposPedido = Object.fromEntries(
        tipos.map(([chave]) => [chave, box.querySelector(`[data-tipo="${chave}"]`).checked]),
      );
      try {
        await ref.set({ tiposPedido }, { merge: true });
        status.textContent = Object.values(tiposPedido).some(Boolean)
          ? "Tipos disponíveis atualizados no site."
          : "Todos os tipos foram desativados no site. O QR das mesas mantém seu funcionamento.";
      } catch (erro) {
        status.textContent = "Não foi possível salvar. Tente novamente.";
      } finally {
        botao.disabled = false;
      }
    };
  } catch (erro) {
    box.textContent =
      "Não foi possível carregar os tipos de pedido. Reabra esta janela para tentar novamente.";
  }
}
async function abrirControleLojaUI(programacao = false) {
  if (programacao && (typeof financeiroLiberado === "undefined" || !financeiroLiberado)) return;
  const box = programacao
    ? janelaProducaoOperacao("agenda-loja-financeiro", "Agenda da loja")
    : telaSuporteAdmin("controle-loja-ui", "Funcionamento da loja");
  box.classList.add("controle-loja-ui");
  box.textContent = "Conferindo a loja…";
  try {
    const ref = db.collection("config").doc("loja");
    let config = (await ref.get()).data() || {};
    if (!box.isConnected) return;
    box.innerHTML =
      '<div data-estado></div><div class="controle-loja-acoes"><button data-acao="alternar">Fechar tudo</button><button data-acao="site">Fechar só site delivery</button><button data-acao="programado">Usar horários programados</button></div><p>O site delivery inclui entrega, retirada e consumo no local pedidos pelo index. O autoatendimento é o pedido pelo QR da mesa. Fechar não encerra comandas existentes nem impede o funcionário de atendê-las.</p><p>Uma escolha manual permanece até você mudar ou voltar aos horários programados. A virada dos relatórios é às 10h, independente da abertura.</p><form><fieldset><legend>Horários da semana</legend><p>Horário da noite que começa no dia indicado. Ex.: segunda 18:00–01:00 termina na terça.</p><div data-semana></div></fieldset><fieldset><legend>Data especial / feriado</legend><label>Nome da data (opcional)<input type="text" data-nome maxlength="80" placeholder="Ex.: Natal, Ano-Novo"></label><label>Noite que começa em<input type="date" data-data></label><p>O fechamento após a meia-noite acontece na manhã seguinte. Cadastre cada data separadamente.</p><label class="loja-check"><input type="checkbox" data-folga>Não abrir nessa noite</label><div class="loja-horas"><label>Abre<input type="time" data-abre value="18:00"></label><label>Fecha<input type="time" data-fecha value="03:00"></label></div><button type="button" data-adicionar>Adicionar / substituir data</button><div data-excecoes></div></fieldset><button type="submit">Salvar horários</button><p>Salvar guarda a programação. Para ela comandar a loja, escolha “Usar horários programados”.</p></form><p data-status role="status" aria-live="polite"></p>';
    const status = box.querySelector("[data-status]");
    let excecoes = { ...(config.excecoes || {}) };
    let feriadosAgenda = { ...(config.feriados || {}) };
    let precosData = {};
    let cardapioData = null;
    let entregaData = null;
    let visoes;
    const mostrarEstado = () => {
      const geral = box.querySelector('[data-acao="alternar"]');
      if (geral)
        geral.textContent =
          acaoControleGeralLojaUI(config) === "fechar" ? "Fechar tudo" : "Abrir tudo";
      const site = box.querySelector('[data-acao="site"]');
      if (site)
        site.textContent = estadoCanalLojaUI(config, "site").aberta
          ? "Fechar só site delivery"
          : "Abrir site delivery";
      box.querySelector("[data-estado]").innerHTML = [
        ["site", "Site delivery"],
        ["mesa", "Autoatendimento"],
      ]
        .map(([canal, nome]) => {
          const estado = estadoCanalLojaUI(config, canal);
          return `<p><strong>${nome}: ${estado.aberta ? "aberto" : "fechado"}</strong><small>${estado.modo === "manual" ? "Controle manual" : "Horário programado"}</small></p>`;
        })
        .join("");
    };
    const salvar = async (patch) => {
      box.querySelectorAll("button").forEach((b) => (b.disabled = true));
      status.textContent = "Salvando…";
      try {
        await ref.set(patch, { merge: true });
        config = (await ref.get()).data() || {};
        mostrarEstado();
        status.textContent = "Configuração salva.";
      } finally {
        box.querySelectorAll("button").forEach((b) => (b.disabled = false));
      }
    };
    box.querySelectorAll("[data-acao]").forEach((b) => {
      if (programacao && b.dataset.acao !== "programado") {
        b.remove();
        return;
      }
      b.type = "button";
      b.onclick = async () => {
        const patches = {
          abrir: { aberta: true, canais: { site: true, mesa: true } },
          fechar: { aberta: false, canais: { site: false, mesa: false } },
          site: { aberta: true, canais: { site: false, mesa: true } },
          reabrirSite: { canais: { ...(config.canais || {}), site: true } },
          programado: { canais: { site: null, mesa: null } },
        };
        try {
          const acao =
            b.dataset.acao === "alternar"
              ? acaoControleGeralLojaUI(config)
              : b.dataset.acao === "site" && !estadoCanalLojaUI(config, "site").aberta
                ? "reabrirSite"
                : b.dataset.acao;
          await salvar(patches[acao]);
        } catch (e) {
          status.textContent = "Não foi possível salvar: " + e.message;
        }
      };
    });
    if (!programacao) {
      box.querySelector("form").remove();
      const atalho = document.createElement("button");
      atalho.type = "button";
      atalho.textContent = "Programar";
      atalho.onclick = () => abrirFinanceiroAdmin(true);
      box.append(atalho);
      mostrarEstado();
      return;
    }
    const areaEspecial = box.querySelector("fieldset:last-of-type");
    if (typeof areaEspecial.insertAdjacentHTML === "function")
      areaEspecial.parentElement.insertAdjacentHTML(
        "afterbegin",
        '<div class="loja-visoes" role="group" aria-label="Visões da agenda"><button type="button" data-visao-agenda="semana">Semana</button><button type="button" data-visao-agenda="mes">Mês</button><button type="button" data-visao-agenda="ano">Ano</button><button type="button" data-visao-agenda="data">Data especial</button></div><div class="loja-calendario" data-calendario hidden></div>',
      );
    if (typeof areaEspecial.insertAdjacentHTML === "function")
      areaEspecial.insertAdjacentHTML(
        "afterbegin",
        '<div class="controle-loja-acoes"><button type="button" data-feriados>Todos os feriados</button><button type="button" data-exclusivo>Data exclusiva</button></div>',
      );
    if (typeof areaEspecial.insertAdjacentHTML === "function")
      areaEspecial.insertAdjacentHTML(
        "beforeend",
        '<div class="loja-dia"><label class="loja-check"><input type="checkbox" data-feriado>Esta data é um feriado</label><label class="loja-check"><input type="checkbox" data-herdar-horario>Usar horário padrão dos feriados</label><div class="loja-config-data"><button type="button" data-precos-data>Preços desta data</button><button type="button" data-cardapio-data>Cardápio da data</button><button type="button" data-entrega-data>Entrega da data</button></div><small data-resumo-data></small></div>',
      );
    areaEspecial.append(
      box.querySelector("[data-adicionar]"),
      box.querySelector("[data-excecoes]"),
    );
    box.querySelector("[data-feriados]").onclick = () => {
      const editor = janelaProducaoOperacao("config-feriados-loja", "Todos os feriados");
      editor.classList.add("controle-loja-ui");
      const h = feriadosAgenda.horario || { ativo: true, abre: "18:00", fecha: "04:00" };
      editor.innerHTML = `<p>Vale para as datas marcadas como feriado na agenda. Um ajuste exclusivo da data tem prioridade.</p>
        <div class="controle-loja-acoes"><button type="button" data-editar-horario>Horários</button><button type="button" data-editar-precos>Preços</button></div>
        <form hidden><div class="loja-horas"><label>Abre<input data-inicio type="time" value="${escaparOperacao(h.abre)}" required></label><label>Fecha<input data-fim type="time" value="${escaparOperacao(h.fecha)}" required></label></div><button type="submit">Aplicar horário</button></form><p data-dica role="status"></p>`;
      const form = editor.querySelector("form");
      const dica = editor.querySelector("[data-dica]");
      editor.querySelector("[data-editar-horario]").onclick = () => {
        form.hidden = false;
      };
      editor.querySelector("[data-editar-precos]").onclick = () =>
        editarPrecosNoiteLojaUI(feriadosAgenda.precos, (precos) => {
          feriadosAgenda.precos = precos;
          dica.textContent = "Preços guardados. Salve a programação na Agenda da loja.";
        });
      form.onsubmit = (e) => {
        e.preventDefault();
        feriadosAgenda.horario = {
          ativo: true,
          abre: form.querySelector("[data-inicio]").value,
          fecha: form.querySelector("[data-fim]").value,
        };
        dica.textContent = "Horário guardado. Salve a programação na Agenda da loja.";
      };
    };
    box.querySelector("[data-exclusivo]").onclick = () => box.querySelector("[data-data]").focus();
    const campoFeriado = box.querySelector("[data-feriado]");
    const campoHerdarHorario = box.querySelector("[data-herdar-horario]");
    campoFeriado.onchange = () => {
      campoHerdarHorario.checked = campoFeriado.checked;
      campoHerdarHorario.disabled = !campoFeriado.checked;
    };
    campoFeriado.onchange();
    const resumoData = () => {
      box.querySelector("[data-resumo-data]").textContent = [
        cardapioData ? cardapioData.length + " item(ns) selecionado(s)" : "Cardápio completo",
        entregaData?.ativa === false
          ? "Sem entrega"
          : entregaData?.limiteKm
            ? "Entrega até " + entregaData.limiteKm + " km"
            : "Alcance padrão",
        entregaData?.modo === "faixas"
          ? "Valores por faixa"
          : entregaData?.modo === "acrescimo"
            ? "Acréscimo na entrega"
            : "",
      ]
        .filter(Boolean)
        .join(" · ");
    };
    box.querySelector("[data-precos-data]").onclick = () =>
      editarPrecosNoiteLojaUI(
        precosData,
        (precos) => {
          precosData = precos;
          status.textContent =
            "Preços guardados. Adicione ou substitua a data e salve a programação.";
        },
        true,
      );
    box.querySelector("[data-cardapio-data]").onclick = () =>
      editarCardapioDataLojaUI(cardapioData, (cardapio) => {
        cardapioData = cardapio;
        resumoData();
        status.textContent =
          "Cardápio guardado. Adicione ou substitua a data e salve a programação.";
      });
    box.querySelector("[data-entrega-data]").onclick = () =>
      editarEntregaDataLojaUI(entregaData, config.entregaPadrao, (entrega) => {
        entregaData = entrega;
        resumoData();
        status.textContent =
          "Entrega guardada. Adicione ou substitua a data e salve a programação.";
      });
    resumoData();
    const semana = config.horarios || horariosPadraoLojaUI();
    box.querySelector("[data-semana]").innerHTML = [
      "Domingo",
      "Segunda",
      "Terça",
      "Quarta",
      "Quinta",
      "Sexta",
      "Sábado",
    ]
      .map((nome, i) => {
        const h = semana[i] || {};
        return `<div class="loja-dia" data-dia="${i}"><label class="loja-check"><input type="checkbox" data-ativo ${h.ativo ? "checked" : ""}>${nome}</label><div class="loja-horas"><label>Abre<input aria-label="Abre ${nome}" type="time" data-abre value="${escaparOperacao(h.abre || "18:00")}" required></label><label>Fecha<input aria-label="Fecha ${nome}" type="time" data-fecha value="${escaparOperacao(h.fecha || "01:00")}" required></label></div></div>`;
      })
      .join("");
    const editarData = (data) => {
      const regra = excecoes[data];
      const horario = horarioDiaLojaUI({ ...config, excecoes, feriados: feriadosAgenda }, data);
      box.querySelector("[data-data]").value = data;
      box.querySelector("[data-nome]").value = regra?.nome || "";
      box.querySelector("[data-folga]").checked = regra?.ativo === false;
      campoFeriado.checked = regra?.feriado === true;
      campoFeriado.onchange();
      campoHerdarHorario.checked = regra?.herdarHorario === true;
      precosData = { ...regra?.precos };
      cardapioData = regra?.cardapio || null;
      entregaData = regra?.entrega || null;
      box.querySelector("fieldset:last-of-type [data-abre]").value =
        regra?.abre || horario?.abre || "18:00";
      box.querySelector("fieldset:last-of-type [data-fecha]").value =
        regra?.fecha || horario?.fecha || "01:00";
      resumoData();
      box.querySelector("[data-data]").focus();
      status.textContent = regra ? "Edite a data, adicione à agenda e salve os horários." : "";
    };
    box.querySelector("[data-data]").onchange = (e) => {
      if (excecoes[e.target.value]) editarData(e.target.value);
    };
    const mostrarExcecoes = () => {
      const area = box.querySelector("[data-excecoes]");
      area.replaceChildren();
      const titulo = document.createElement("h3");
      titulo.textContent = "Datas especiais programadas";
      area.append(titulo);
      if (!Object.keys(excecoes).length) {
        const vazio = document.createElement("p");
        vazio.textContent = "Nenhuma data especial cadastrada.";
        area.append(vazio);
      }
      for (const [data, regra] of Object.entries(excecoes).sort()) {
        const linha = document.createElement("div");
        linha.className = "loja-excecao";
        const texto = document.createElement("div");
        const nome = document.createElement("strong");
        nome.textContent = (regra.nome || "Data especial") + (regra.feriado ? " · Feriado" : "");
        const horario = document.createElement("p");
        const h = horarioDiaLojaUI({ ...config, excecoes, feriados: feriadosAgenda }, data);
        const intervalo = intervaloLojaUI(data, h);
        horario.textContent = `${data.split("-").reverse().join("/")} · ${h?.ativo ? h.abre + " até " + h.fecha + (intervalo && dataLojaUI(intervalo.fim) !== data ? " de " + dataLojaUI(intervalo.fim).split("-").reverse().join("/") : "") : "Não abrir nessa noite"}${regra.precos ? " · Preços próprios" : ""}${regra.cardapio ? " · " + regra.cardapio.length + " itens" : ""}${regra.entrega?.ativa === false ? " · Sem entrega" : regra.entrega?.limiteKm ? " · Entrega até " + regra.entrega.limiteKm + " km" : ""}`;
        const selo = document.createElement("small");
        const salva =
          serializarOperacao(config.excecoes?.[data] || null) === serializarOperacao(regra);
        selo.textContent = salva ? "✓ Programada" : "Alteração ainda não salva";
        selo.className = salva ? "loja-agenda-salva" : "loja-agenda-pendente";
        texto.append(nome, horario, selo);
        if (data < dataLojaUI(Date.now()) && (!intervalo || Date.now() >= intervalo.fim)) {
          const passada = document.createElement("small");
          passada.textContent = "Data passada";
          texto.append(passada);
        }
        const acoes = document.createElement("div");
        acoes.className = "loja-agenda-acoes";
        const editar = document.createElement("button");
        editar.type = "button";
        editar.textContent = "Editar";
        editar.onclick = () => editarData(data);
        const remover = document.createElement("button");
        remover.type = "button";
        remover.textContent = "Remover";
        remover.onclick = () => {
          delete excecoes[data];
          mostrarExcecoes();
          status.textContent = "Salve os horários para aplicar a remoção.";
        };
        acoes.append(editar, remover);
        linha.append(texto, acoes);
        area.append(linha);
      }
      visoes?.desenhar();
    };
    box.querySelector("[data-adicionar]").onclick = () => {
      const data = box.querySelector("[data-data]").value;
      if (!data) {
        status.textContent = "Escolha a data especial.";
        return;
      }
      const regra = {
        nome: box.querySelector("[data-nome]").value.trim(),
        ativo: !box.querySelector("[data-folga]").checked,
        abre: box.querySelector("fieldset:last-of-type [data-abre]").value,
        fecha: box.querySelector("fieldset:last-of-type [data-fecha]").value,
      };
      if (campoFeriado.checked) regra.feriado = true;
      if (regra.feriado && regra.ativo && campoHerdarHorario.checked) regra.herdarHorario = true;
      if (Object.keys(precosData).length) regra.precos = precosData;
      if (cardapioData) regra.cardapio = cardapioData;
      if (entregaData) regra.entrega = entregaData;
      if (regra.ativo && !intervaloLojaUI(data, regra)) {
        status.textContent = "Informe abertura e fechamento.";
        return;
      }
      excecoes[data] = regra;
      mostrarExcecoes();
      box.querySelector("[data-data]").value = "";
      box.querySelector("[data-nome]").value = "";
      campoFeriado.checked = false;
      campoFeriado.onchange();
      box.querySelector("[data-folga]").checked = false;
      precosData = {};
      cardapioData = null;
      entregaData = null;
      resumoData();
      status.textContent = "Data adicionada. Salve os horários para aplicar.";
    };
    box.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      try {
        const horarios = [...box.querySelectorAll("[data-dia]")].map((linha) => ({
          ativo: linha.querySelector("[data-ativo]").checked,
          abre: linha.querySelector("[data-abre]").value,
          fecha: linha.querySelector("[data-fecha]").value,
        }));
        // Substitui o mapa, inclusive para remover datas antigas; preserva o controle dos canais.
        await db.runTransaction(async (t) => {
          const doc = await t.get(ref);
          if (
            serializarOperacao(doc.data()?.excecoes || {}) !==
              serializarOperacao(config.excecoes || {}) ||
            serializarOperacao(doc.data()?.horarios || []) !==
              serializarOperacao(config.horarios || []) ||
            serializarOperacao(doc.data()?.feriados || {}) !==
              serializarOperacao(config.feriados || {})
          )
            throw Error("A agenda mudou em outra tela. Feche e abra novamente para conferir.");
          t.set(ref, {
            ...(doc.data() || {}),
            horarios,
            excecoes,
            ...(Object.keys(feriadosAgenda).length ? { feriados: feriadosAgenda } : {}),
          });
        });
        config = (await ref.get()).data() || {};
        mostrarEstado();
        mostrarExcecoes();
        status.textContent = "Programação salva.";
      } catch (erro) {
        status.textContent = erro.message;
      }
    };
    mostrarEstado();
    mostrarExcecoes();
    if (typeof montarVisoesAgendaLojaUI === "function")
      visoes = montarVisoesAgendaLojaUI(box, () => excecoes, editarData);
  } catch (e) {
    box.textContent = "Não foi possível abrir o controle da loja: " + e.message;
  }
}
