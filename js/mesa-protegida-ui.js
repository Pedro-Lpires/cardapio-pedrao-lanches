/* A conta lembrada e a credencial da visita são independentes. */
function criarMesaProtegidaUI({
  authCliente,
  autenticarVisita,
  fetchHttp = fetch,
  storage,
  ativo,
  aleatorio = () => crypto.getRandomValues(new Uint8Array(32)),
}) {
  const memoria = new Map(),
    chave = (n) => "pedrao-visita-v1:" + n;
  const envios = new Map();
  let aberturaAgrupada = true,
    aberturaConfirmada = false,
    autenticacaoPendente = null,
    primeiraAbertura;
  const ativoMesa = () => (aberturaConfirmada ? Promise.resolve(true) : ativo());
  function segredo(n, criar = false) {
    let v = memoria.get(n);
    if (!v) {
      try {
        v = storage?.getItem(chave(n));
      } catch {}
    }
    if (!/^[a-f0-9]{64}$/.test(v || "")) v = null;
    if (!v && criar) v = Array.from(aleatorio(), (b) => b.toString(16).padStart(2, "0")).join("");
    if (v) {
      memoria.set(n, v);
      try {
        storage?.setItem(chave(n), v);
      } catch {}
    }
    return v;
  }
  async function usuarioAtual() {
    if (authCliente.currentUser) return authCliente.currentUser;
    return new Promise((resolve, reject) => {
      let parar;
      parar = authCliente.onAuthStateChanged((u) => {
        parar?.();
        resolve(u);
      }, reject);
    });
  }
  async function consultar(acao, n, extras = {}, comSegredo = true, abrirDireto = false) {
    if (!abrirDireto && !(await ativoMesa()))
      throw Error("O atendimento protegido ainda está em configuração.");
    // Essas ações usam somente a mesa ou a credencial da visita.
    const usuario = ["abrir", "estado", "retomar", "minhaMesa", "prepararConta", "chamar"].includes(
      acao,
    )
      ? null
      : await usuarioAtual();
    const token = await usuario?.getIdToken();
    let r, d;
    try {
      r = await fetchHttp("/api/mesa-publica", {
        method: "POST",
        cache: "no-store",
        credentials: globalThis.firebaseConfigPreview ? "same-origin" : "omit",
        referrerPolicy: "no-referrer",
        signal: globalThis.AbortSignal?.timeout?.(15000),
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: JSON.stringify({
          acao,
          mesa: n,
          ...(comSegredo ? { segredo: segredo(n) } : {}),
          ...extras,
        }),
      });
      d = await r.json();
    } catch (e) {
      if (r?.status === 404)
        throw Object.assign(Error("Atendimento indisponível."), { status: 404 });
      if (e.name === "TimeoutError" || e.name === "AbortError")
        throw Error("A conexão com a mesa demorou. Tente novamente.");
      throw Error("Não foi possível conferir a mesa. Verifique sua conexão e tente novamente.");
    }
    if (!r.ok)
      throw Object.assign(Error(d.erro || "Não foi possível conferir o atendimento."), {
        status: r.status,
      });
    return d;
  }
  async function autorizarVisita(d, acao) {
    if (d.token) {
      const autenticar = () => autenticarVisita(d.token, d.visitaUid);
      if (acao === "enviar") {
        // O envio já foi gravado. A credencial só é necessária aos ouvintes da mesa.
        autenticacaoPendente = Promise.resolve()
          .then(autenticar)
          .catch(autenticar)
          .then(
            () => true,
            () => false,
          );
      } else {
        await autenticar();
        autenticacaoPendente = null;
      }
    }
    return d;
  }
  async function chamar(...args) {
    return autorizarVisita(await consultar(...args), args[0]);
  }
  return {
    ativo: ativoMesa,
    autenticacaoParaAcompanhar: () => autenticacaoPendente,
    anteciparAbertura(n) {
      primeiraAbertura ??= { numero: n, resposta: consultar("abrir", n, {}, true, true) };
      return primeiraAbertura.resposta;
    },
    async abrir(n) {
      if (aberturaAgrupada) {
        const antecipada = primeiraAbertura?.numero === n ? primeiraAbertura.resposta : null;
        primeiraAbertura = undefined;
        try {
          const dados = antecipada
            ? await autorizarVisita(await antecipada, "abrir")
            : await chamar("abrir", n, {}, true, true);
          aberturaConfirmada = true;
          return dados;
        } catch (e) {
          if (e.status !== 400 || e.message !== "Ação inválida.") {
            // APIs legadas ou desligadas ainda precisam da conferência do checkout
            // antes de autorizar o acesso direto ao Firebase.
            if (
              (e.status === 404 ||
                (e.status === 503 &&
                  e.message === "O envio protegido ainda está em configuração.")) &&
              !(await ativo())
            )
              return null;
            throw e;
          }
          aberturaAgrupada = false;
        }
      }
      // Compatibilidade durante a publicação, enquanto a API antiga ainda responde.
      if (!(await ativoMesa())) return null;
      const [mesa, visita] = await Promise.all([
        chamar("estado", n, {}, false, true),
        segredo(n) ? chamar("retomar", n, {}, true, true) : { sessao: null },
      ]);
      aberturaConfirmada = true;
      return { ...mesa, ...visita };
    },
    estado: (n) => chamar("estado", n, {}, false),
    retomar: (n) => (segredo(n) ? chamar("retomar", n) : Promise.resolve({ sessao: null })),
    minhaMesa: (n) => chamar("minhaMesa", n),
    prepararConta: (n) => chamar("prepararConta", n),
    iniciar(n, nome) {
      segredo(n, true);
      return chamar("iniciar", n, { nome });
    },
    async enviar(n, itens, valorTotalEsperado) {
      const assinatura = JSON.stringify([itens, valorTotalEsperado]);
      let envio = envios.get(n);
      if (envio?.assinatura !== assinatura) {
        envio = {
          assinatura,
          chave: Array.from(aleatorio(), (b) => b.toString(16).padStart(2, "0")).join(""),
        };
        envios.set(n, envio);
      }
      const resposta = await chamar("enviar", n, {
        itens,
        valorTotalEsperado,
        chaveEnvio: envio.chave,
      });
      if (envios.get(n) === envio) envios.delete(n);
      return resposta;
    },
    revisar: (n, itens, valorTotalEsperado) => chamar("revisar", n, { itens, valorTotalEsperado }),
    vincular: (n, sair = false) => chamar("vincular", n, { sair }),
    solicitar: (n, tipo, semVisita = false) => chamar("chamar", n, { tipo }, !semVisita),
    apagar(n) {
      memoria.delete(n);
      envios.delete(n);
      try {
        storage?.removeItem(chave(n));
      } catch {}
    },
    credencialPagamento(n) {
      return { mesa: n, segredo: segredo(n) };
    },
  };
}

