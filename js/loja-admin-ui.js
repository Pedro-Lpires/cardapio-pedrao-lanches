function acaoControleGeralLojaUI(config, em = Date.now()) {
  return ["site", "mesa"].some((canal) => estadoCanalLojaUI(config, canal, em).aberta)
    ? "fechar"
    : "abrir";
}
function abrirAgendaLojaFinanceiroUI() {
  return abrirControleLojaUI(true);
}

const ajudasAgendaLojaUI = {
  funcionamento: [
    "Funcionamento da loja",
    "Fechar tudo pausa o site e o QR das mesas. Fechar só o site mantém o QR disponível. O atendimento e as comandas abertas continuam funcionando. Usar horários programados devolve o controle à agenda.",
  ],
  visoes: [
    "Visões da agenda",
    "Data exclusiva programa uma noite. Todos os feriados guarda as regras gerais. Semana define os horários que se repetem. Mês e Ano ajudam a encontrar uma data.",
  ],
  semana: [
    "Horários da semana",
    "Cada dia define a noite que começa nele. Se segunda abre às 18h e fecha às 2h, ela fecha às 2h de terça.",
  ],
  horario: [
    "Horário da noite",
    "A data escolhida é o dia em que o turno começa. Se abrir no dia 1 às 18h e fechar às 2h, o fechamento será na madrugada do dia 2. Digite quatro números no formato de 24 horas, como 1800 ou 0200.",
  ],
  folga: [
    "Fechar o turno desta data",
    "Se marcar dia 1, cancela o turno que começaria no dia 1, inclusive a parte dele que iria até a madrugada do dia 2. A madrugada do dia 1 segue o turno que começou no dia anterior. A noite do dia 2 segue a programação dela.",
  ],
  feriado: [
    "Marcar como feriado",
    "Inclui a data nas regras gerais de feriados. Para manter um horário exclusivo, preencha Abre e Fecha nesta data. Para seguir o padrão, marque Usar horário padrão dos feriados.",
  ],
  herdar: [
    "Usar horário padrão dos feriados",
    "Aplica o horário salvo em Horário padrão dos feriados. Dá para definir ou editar pelo botão logo abaixo.",
  ],
  feriados: [
    "Horário padrão dos feriados",
    "Defina a abertura e o fechamento para as datas programadas para seguir esse padrão. Nesta aba você também ajusta os preços e o frete gerais dos feriados.",
  ],
  data: [
    "Programação da data",
    "Preços altera os valores, Cardápio seleciona os itens e Entrega define distância, frete e compra mínima. Use Adicionar data para colocar a noite na agenda e depois Salvar programação.",
  ],
  salvar: [
    "Salvar programação",
    "Guarda os horários da semana e as datas adicionadas à agenda. Use horários programados para aplicar a abertura automática do site e do QR.",
  ],
  cardapio: [
    "Cardápio da data",
    "Cardápio completo segue as opções normais. Em Só itens selecionados, marque quais carnes de cada lanche ou combo serão servidas durante o turno.",
  ],
  precos: [
    "Ajustar preços",
    "Escolha todos os itens, uma categoria ou um item. Na data exclusiva, cada carne pode ter seu próprio acréscimo, que tem prioridade sobre o ajuste do item, da categoria ou do cardápio.",
  ],
  remover: [
    "Editar ou remover ajustes",
    "Editar abre o valor de um ajuste salvo. Remover apaga só aquela linha. Remover todos limpa os ajustes de itens desta regra depois da confirmação.",
  ],
  entrega: [
    "Entrega da data",
    "Permita ou desligue a entrega só nesse turno. Distância limita a área atendida. Preços controla o frete. Compra mínima define quanto o cliente precisa ter em itens para pedir entrega.",
  ],
  alcance: [
    "Distância de entrega",
    "O limite é conferido pelo percurso. Uma compra acima do mínimo só pode ser entregue dentro da área que você definiu.",
  ],
  frete: [
    "Preço do frete",
    "Tabela padrão segue a tarifa normal. Um acréscimo soma o mesmo valor em cada faixa. Valores fixos cobram o preço que você digitou para cada faixa durante toda a noite.",
  ],
  freteFeriado: [
    "Frete dos feriados",
    "Aumentar todas as taxas soma o valor à tabela diurna e à noturna. Definir uma faixa troca o preço-base diurno daquela faixa. Consulte os limites e as tarifas atuais em Tabela padrão de entrega.",
  ],
  compra: [
    "Compra mínima",
    "Conta o subtotal dos itens antes de cupom e fidelidade, sem o frete. Use 0 km para exigir em todas as entregas. Se preencher 4 km, só passa a exigir acima de 4 km.",
  ],
  freteDia: [
    "Tabela diurna",
    "As faixas valem das 6h às 23h. Se permitir entrega acima de 10 km, o valor por km incide sobre a distância inteira. O acréscimo de fim de semana ou feriado é cobrado uma vez.",
  ],
  freteNoite: [
    "Tabela noturna",
    "Das 23h às 6h, valem estas faixas e este limite. Uma data especial pode ter alcance e frete próprios.",
  ],
};

