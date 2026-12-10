// Ensaio completo: mesmos serviços de pedido/pagamento, dados e banco fictícios.
(() => {
  const frame = document.getElementById("previa"),
    pagina = document.getElementById("pagina"),
    modo = document.getElementById("modo"),
    abrir = document.getElementById("abrir");
  const parametros = new URLSearchParams(location.search);
  for (const c of [pagina, modo])
    if ([...c.options].some((o) => o.value === parametros.get(c.id)))
      c.value = parametros.get(c.id);
  let teste = localStorage.getItem("pedrao-ensaio-integrado-v3");
  if (!teste) {
    teste = crypto.randomUUID();
    localStorage.setItem("pedrao-ensaio-integrado-v3", teste);
  }
  const base = "/tests/pagamentos-api/" + teste;
  function instalar(config) {
    const original = window.fetch.bind(window),
      banco = firebase.firestore(),
      collection = banco.collection.bind(banco);
    const perfil = {
      telefone: "65999999999",
      id: "65999999999",
      nome: "Cliente Teste",
      authUid: "cliente",
      nivelCliente: "Sem nível",
      fidelidadeAtiva: false,
      bonusDisponivel: 0,
      rankMensal: { importadoEm: 1, meses: {} },
    };
    collection("clientes").doc(perfil.telefone).set(perfil);
    const storage = window.localStorage,
      pegar = storage.getItem.bind(storage),
      prefixo = "previa-pagamento:" + config.teste + ":";
    storage.getItem = (k) => {
      const v = parent.sessionStorage.getItem(prefixo + k);
      return v === "__removido__" ? null : (v ?? pegar(k));
    };
    storage.setItem = (k, v) => parent.sessionStorage.setItem(prefixo + k, String(v));
    storage.removeItem = (k) => parent.sessionStorage.setItem(prefixo + k, "__removido__");
    storage.setItem("clientePedrao", JSON.stringify(perfil));
    const apps = [];
    function app(nome = "[DEFAULT]") {
      let a = apps.find((a) => a.name === nome);
      if (a) return a;
      const auth = {
        currentUser:
          nome === "[DEFAULT]" ? { uid: "cliente", getIdToken: async () => "cliente" } : null,
        onAuthStateChanged(fn) {
          queueMicrotask(() => fn(auth.currentUser));
          return () => {};
        },
        setPersistence: async () => {},
        async signInWithCustomToken(token) {
          auth.currentUser = { uid: token.replace(/^visita:/, ""), getIdToken: async () => token };
        },
        async signOut() {
          auth.currentUser = null;
        },
      };
      a = { name: nome, options: {}, auth: () => auth, firestore: () => banco };
      apps.push(a);
      return a;
    }
    firebase.apps = apps;
    firebase.app = () => app();
    firebase.initializeApp = (_, n) => app(n);
    firebase.auth = () => app().auth();
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition(fn) {
          fn({ coords: { latitude: -15.5800566, longitude: -56.0560224 } });
        },
      },
    });
    collection("config").doc("loja").set(config.loja);
    banco.collection = (nome) => {
      const c = collection(nome);
      if (["produtos", "adicionais"].includes(nome)) {
        const aguardarScripts = (consulta) => {
          const get = consulta.get.bind(consulta),
            where = consulta.where.bind(consulta);
          consulta.get = async () => {
            if (document.readyState === "loading")
              await new Promise((r) =>
                document.addEventListener("DOMContentLoaded", r, { once: true }),
              );
            return get();
          };
          consulta.where = (...args) => aguardarScripts(where(...args));
          return consulta;
        };
        return aguardarScripts(c);
      }
      if (nome !== "config") return c;
      const doc = c.doc.bind(c);
      c.doc = (id) => {
        const r = doc(id);
        if (id !== "loja") return r;
        const set = r.set.bind(r),
          get = r.get.bind(r);
        r.get = async () => {
          const d = await (await original(config.base + "/loja")).json();
          await set(d);
          return get();
        };
        r.set = async (d) => {
          const res = await original(config.base + "/loja", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(d),
          });
          if (!res.ok) throw Error("Não foi possível salvar o teste");
          await set(await res.json());
        };
        return r;
      };
      return c;
    };
    window.fetch = async (url, opcoes) => {
      const u = new URL(String(url), document.baseURI);
      if (!u.pathname.startsWith("/api/")) return original(url, opcoes);
      const r = await original(config.base + "/" + u.pathname.split("/").at(-1), opcoes);
      const d = await r
        .clone()
        .json()
        .catch(() => ({}));
      if (d.cliente) await collection("clientes").doc(perfil.telefone).set(d.cliente);
      if (d.mesa) await collection("mesas").doc(d.mesa.id).set(d.mesa);
      if (d.sessao) {
        const s = d.sessao;
        await collection("sessoesMesa").doc(s.id).set(s);
        if (s.pedidoEnviado && s.comandaId) {
          const pedido = s.pedidosMesa?.find((p) => p.id === s.pedidoId) || {};
          await collection("comandas")
            .doc(s.comandaId)
            .set({
              ...pedido,
              status: "Aberta",
              sessaoAutoatendimentoId: s.id,
            });
          await collection("mesas").doc(s.mesaId).set({ numero: s.mesaNumero, ocupada: true });
        }
      }
      if (d.pedido?.id) await collection("pedidos").doc(d.pedido.id).set(d.pedido);
      if (
        r.ok &&
        u.pathname === "/api/pagamentos-online" &&
        JSON.parse(opcoes?.body || "{}").acao === "configurar"
      ) {
        const loja = await (await original(config.base + "/loja")).json();
        await collection("config").doc("loja").set(loja);
      }
      return r;
    };
  }
  let versao = 0;
  async function carregar(alterarModo = false) {
    const atual = ++versao;
    abrir.disabled = true;
    const adm = pagina.value === "admin.html";
    abrir.hidden = !adm;
    abrir.textContent = "Abrir modos no ADM";
    document.getElementById("explicacao").textContent = adm
      ? "Configurações desta loja fictícia. Site e QR são independentes."
      : "Monte e confirme um pedido. O pagamento abre na mesma aba; aprovar o teste retorna automaticamente ao pedido.";
    const r = await fetch(
      base + "/loja",
      alterarModo
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ pagamentos: { site: modo.value, mesa: modo.value } }),
          }
        : {},
    );
    if (!r.ok) throw Error("Não foi possível iniciar o servidor de testes");
    const loja = await r.json();
    if (!alterarModo)
      modo.value =
        loja.pagamentos?.[
          adm ? "site" : pagina.value === "autoatendimento.html" ? "mesa" : "site"
        ] || "normal";
    let html = await (await fetch("../" + pagina.value)).text();
    if (atual !== versao) return;
    html = html.replace(
      /<script\s+src="https:\/\/www.gstatic.com\/firebasejs[^\"]*"(?:\s+defer)?\s*>\s*<\/script>/g,
      "",
    );
    const cfg = JSON.stringify({ teste, base, loja });
    const injecao =
      '<base href="' +
      new URL("../", location.href) +
      '"><script src="tests/firebase-ui-mock.js?cenario=normal&mesa=2"><\/script><script>(' +
      instalar.toString() +
      ")(" +
      cfg +
      ");<\/script>";
    frame.onload = () => {
      if (atual === versao) abrir.disabled = false;
    };
    frame.srcdoc = html.replace("<head>", "<head>" + injecao);
    document.title =
      "Pedrão · " +
      (adm ? "ADM" : pagina.value === "autoatendimento.html" ? "QR" : "Cliente") +
      " · teste";
  }
  abrir.onclick = () => frame.contentWindow.abrirConfiguracaoPagamentosUI();
  document.getElementById("tamanho").onclick = () => frame.classList.toggle("amplo");
  const novo = document.createElement("button");
  novo.textContent = "Recomeçar teste";
  novo.onclick = () => {
    localStorage.removeItem("pedrao-ensaio-integrado-v3");
    location.reload();
  };
  document.querySelector(".controles").append(novo);
  pagina.onchange = () => {
    const url = new URL(location.href);
    url.searchParams.set("pagina", pagina.value);
    history.replaceState(history.state, "", url);
    carregar().catch(erro);
  };
  modo.onchange = () => carregar(true).catch(erro);
  function erro(e) {
    document.getElementById("explicacao").textContent = e.message;
  }
  carregar().catch(erro);
})();
