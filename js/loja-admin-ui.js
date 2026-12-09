function acaoControleGeralLojaUI(config, em = Date.now()) {
  return ["site", "mesa"].some((canal) => estadoCanalLojaUI(config, canal, em).aberta)
    ? "fechar"
    : "abrir";
}
function abrirAgendaLojaFinanceiroUI() {
  return abrirControleLojaUI(true);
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
      mostrarEstado();
      return;
    }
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
        nome.textContent = regra.nome || "Data especial";
        const horario = document.createElement("p");
        const intervalo = intervaloLojaUI(data, regra);
        horario.textContent = `${data.split("-").reverse().join("/")} · ${regra.ativo ? regra.abre + " até " + regra.fecha + (intervalo && dataLojaUI(intervalo.fim) !== data ? " de " + dataLojaUI(intervalo.fim).split("-").reverse().join("/") : "") : "Não abrir nessa noite"}`;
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
        editar.onclick = () => {
          box.querySelector("[data-data]").value = data;
          box.querySelector("[data-nome]").value = regra.nome || "";
          box.querySelector("[data-folga]").checked = !regra.ativo;
          box.querySelector("fieldset:last-of-type [data-abre]").value = regra.abre || "18:00";
          box.querySelector("fieldset:last-of-type [data-fecha]").value = regra.fecha || "01:00";
          box.querySelector("[data-data]").focus();
          status.textContent = "Edite a data, adicione à agenda e salve os horários.";
        };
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
      if (regra.ativo && !intervaloLojaUI(data, regra)) {
        status.textContent = "Informe abertura e fechamento.";
        return;
      }
      excecoes[data] = regra;
      mostrarExcecoes();
      box.querySelector("[data-data]").value = "";
      box.querySelector("[data-nome]").value = "";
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
              serializarOperacao(config.horarios || [])
          )
            throw Error("A agenda mudou em outra tela. Feche e abra novamente para conferir.");
          t.set(ref, { ...(doc.data() || {}), horarios, excecoes });
        });
        config = (await ref.get()).data() || {};
        mostrarEstado();
        mostrarExcecoes();
        status.textContent = "Horários salvos. O modo de cada canal foi mantido.";
      } catch (erro) {
        status.textContent = erro.message;
      }
    };
    mostrarEstado();
    mostrarExcecoes();
  } catch (e) {
    box.textContent = "Não foi possível abrir o controle da loja: " + e.message;
  }
}