function botaoAjudaAgendaLojaUI(chave) {
  return `<button type="button" class="loja-ajuda" data-loja-ajuda="${chave}" aria-label="Ajuda sobre ${ajudasAgendaLojaUI[chave][0]}">?</button>`;
}

function prepararAjudasAgendaLojaUI(box) {
  box.onclick = (evento) => {
    const botao = evento.target.closest("[data-loja-ajuda]");
    const ajuda = botao && ajudasAgendaLojaUI[botao.dataset.lojaAjuda];
    if (!ajuda) return;
    const [titulo, texto] = ajuda;
    const corpo = document.createElement("div");
    corpo.className = "controle-loja-ui loja-ajuda-corpo";
    const p = document.createElement("p");
    p.textContent = texto;
    corpo.append(p);
    document.body.append(corpo);
    const janela = abrirJanelaElementoUI(corpo, titulo);
    janela.addEventListener(
      "close",
      () => {
        corpo.remove();
        if (botao.isConnected) botao.focus();
      },
      { once: true },
    );
  };
}

function campoHoraAgendaLojaUI(rotulo, valor, atributo, obrigatorio = true) {
  return `<label>${rotulo}<input type="text" ${atributo} data-hora-agenda
    inputmode="numeric" autocomplete="off" maxlength="5" placeholder="HH:MM"
    pattern="([01][0-9]|2[0-3]):[0-5][0-9]" value="${escaparOperacao(valor)}" ${obrigatorio ? "required" : ""}></label>`;
}

function prepararHorasAgendaLojaUI(box) {
  box.querySelectorAll("[data-hora-agenda]").forEach((campo) => {
    campo.addEventListener("input", () => {
      const n = campo.value.replace(/\D/g, "").slice(0, 4);
      campo.value = n.length > 2 ? n.slice(0, 2) + ":" + n.slice(2) : n;
    });
    campo.addEventListener("blur", () => {
      const n = campo.value.replace(/\D/g, "");
      if (n.length === 3) campo.value = "0" + n[0] + ":" + n.slice(1);
      else if (/^\d{1,2}$/.test(n)) campo.value = n.padStart(2, "0") + ":00";
    });
  });
}