function exibirFormularioMesaUI(numero, iniciar) {
  const area = document.getElementById("area-autoatendimento");
  const modelo = document.getElementById("modelo-identificacao-auto");
  if (!area || !modelo) return null;
  let formulario = area.querySelector("#identificacao-auto");
  if (!formulario) {
    formulario = modelo.content.firstElementChild.cloneNode(true);
    formulario.querySelector("h3").textContent = `Mesa ${numero}`;
    area.replaceChildren(formulario);
  }
  const botao = formulario.querySelector("button");
  if (iniciar) {
    formulario.onsubmit = (evento) => {
      evento.preventDefault();
      iniciar();
    };
    if (botao.disabled) {
      botao.disabled = false;
      botao.textContent = "Começar pedido";
      formulario.requestSubmit();
    }
  } else {
    const aguardar = (evento) => {
      evento.preventDefault();
      if (botao.disabled) return;
      botao.disabled = true;
      botao.textContent = "Preparando o cardápio…";
      setTimeout(() => {
        if (!formulario.isConnected || formulario.onsubmit !== aguardar) return;
        botao.disabled = false;
        botao.textContent = "Tentar novamente";
        formulario.onsubmit = (e) => {
          e.preventDefault();
          location.reload();
        };
      }, 12000);
    };
    formulario.onsubmit = aguardar;
  }
  return formulario.querySelector("input");
}

