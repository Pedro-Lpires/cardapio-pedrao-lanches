/* Cada revisão tem sua URL. O Firestore informa quando trocar de revisão. */
let cacheCardapioPublicoUI;
function carregarCacheCardapioPublicoUI(versao = "inicial") {
  if (cacheCardapioPublicoUI?.versao === versao) return cacheCardapioPublicoUI.promessa;
  const controlador = typeof AbortController === "function" ? new AbortController() : null;
  let timer;
  const prazo = new Promise((_, rejeitar) => {
    timer = setTimeout(() => {
      rejeitar(Error("Tempo de carregamento do cardápio esgotado."));
      controlador?.abort();
    }, 5000);
  });
  const consulta = fetch("/api/cardapio-publico?v=" + encodeURIComponent(versao), {
    credentials: globalThis.firebaseConfigPreview ? "same-origin" : "omit",
    signal: controlador?.signal,
  }).then(async (res) => {
    if (!res.ok) throw Error("A versão do cardápio mudou ou está indisponível.");
    const dados = await res.json();
    if (
      dados.versao !== versao ||
      !Array.isArray(dados.produtos) ||
      !Array.isArray(dados.adicionais)
    )
      throw Error("Cardápio incompleto.");
    const snapshot = (itens) => {
      const docs = itens.map(({ id, ...item }) => ({ id, data: () => item }));
      return { docs, forEach: (fn) => docs.forEach(fn) };
    };
    return { produtos: snapshot(dados.produtos), adicionais: snapshot(dados.adicionais) };
  });
  const promessa = Promise.race([consulta, prazo])
    .finally(() => clearTimeout(timer))
    .catch((erro) => {
      if (cacheCardapioPublicoUI?.promessa === promessa) cacheCardapioPublicoUI = null;
      throw erro;
    });
  cacheCardapioPublicoUI = { versao, promessa };
  return promessa;
}