function editarPrecosNoiteLojaUI(atuais, salvar, somenteItens = false, cardapio = null) {
  const box = janelaProducaoOperacao("precos-noite-loja", "Preços da noite");
  box.classList.add("controle-loja-ui");
  const precos = { ...atuais };
  if (precos.produtos) precos.produtos = { ...precos.produtos };
  const selecionados = Array.isArray(cardapio) ? new Set(cardapio.map(idItemAgendaLojaUI)) : null;
  prepararAjudasAgendaLojaUI(box);
  const janela = box.closest("dialog");
  janela.addEventListener("cancel", (evento) => {
    if (janela.dataset.salvandoPrecos) evento.preventDefault();
  });
  const mostrar = () => {
    box.innerHTML = `<div class="controle-loja-acoes" ${somenteItens ? "hidden" : ""}><button type="button" data-produtos>Itens</button><button type="button" data-entrega>Taxa de entrega</button></div>
      <div data-editor></div><button type="button" data-concluir>${somenteItens ? "Aplicar à programação" : "Salvar preços e frete"}</button>
      <p data-retorno-precos role="status"></p>`;
    const concluir = box.querySelector("[data-concluir]");
    concluir.onclick = async () => {
      if (concluir.disabled) return;
      const formulario = box.querySelector("[data-editor] form");
      if (formulario?.dataset.alterado) {
        if (!formulario.reportValidity()) return;
        formulario.requestSubmit();
      }
      const retorno = box.querySelector("[data-retorno-precos]");
      const controles = [...janela.querySelectorAll("button:not(:disabled)")];
      controles.forEach((botao) => (botao.disabled = true));
      janela.dataset.salvandoPrecos = "sim";
      retorno.textContent = "Salvando…";
      try {
        await salvar(precos);
        janela.close();
      } catch (erro) {
        retorno.textContent = erro.message || "Não foi possível salvar os preços.";
      } finally {
        delete janela.dataset.salvandoPrecos;
        controles.forEach((botao) => (botao.disabled = false));
      }
    };
    const editor = box.querySelector("[data-editor]");
    let secao;
    const textoAjuste = "Acréscimo (R$)";
    const lerCentavos = (campo) => Math.round(Number(campo.value) * 100);

    const carregarItens = async () => {
      editor.textContent = "Carregando itens…";
      try {
        const snap =
          typeof carregarCatalogoConsultaFinanceiroUI === "function"
            ? await carregarCatalogoConsultaFinanceiroUI()
            : await db.collection("produtos").get();
        if (!editor.isConnected || secao !== "itens") return;
        const produtos = snap.docs
          .map((d) => ({ ...d.data(), id: d.id }))
          .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
        const nomes = new Map(produtos.map((p) => [p.id, p.nome]));
        const individuais = new Set(precos.produtos?.itens?.map((i) => i.id));
        const lista = produtos.filter((p) =>
          selecionados
            ? selecionados.has(p.id)
            : p.ativo || p.disponivelAtendimento || individuais.has(p.id),
        );
        if (!selecionados) {
          for (const id of individuais)
            if (!nomes.has(id)) lista.push({ id, nome: "Item fora do catálogo" });
        } else if (!lista.length) {
          editor.textContent =
            "Os itens marcados não estão mais no catálogo. Confira o cardápio da data.";
          return;
        }
        const categorias = Object.entries({
          lanches: "Todos os lanches",
          combos: "Todos os combos",
          batatas: "Todas as batatas",
          bebidas: "Todas as bebidas",
        }).filter(([categoria]) => !selecionados || lista.some((p) => p.categoria === categoria));
        const categoriasVisiveis = new Set(categorias.map(([categoria]) => categoria));
        const opcoes = [];
        for (const produto of lista) {
          const { id, nome, preco } = produto;
          const geral = { id, chave: "item:" + id, nome, preco };
          const tipos = somenteItens ? variantesCarneLojaUI(produto) : [];
          if (!tipos.length) {
            opcoes.push(geral);
            continue;
          }
          for (const tipo of tipos) {
            if (!varianteNoCardapioLojaUI(produto, cardapio, tipo.valor)) continue;
            opcoes.push({
              id,
              tipo: tipo.valor,
              categoria: produto.categoria,
              chave: `variante:${tipo.valor}:${id}`,
              nome: `${nome} · ${tipo.nome}`,
              preco: tipo.preco,
            });
          }
          if (Number.isSafeInteger(precos.produtos?.itens?.find((i) => i.id === id)?.centavos))
            opcoes.push({ ...geral, nome: `${nome} · Ajuste geral do item`, preco: undefined });
        }
        const opcoesPorChave = new Map(opcoes.map((o) => [o.chave, o]));
        editor.innerHTML = `<form>
          <div class="loja-titulo-ajuda"><strong>Ajustar preços</strong>${botaoAjudaAgendaLojaUI("precos")}</div>
          <div class="loja-ajuste-campos">
          <label class="loja-ajuste-alvo">Aplicar em<select data-alvo required><option value="" selected disabled>Selecione item ou grupo</option><option value="todos">${selecionados ? "Todos os itens da data" : "Todos os itens"}</option>${
            categorias.length
              ? `<optgroup label="Por categoria">${categorias.map(([id, nome]) => `<option value="cat:${id}">${nome}</option>`).join("")}</optgroup>`
              : ""
          }<optgroup label="${selecionados ? "Itens do cardápio da data" : "Item único"}">${opcoes.map(({ chave, nome, preco }) => `<option value="${escaparOperacao(chave)}">${escaparOperacao(nome)}${(selecionados || somenteItens) && Number.isFinite(preco) ? ` · ${moedaOperacao(preco)}` : ""}</option>`).join("")}</optgroup></select></label>
          <div class="loja-ajuste-previa" data-previa-ajuste hidden>
            <strong data-previa-nome></strong><div><span>Preço base <b data-previa-base></b></span><span>Preço na data <b data-previa-final></b></span></div>
            <small data-previa-origem hidden></small>
          </div>
          <label>${textoAjuste}<input data-valor type="number" min="0" max="1000" step="0.01" inputmode="decimal" required></label>
          <button type="submit">Guardar ajuste</button>
          <p class="loja-agenda-salva" data-ajuste-estado role="status"></p></div>
          <div class="loja-linha-ajuda"><button type="button" class="loja-secundario" data-editar-ajustes>Editar ou remover ajustes</button>${botaoAjudaAgendaLojaUI("remover")}</div>
          </form>`;
        const alvo = editor.querySelector("[data-alvo]");
        const valor = editor.querySelector("[data-valor]");
        const formulario = editor.querySelector("form");
        const status = editor.querySelector("[data-ajuste-estado]");
        const gerenciar = editor.querySelector("[data-editar-ajustes]");
        const previa = editor.querySelector("[data-previa-ajuste]");
        const previaNome = editor.querySelector("[data-previa-nome]");
        const previaBase = editor.querySelector("[data-previa-base]");
        const previaFinal = editor.querySelector("[data-previa-final]");
        const previaOrigem = editor.querySelector("[data-previa-origem]");
        const atualizarPrevia = () => {
          const opcao = opcoesPorChave.get(alvo.value);
          previa.hidden = !opcao?.tipo;
          if (previa.hidden) return;
          const base = Math.round(opcao.preco * 100);
          const geral = precos.produtos;
          const item = geral?.itens?.find((i) => i.id === opcao.id);
          const ajusteDoGrupo =
            !geral?.categoria || geral.categoria === opcao.categoria ? geral?.centavos : undefined;
          const ajuste = valor.value ? lerCentavos(valor) : ajusteDoGrupo;
          const segueGeral =
            !formulario.dataset.alterado && !Number.isSafeInteger(item?.variantes?.[opcao.tipo]);
          previaOrigem.textContent =
            segueGeral && Number.isSafeInteger(item?.centavos)
              ? "Segue o ajuste geral do item."
              : segueGeral && Number.isSafeInteger(ajusteDoGrupo)
                ? geral.categoria
                  ? "Segue o ajuste da categoria."
                  : "Segue o ajuste de todos os itens."
                : "";
          previaOrigem.hidden = !previaOrigem.textContent;
          previaNome.textContent = opcao.nome;
          previaBase.textContent = moedaOperacao(base / 100);
          previaFinal.textContent = moedaOperacao(
            (base + (Number.isSafeInteger(ajuste) ? ajuste : 0)) / 100,
          );
        };
        const escolher = (chave) => {
          alvo.value = chave;
          const atual = precos.produtos || {};
          const opcao = opcoesPorChave.get(chave);
          const item = atual.itens?.find((i) => i.id === opcao?.id);
          const mesmaCategoria = (atual.categoria || "") === (chave.split(":")[1] || "");
          const n = opcao
            ? ((opcao.tipo && item?.variantes?.[opcao.tipo]) ?? item?.centavos)
            : mesmaCategoria
              ? atual.centavos
              : undefined;
          valor.value = chave && Number.isSafeInteger(n) ? n / 100 : "";
          delete formulario.dataset.alterado;
          atualizarPrevia();
        };
        const geral = () =>
          precos.produtos?.categoria ? "cat:" + precos.produtos.categoria : "todos";
        const podeGerenciarGeral = (ajustes) =>
          Number.isSafeInteger(ajustes.centavos) &&
          (!selecionados || !ajustes.categoria || categoriasVisiveis.has(ajustes.categoria));
        const lerAjuste = (opcao, item) =>
          opcao.tipo ? item?.variantes?.[opcao.tipo] : item?.centavos;
        const ajustesVisiveis = (ajustes) => {
          const itens = new Map((ajustes.itens || []).map((item) => [item.id, item]));
          return opcoes.flatMap((opcao) => {
            const centavos = lerAjuste(opcao, itens.get(opcao.id));
            return Number.isSafeInteger(centavos) ? [{ ...opcao, centavos }] : [];
          });
        };
        const removerAjuste = (atuais, { id, tipo }) => {
          atuais.itens = (atuais.itens || []).flatMap((item) => {
            if (item.id !== id) return [item];
            const restante = { ...item, variantes: { ...item.variantes } };
            if (tipo) delete restante.variantes[tipo];
            else delete restante.centavos;
            if (!Object.keys(restante.variantes).length) delete restante.variantes;
            return restante.variantes || Number.isSafeInteger(restante.centavos) ? [restante] : [];
          });
        };
        const atualizarGerencia = () => {
          const ajustes = precos.produtos || {};
          gerenciar.disabled = !ajustesVisiveis(ajustes).length && !podeGerenciarGeral(ajustes);
        };
        alvo.onchange = () => {
          escolher(alvo.value);
          status.textContent = "";
        };
        valor.oninput = () => {
          formulario.dataset.alterado = "true";
          atualizarPrevia();
        };
        formulario.onsubmit = (e) => {
          e.preventDefault();
          const opcao = opcoesPorChave.get(alvo.value);
          const atual = precos.produtos || {};
          const centavos = lerCentavos(valor);
          if (opcao) {
            const { id, tipo } = opcao;
            const anterior = atual.itens?.find((i) => i.id === id) || { id };
            const item = tipo
              ? { ...anterior, variantes: { ...anterior.variantes, [tipo]: centavos } }
              : { ...anterior, centavos };
            precos.produtos = {
              ...atual,
              itens: [...(atual.itens || []).filter((i) => i.id !== id), item],
            };
          } else
            precos.produtos = {
              ...atual,
              centavos,
              categoria: alvo.value.startsWith("cat:") ? alvo.value.slice(4) : "",
            };
          escolher("");
          atualizarGerencia();
          status.textContent = opcao?.tipo
            ? `✓ ${opcao.nome} · ${moedaOperacao((Math.round(opcao.preco * 100) + centavos) / 100)} no rascunho.`
            : opcao
              ? "✓ Item salvo no rascunho."
              : "✓ Ajuste salvo no rascunho.";
        };
        gerenciar.onclick = () => {
          const ajustes = janelaProducaoOperacao(
            "gerenciar-precos-noite-loja",
            "Editar ou remover ajustes",
          );
          ajustes.classList.add("controle-loja-ui");
          prepararAjudasAgendaLojaUI(ajustes);
          const fechar = () => ajustes.closest("dialog").close();
          const selecionar = (chave) => {
            escolher(chave);
            atualizarGerencia();
            status.textContent = "";
            fechar();
            requestAnimationFrame(() => valor.focus());
          };
          ajustes.innerHTML = `<div class="loja-titulo-ajuda"><strong>Ajustes guardados</strong>${botaoAjudaAgendaLojaUI("remover")}</div>
            <p data-ajuste-retorno role="status"></p><div data-lista-ajustes></div>
            <button type="button" data-remover-todos>${selecionados ? "Remover ajustes do cardápio da data" : "Remover todos os ajustes"}</button>`;
          const area = ajustes.querySelector("[data-lista-ajustes]");
          const retorno = ajustes.querySelector("[data-ajuste-retorno]");
          const removerTodos = ajustes.querySelector("[data-remover-todos]");
          const desenhar = () => {
            const atual = precos.produtos || {};
            const linhas = ajustesVisiveis(atual);
            if (podeGerenciarGeral(atual))
              linhas.unshift({
                centavos: atual.centavos,
                chave: geral(),
                nome:
                  alvo.querySelector(`option[value="${geral()}"]`)?.textContent || "Ajuste geral",
              });
            area.innerHTML = linhas.length ? "" : "<p>Nenhum ajuste guardado.</p>";
            removerTodos.hidden = !linhas.length;
            for (const [indice, linha] of linhas.entries()) {
              const registro = document.createElement("div");
              registro.className = "loja-ajuste-registro";
              registro.setAttribute("role", "group");
              registro.setAttribute("aria-label", linha.nome);
              registro.innerHTML = `<strong>${escaparOperacao(linha.nome)}</strong><small>+${moedaOperacao(linha.centavos / 100)}</small>
                <div class="loja-agenda-acoes"><button type="button" data-editar>Editar</button><button type="button" class="loja-secundario" data-remover>Remover</button></div>`;
              registro.querySelector("[data-editar]").onclick = () => selecionar(linha.chave);
              registro.querySelector("[data-remover]").onclick = () => {
                if (linha.id) removerAjuste(atual, linha);
                else {
                  delete atual.centavos;
                  delete atual.categoria;
                }
                if (!atual.itens?.length && !Number.isSafeInteger(atual.centavos))
                  delete precos.produtos;
                if (!formulario.dataset.alterado) escolher(alvo.value);
                atualizarGerencia();
                desenhar();
                retorno.textContent = `Ajuste de ${linha.nome} removido do rascunho.`;
                const botoes = area.querySelectorAll("[data-editar]");
                (
                  botoes[Math.min(indice, botoes.length - 1)] ||
                  ajustes.closest("dialog").querySelector("header .ui-x")
                ).focus();
              };
              area.append(registro);
            }
            removerTodos.onclick = async () => {
              if (
                !(await confirmarOperacao(
                  selecionados
                    ? "Remover os ajustes de preços dos itens selecionados no cardápio da data?"
                    : "Remover todos os ajustes de preços dos itens desta regra?",
                ))
              )
                return;
              if (selecionados) {
                for (const linha of ajustesVisiveis(atual)) removerAjuste(atual, linha);
                if (podeGerenciarGeral(atual)) {
                  delete atual.centavos;
                  delete atual.categoria;
                }
                if (!atual.itens?.length && !Number.isSafeInteger(atual.centavos))
                  delete precos.produtos;
              } else delete precos.produtos;
              escolher("");
              atualizarGerencia();
              status.textContent = "Ajustes de itens removidos.";
              fechar();
            };
          };
          desenhar();
        };
        atualizarGerencia();
      } catch {
        editor.textContent = "Não foi possível buscar os itens. Tente novamente.";
      }
    };
    box.querySelector("[data-produtos]").onclick = () => {
      secao = "itens";
      carregarItens();
    };
    if (somenteItens) box.querySelector("[data-produtos]").click();
    box.querySelector("[data-entrega]").onclick = () => {
      secao = "entrega";
      editor.innerHTML = `<div class="loja-titulo-ajuda"><strong>Ajustar o frete</strong>${botaoAjudaAgendaLojaUI("freteFeriado")}</div>
        <form><label>Aplicar em<select data-alvo><option value="todos">Aumentar todas as taxas</option>${[2, 3, 4, 5, 6, 7, 8, 9, 10].map((km) => `<option value="${km}">Definir base até ${km} km</option>`).join("")}</select></label>
        <label><span data-rotulo>${textoAjuste}</span><input data-valor type="number" min="0" max="1000" step="0.01" required></label>
        <button type="submit">Guardar taxa</button><button type="button" data-limpar>Remover ajustes de entrega</button><p role="status"></p></form>`;
      const alvo = editor.querySelector("[data-alvo]");
      const valor = editor.querySelector("[data-valor]");
      const aviso = editor.querySelector('[role="status"]');
      alvo.onchange = () => {
        const atual = precos.entrega || {};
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
        const atual = precos.entrega || {};
        const centavos = lerCentavos(valor);
        precos.entrega =
          alvo.value === "todos"
            ? { ...atual, centavos }
            : { ...atual, faixas: { ...atual.faixas, [alvo.value]: centavos } };
        delete formulario.dataset.alterado;
        aviso.textContent = "Ajuste guardado.";
      };
      editor.querySelector("[data-limpar]").onclick = () => {
        delete precos.entrega;
        alvo.onchange();
        delete formulario.dataset.alterado;
        aviso.textContent = "Ajustes de entrega removidos.";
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
    box.innerHTML = `<div class="loja-titulo-ajuda"><strong>Estado da loja</strong>${botaoAjudaAgendaLojaUI("funcionamento")}</div>
      <div data-estado></div>
      <div class="controle-loja-acoes loja-acoes-empilhadas">
        <button data-acao="alternar">Fechar tudo</button><button data-acao="site">Fechar só o site delivery</button>
        <button data-acao="programado">Usar horários programados</button>
      </div>
      <form>
        <div class="loja-titulo-ajuda"><strong>Programação da loja</strong>${botaoAjudaAgendaLojaUI("visoes")}</div>
        <div class="loja-visoes" role="group" aria-label="Programação por data">
          <button type="button" data-visao-agenda="data" aria-controls="loja-agenda-data">Data exclusiva</button>
          <button type="button" data-visao-agenda="feriados" aria-controls="loja-agenda-feriados">Todos os feriados</button>
        </div>
        <div class="loja-visoes loja-visoes-calendario" role="group" aria-label="Calendário e semana">
          <button type="button" data-visao-agenda="semana" aria-controls="loja-agenda-semana">Semana</button>
          <button type="button" data-visao-agenda="mes" aria-controls="loja-agenda-calendario">Mês</button>
          <button type="button" data-visao-agenda="ano" aria-controls="loja-agenda-calendario">Ano</button>
        </div>
        <section id="loja-agenda-feriados" class="loja-dia loja-padrao-feriados" aria-label="Regras gerais dos feriados" hidden>
          <div class="loja-titulo-ajuda"><strong>Horário padrão dos feriados</strong>${botaoAjudaAgendaLojaUI("feriados")}</div>
          <p data-resumo-feriados role="status"></p>
          <button type="button" data-feriados>Definir horário</button>
          <button type="button" class="loja-secundario" data-precos-feriados>Preços e frete dos feriados</button>
        </section>
        <div id="loja-agenda-calendario" class="loja-calendario" data-calendario hidden></div>
        <fieldset id="loja-agenda-semana" hidden><legend>Horários da semana ${botaoAjudaAgendaLojaUI("semana")}</legend><div data-semana></div></fieldset>
        <fieldset id="loja-agenda-data"><legend>Data exclusiva ${botaoAjudaAgendaLojaUI("data")}</legend>
          <div class="loja-par-campos"><label>Noite que começa em<input type="date" data-data></label>
          <label>Nome da data (opcional)<input type="text" data-nome maxlength="80" placeholder="Ex.: Natal"></label></div>
          <div class="loja-linha-ajuda"><label class="loja-check"><input type="checkbox" data-folga>Fechar o turno desta data</label>${botaoAjudaAgendaLojaUI("folga")}</div>
          <div class="loja-linha-ajuda"><label class="loja-check"><input type="checkbox" data-feriado>Esta data é um feriado</label>${botaoAjudaAgendaLojaUI("feriado")}</div>
          <div class="loja-linha-ajuda" data-linha-herdar hidden><label class="loja-check"><input type="checkbox" data-herdar-horario>Usar horário padrão dos feriados</label>${botaoAjudaAgendaLojaUI("herdar")}</div>
          <div class="loja-horario-herdado" data-horario-herdado hidden>
            <p data-resumo-herdado></p><button type="button" class="loja-secundario" data-feriados-data>Editar horário padrão</button>
          </div>
          <div class="loja-horas" data-horas-data>${campoHoraAgendaLojaUI("Abre", "18:00", "data-abre", false)}${campoHoraAgendaLojaUI("Fecha", "03:00", "data-fecha", false)}${botaoAjudaAgendaLojaUI("horario")}</div>
          <div class="loja-dia loja-opcoes-data">
            <div class="loja-config-data">
              <div class="loja-linha-ajuda"><button type="button" data-cardapio-data>Cardápio da data</button>${botaoAjudaAgendaLojaUI("cardapio")}</div>
              <div class="loja-linha-ajuda"><button type="button" data-precos-data>Preços desta data</button>${botaoAjudaAgendaLojaUI("precos")}</div>
              <div class="loja-linha-ajuda"><button type="button" data-entrega-data>Entrega da data</button>${botaoAjudaAgendaLojaUI("entrega")}</div>
            </div><small data-resumo-data></small>
          </div>
          <button type="button" data-adicionar>Adicionar data à agenda</button><div data-excecoes></div>
        </fieldset>
        <div class="loja-linha-ajuda loja-salvar" data-salvar-agenda><button type="submit">Salvar programação</button>${botaoAjudaAgendaLojaUI("salvar")}</div>
      </form><p data-status role="status" aria-live="polite"></p>`;
    prepararAjudasAgendaLojaUI(box);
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
    const botaoFeriados = box.querySelector("[data-feriados]");
    const botaoFeriadosData = box.querySelector("[data-feriados-data]");
    const salvarRegrasFeriados = async (ajuste, mensagem) => {
      const feriados = await db.runTransaction(async (t) => {
        const loja = (await t.get(ref)).data() || {};
        const anteriores = loja.feriados || {};
        if (serializarOperacao(anteriores) !== serializarOperacao(config.feriados || {}))
          throw Error("As regras de feriado mudaram em outra tela. Reabra a agenda para conferir.");
        const atualizados = { ...anteriores, ...ajuste };
        t.set(ref, { ...loja, feriados: atualizados });
        return atualizados;
      });
      config.feriados = feriados;
      feriadosAgenda = { ...feriados };
      atualizarHorarioDaData();
      mostrarEstado();
      mostrarExcecoes();
      status.textContent = mensagem;
    };
    box.querySelector("[data-precos-feriados]").onclick = () =>
      editarPrecosNoiteLojaUI(feriadosAgenda.precos, (precos) =>
        salvarRegrasFeriados({ precos }, "Preços e frete dos feriados salvos."),
      );
    const abrirHorarioFeriados = () => {
      const editor = janelaProducaoOperacao("config-feriados-loja", "Horário dos feriados");
      editor.classList.add("controle-loja-ui");
      const h = feriadosAgenda.horario;
      editor.innerHTML = `<form>
        <fieldset><legend>Horário padrão ${botaoAjudaAgendaLojaUI("horario")}</legend>
          <div class="loja-horas">${campoHoraAgendaLojaUI("Abre", h?.abre || "", "data-inicio")}${campoHoraAgendaLojaUI("Fecha", h?.fecha || "", "data-fim")}</div>
        </fieldset>
        <button type="submit">Salvar horário padrão</button>
        <p data-dica role="status"></p>
      </form>`;
      prepararAjudasAgendaLojaUI(editor);
      prepararHorasAgendaLojaUI(editor);
      const form = editor.querySelector("form");
      const dica = editor.querySelector("[data-dica]");
      const janela = editor.closest("dialog");
      const botaoSalvar = editor.querySelector('button[type="submit"]');
      const controles = [botaoSalvar, ...janela.querySelectorAll("header button")];
      janela.addEventListener("cancel", (e) => {
        if (botaoSalvar.disabled) e.preventDefault();
      });
      form.onsubmit = async (e) => {
        e.preventDefault();
        if (botaoSalvar.disabled) return;
        const horario = {
          ativo: true,
          abre: form.querySelector("[data-inicio]").value,
          fecha: form.querySelector("[data-fim]").value,
        };
        controles.forEach((botao) => (botao.disabled = true));
        dica.textContent = "Salvando horário…";
        try {
          await salvarRegrasFeriados({ horario }, "Horário padrão dos feriados salvo.");
          janela.close();
        } catch (erro) {
          dica.textContent = erro.message || "Não foi possível salvar o horário. Tente novamente.";
        } finally {
          controles.forEach((botao) => (botao.disabled = false));
        }
      };
    };
    botaoFeriados.onclick = botaoFeriadosData.onclick = abrirHorarioFeriados;
    const campoFeriado = box.querySelector("[data-feriado]");
    const campoHerdarHorario = box.querySelector("[data-herdar-horario]");
    const campoFolga = box.querySelector("[data-folga]");
    const horasData = box.querySelector("[data-horas-data]");
    const atualizarHorarioDaData = () => {
      const h = feriadosAgenda.horario;
      const resumo = h?.ativo
        ? h.abre + " às " + h.fecha + (h.fecha <= h.abre ? " do dia seguinte" : "")
        : h
          ? "Turno fechado"
          : "Horário padrão ainda não definido";
      box.querySelector("[data-resumo-feriados]").textContent = resumo;
      box.querySelector("[data-resumo-herdado]").textContent = resumo;
      botaoFeriados.textContent = h ? "Editar horário" : "Definir horário";
      botaoFeriadosData.textContent = h ? "Editar horário padrão" : "Definir horário padrão";
      if (!campoFeriado.checked) campoHerdarHorario.checked = false;
      campoHerdarHorario.disabled = !campoFeriado.checked || campoFolga.checked;
      box.querySelector("[data-linha-herdar]").hidden = campoHerdarHorario.disabled;
      const usarPadrao = campoHerdarHorario.checked && !campoHerdarHorario.disabled;
      box.querySelector("[data-horario-herdado]").hidden = !usarPadrao;
      horasData.hidden = campoFolga.checked || usarPadrao;
      for (const atributo of ["data-abre", "data-fecha"])
        box.querySelector("fieldset:last-of-type [" + atributo + "]").disabled = horasData.hidden;
    };
    campoFeriado.onchange =
      campoFolga.onchange =
      campoHerdarHorario.onchange =
        atualizarHorarioDaData;
    atualizarHorarioDaData();
    const resumoData = () => {
      const minimo = entregaData?.minimo;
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
        minimo
          ? "Mínimo de " +
            moedaOperacao(minimo.centavos / 100) +
            (minimo.acimaKm ? " acima de " + minimo.acimaKm.toLocaleString("pt-BR") + " km" : "")
          : minimo === null
            ? "Sem compra mínima"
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
          status.textContent = "Preços guardados. Adicione a data à agenda e salve a programação.";
        },
        true,
        cardapioData,
      );
    box.querySelector("[data-cardapio-data]").onclick = () =>
      editarCardapioDataLojaUI(cardapioData, (cardapio) => {
        cardapioData = cardapio;
        resumoData();
        status.textContent = "Cardápio guardado. Adicione a data à agenda e salve a programação.";
      });
    box.querySelector("[data-entrega-data]").onclick = () =>
      editarEntregaDataLojaUI(entregaData, config.entregaPadrao, (entrega) => {
        entregaData = entrega;
        resumoData();
        status.textContent = "Entrega guardada. Adicione a data à agenda e salve a programação.";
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
        return `<div class="loja-dia" data-dia="${i}"><label class="loja-check"><input type="checkbox" data-ativo ${h.ativo ? "checked" : ""}>${nome}</label><div class="loja-horas">${campoHoraAgendaLojaUI("Abre", h.abre || "18:00", 'data-abre aria-label="Abre ' + nome + '"')}${campoHoraAgendaLojaUI("Fecha", h.fecha || "01:00", 'data-fecha aria-label="Fecha ' + nome + '"')}</div></div>`;
      })
      .join("");
    prepararHorasAgendaLojaUI(box);
    const editarData = (data, focarData = true) => {
      const regra = excecoes[data];
      const horario = horarioDiaLojaUI({ ...config, excecoes, feriados: feriadosAgenda }, data);
      box.querySelector("[data-data]").value = data;
      box.querySelector("[data-nome]").value = regra?.nome || "";
      campoFolga.checked = regra?.ativo === false;
      campoFeriado.checked = regra?.feriado === true;
      campoHerdarHorario.checked = regra?.herdarHorario === true;
      atualizarHorarioDaData();
      precosData = { ...regra?.precos };
      cardapioData = regra?.cardapio || null;
      entregaData = regra?.entrega || null;
      box.querySelector("fieldset:last-of-type [data-abre]").value =
        regra?.abre || horario?.abre || "18:00";
      box.querySelector("fieldset:last-of-type [data-fecha]").value =
        regra?.fecha || horario?.fecha || "01:00";
      resumoData();
      if (focarData) box.querySelector("[data-data]").focus();
      status.textContent = regra ? "Edite a data, adicione à agenda e salve a programação." : "";
    };
    box.querySelector("[data-data]").onchange = (e) => {
      if (e.target.value) editarData(e.target.value, false);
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
        horario.textContent = `${data.split("-").reverse().join("/")} · ${h?.ativo ? h.abre + " até " + h.fecha + (intervalo && dataLojaUI(intervalo.fim) !== data ? " de " + dataLojaUI(intervalo.fim).split("-").reverse().join("/") : "") : "Turno fechado"}${regra.precos ? " · Preços próprios" : ""}${regra.cardapio ? " · " + regra.cardapio.length + " itens" : ""}${regra.entrega?.ativa === false ? " · Sem entrega" : regra.entrega?.limiteKm ? " · Entrega até " + regra.entrega.limiteKm + " km" : ""}`;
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
          status.textContent = "Salve a programação para aplicar a remoção.";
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
        ativo: !campoFolga.checked,
        abre: box.querySelector("fieldset:last-of-type [data-abre]").value,
        fecha: box.querySelector("fieldset:last-of-type [data-fecha]").value,
      };
      if (campoFeriado.checked) regra.feriado = true;
      if (regra.feriado && regra.ativo && campoHerdarHorario.checked) regra.herdarHorario = true;
      if (regra.herdarHorario && !feriadosAgenda.horario && !excecoes[data]?.herdarHorario) {
        status.textContent = "Defina o horário padrão dos feriados para usar nesta data.";
        botaoFeriadosData.focus();
        return;
      }
      if (Object.keys(precosData).length) regra.precos = precosData;
      if (cardapioData) regra.cardapio = cardapioData;
      if (entregaData) regra.entrega = entregaData;
      if (regra.ativo && !regra.herdarHorario && !intervaloLojaUI(data, regra)) {
        status.textContent = "Informe abertura e fechamento.";
        return;
      }
      excecoes[data] = regra;
      mostrarExcecoes();
      box.querySelector("[data-data]").value = "";
      box.querySelector("[data-nome]").value = "";
      campoFeriado.checked = false;
      campoFolga.checked = false;
      atualizarHorarioDaData();
      precosData = {};
      cardapioData = null;
      entregaData = null;
      resumoData();
      status.textContent = "Data adicionada. Salve a programação para aplicar.";
    };
    const botaoSalvarAgenda = box.querySelector("[data-salvar-agenda] button[type=submit]");
    box.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      if (botaoSalvarAgenda.disabled) return;
      botaoSalvarAgenda.disabled = true;
      botaoSalvarAgenda.textContent = "Salvando…";
      status.textContent = "Salvando programação…";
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
          t.set(ref, {
            ...(doc.data() || {}),
            horarios,
            excecoes,
          });
        });
        config = (await ref.get()).data() || {};
        feriadosAgenda = { ...(config.feriados || {}) };
        atualizarHorarioDaData();
        mostrarEstado();
        mostrarExcecoes();
        status.textContent = "Programação salva.";
      } catch (erro) {
        status.textContent = erro.message;
      } finally {
        botaoSalvarAgenda.textContent = "Salvar programação";
        botaoSalvarAgenda.disabled = false;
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
