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
  let aberturaAgrupada = true;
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
  async function chamar(acao, n, extras = {}, comSegredo = true) {
    if (!(await ativo())) throw Error("O atendimento protegido ainda está em configuração.");
    // Estas duas consultas usam somente a mesa/credencial de visita, sem conta.
    const usuario = ["abrir", "estado", "retomar", "minhaMesa", "prepararConta", "chamar"].includes(
      acao,
    )
      ? null
      : await usuarioAtual();
    const r = await fetchHttp("/api/mesa-publica", {
      method: "POST",
      cache: "no-store",
      credentials: globalThis.firebaseConfigPreview ? "same-origin" : "omit",
      referrerPolicy: "no-referrer",
      headers: {
        "Content-Type": "application/json",
        ...(usuario ? { Authorization: "Bearer " + (await usuario.getIdToken()) } : {}),
      },
      body: JSON.stringify({
        acao,
        mesa: n,
        ...(comSegredo ? { segredo: segredo(n) } : {}),
        ...extras,
      }),
    });
    const d = await r.json();
    if (!r.ok)
      throw Object.assign(Error(d.erro || "Não foi possível conferir o atendimento."), {
        status: r.status,
      });
    if (d.token) await autenticarVisita(d.token, d.visitaUid);
    return d;
  }
  return {
    ativo,
    async abrir(n) {
      if (aberturaAgrupada) {
        try {
          return await chamar("abrir", n);
        } catch (e) {
          if (e.status !== 400 || e.message !== "Ação inválida.") throw e;
          aberturaAgrupada = false;
        }
      }
      // Compatibilidade durante a publicação, enquanto a API antiga ainda responde.
      const mesa = await chamar("estado", n, {}, false);
      const visita = segredo(n) ? await chamar("retomar", n) : { sessao: null };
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
let appVisitaMesaProtegidaUI = null;
function bancoVisitaMesaUI() {
  return appVisitaMesaProtegidaUI ? appVisitaMesaProtegidaUI.firestore() : db;
}
async function iniciarMesaProtegidaUI(numero) {
  const dados = await mesaProtegidaUI.abrir(numero);
  globalThis.precosProdutosMesaUI = dados.precosProdutos;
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
  iniciandoSessaoMesaProtegidaUI = true;
  const botao = document.getElementById("btn-comecar-auto");
  if (botao) botao.disabled = true;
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
    if (botao) botao.disabled = false;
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
    if (
      !antecipado &&
      !(await confirmarOperacao(
        antecipado ? "Conferir o pedido e seguir para o pagamento?" : "Enviar pedido ao chapeiro?",
      ))
    )
      return;
    concluirCarregamento = iniciarCarregamentoUI(
      antecipado ? "Preparando o pagamento do pedido…" : "Enviando seu pedido para a cozinha…",
    );
    if (antecipado) await carregarPagamentoMesaUI();
    if (sessaoAutoatendimentoAtual.editandoPagamento)
      await chamarPagamentoOnlineUI(
        "trocarCobranca",
        mesaProtegidaUI.credencialPagamento(Number(sessaoAutoatendimentoAtual.mesaNumero)),
      );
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
    fecharResumoPedidoAuto();
    mostrarPosPedidoAutoatendimento();
  } catch (e) {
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
    authCliente: typeof firebase.auth === "function" ? firebase.auth() : {},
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
}