let appVisitaMesaProtegidaUI = null;
function bancoVisitaMesaUI() {
  return appVisitaMesaProtegidaUI ? appVisitaMesaProtegidaUI.firestore() : db;
}
async function iniciarMesaProtegidaUI(numero) {
  const dados = await mesaProtegidaUI.abrir(numero);
  if (!dados) return false;
  globalThis.precosProdutosMesaUI = dados.precosProdutos;
  globalThis.turnosCardapioMesaUI = dados.turnosCardapio || [];
  if (typeof definirVersaoCatalogoAutoUI === "function")
    definirVersaoCatalogoAutoUI(dados.versaoCatalogo);
  mesaAutoatendimentoAtual = dados.mesa;
  mesaAutoatendimentoId = dados.mesa.id;
  let anterior = dados;
  if (anterior.rascunhoExpirado) {
    limparRascunhoAntigoAutoUI();
    anterior = { sessao: null };
  }
  if (anterior.sessaoEncerrada) return mostrarAtendimentoEncerradoAutoUI();
  if (anterior.sessao) {
    sessaoAutoatendimentoAtual = anterior.sessao;
    salvarIdentificacaoSessaoAutoUI(anterior.sessao.id);
    return mostrarSessaoAutoatendimento();
  }
  if (dados.mesa.ocupada && !dados.pagamentoAntecipado)
    return mostrarMesaBloqueadaAutoatendimento();
  const entrada = mostrarIdentificacaoAutoatendimento();
  const cliente = await recuperarContaSalvaAutoUI(true);
  if (!cliente || cliente.precisaCriarSenha || !entrada?.isConnected) return;
  // Quem já começou a digitar mantém a tela. O servidor vincula a conta ao confirmar.
  if (!entrada.value && document.activeElement !== entrada)
    return criarSessaoMesaProtegidaUI(cliente.nome);
}
let iniciandoSessaoMesaProtegidaUI = false;
async function criarSessaoMesaProtegidaUI(nome) {
  if (iniciandoSessaoMesaProtegidaUI) return;
  nome = String(nome || "").trim();
  if (!/^[\p{L}\p{M}\p{N} .'-]{2,100}$/u.test(nome)) {
    mostrarAvisoUI("Informe como podemos te chamar.", "conferir");
    return;
  }
  iniciandoSessaoMesaProtegidaUI = true;
  const botao = document.getElementById("btn-comecar-auto");
  const textoBotao = botao?.textContent;
  if (botao) {
    botao.disabled = true;
    botao.textContent = "Iniciando atendimento…";
    botao.setAttribute("aria-busy", "true");
  }
  try {
    const r = await mesaProtegidaUI.iniciar(mesaAutoatendimentoAtual.numero, nome);
    if (r.sessaoEncerrada) return mostrarAtendimentoEncerradoAutoUI();
    sessaoAutoatendimentoAtual = r.sessao;
    salvarIdentificacaoSessaoAutoUI(r.sessao.id);
    await mostrarSessaoAutoatendimento();
  } catch (e) {
    mostrarAvisoUI(e.message, "conferir");
  } finally {
    iniciandoSessaoMesaProtegidaUI = false;
    if (botao) {
      botao.disabled = false;
      botao.textContent = textoBotao;
      botao.removeAttribute("aria-busy");
    }
  }
}
let enviandoMesaProtegidaUI = false;
async function enviarMesaProtegidaUI() {
  if (enviandoMesaProtegidaUI || !sessaoAutoatendimentoAtual || !carrinhoAutoatendimento.length)
    return;
  enviandoMesaProtegidaUI = true;
  let concluirCarregamento = () => {};
  const b = document.querySelector(
    '#modal-resumo-auto button[onclick*="confirmarEnvioPedidoAuto"]',
  );
  if (b) b.disabled = true;
  try {
    const antecipado = sessaoAutoatendimentoAtual.pagamentoAntecipado;
    concluirCarregamento = iniciarCarregamentoUI(
      antecipado ? "Preparando o pagamento do pedido…" : "Enviando seu pedido para a cozinha…",
    );
    if (sessaoAutoatendimentoAtual.editandoPagamento) {
      await carregarPagamentoMesaUI();
      await chamarPagamentoOnlineUI(
        "trocarCobranca",
        mesaProtegidaUI.credencialPagamento(Number(sessaoAutoatendimentoAtual.mesaNumero)),
      );
    }
    const r = await mesaProtegidaUI[
      sessaoAutoatendimentoAtual.editandoPagamento ? "revisar" : "enviar"
    ](
      mesaAutoatendimentoAtual.numero,
      carrinhoAutoatendimento,
      carrinhoAutoatendimento.reduce((s, i) => s + Number(i.subtotal || 0), 0),
    );
    sessaoAutoatendimentoAtual = r.sessao;
    carrinhoAutoatendimento = [];
    atualizarCarrinhoAuto();
    concluirCarregamento();
    fecharResumoPedidoAuto();
    mostrarPosPedidoAutoatendimento();
  } catch (e) {
    concluirCarregamento();
    if (e.status === 410) mostrarAtendimentoEncerradoAutoUI();
    mostrarAvisoUI(e.message, "conferir");
  } finally {
    concluirCarregamento();
    enviandoMesaProtegidaUI = false;
    if (b) b.disabled = false;
  }
}
async function solicitarMesaProtegidaUI(tipo, semVisita = false) {
  try {
    const r = await mesaProtegidaUI.solicitar(mesaAutoatendimentoAtual.numero, tipo, semVisita);
    if (r.repetido) {
      mostrarAvisoUI(
        r.tipo === tipo
          ? "Sua solicitação já foi enviada. Aguarde o atendente."
          : "Você já possui uma solicitação aberta. Aguarde o atendente.",
        r.tipo === tipo ? "pressa" : "solicitacao",
      );
      return false;
    }
    return true;
  } catch (e) {
    if (e.status === 410) mostrarAtendimentoEncerradoAutoUI();
    mostrarAvisoUI(e.message, "conferir");
    return false;
  }
}
async function vincularClienteMesaProtegidaUI(sair = false) {
  const r = await mesaProtegidaUI.vincular(mesaAutoatendimentoAtual.numero, sair);
  if (r.sessao) sessaoAutoatendimentoAtual = r.sessao;
  fecharLoginAutoatendimento();
  atualizarIconeLoginAuto();
  const nome = document.getElementById("nome-sessao-auto");
  if (nome) nome.textContent = r.sessao.nome;
}
if (typeof module !== "undefined" && module.exports) module.exports = { criarMesaProtegidaUI };
else {
  let storage;
  try {
    storage = window.localStorage;
  } catch {
    try {
      storage = window.sessionStorage;
    } catch {}
  }
  window.mesaProtegidaUI = criarMesaProtegidaUI({
    authCliente: {
      get currentUser() {
        return firebase.auth().currentUser;
      },
      onAuthStateChanged(...args) {
        return firebase.auth().onAuthStateChanged(...args);
      },
    },
    ativo: () => checkoutProtegidoUI.ativo(),
    storage,
    autenticarVisita: async (token, uid) => {
      appVisitaMesaProtegidaUI ||=
        firebase.apps.find((a) => a.name === "visita-pedrao") ||
        firebase.initializeApp(firebaseConfigAutoatendimento, "visita-pedrao");
      const auth = appVisitaMesaProtegidaUI.auth();
      if (auth.currentUser?.uid !== uid) {
        await auth.setPersistence("local");
        await auth.signInWithCustomToken(token);
      }
    },
  });
  const numeroMesaInicial = Number(new URLSearchParams(location.search).get("mesa"));
  if (Number.isInteger(numeroMesaInicial) && numeroMesaInicial >= 1 && numeroMesaInicial <= 20) {
    window.mesaProtegidaUI
      .anteciparAbertura(numeroMesaInicial)
      .then((dados) => {
        if (
          dados.mesa?.numero !== numeroMesaInicial ||
          dados.sessao ||
          dados.sessaoEncerrada ||
          dados.rascunhoExpirado ||
          (dados.mesa.ocupada && !dados.pagamentoAntecipado)
        )
          return;
        const exibir = () => exibirFormularioMesaUI(numeroMesaInicial);
        if (document.getElementById("modelo-identificacao-auto")) exibir();
        else document.addEventListener("readystatechange", exibir, { once: true });
      })
      .catch(() => {
        // O fluxo principal usa a mesma resposta, inclusive no fallback compatível.
      });
  }
}
