// Contagem de documentos e consultas em memoria; nao simula faturamento de indices/regras.
function criarBancoMedido(inicial = {}) {
  const dados = new Map(Object.entries(structuredClone(inicial)));
  let sequencia = 0;
  const medidas = { consultas: 0, documentos: 0, leiturasMinimas: 0, gravacoes: 0 };
  const registrar = (docs) => {
    medidas.consultas++;
    medidas.documentos += docs.length;
    medidas.leiturasMinimas += Math.max(1, docs.length);
  };
  const snap = (path) => ({
    id: path.split("/").at(-1),
    ref: ref(path),
    exists: dados.has(path),
    data: () => structuredClone(dados.get(path)),
  });
  const ref = (path) => ({
    path,
    id: path.split("/").at(-1),
    collection: (nome) => query(path + "/" + nome),
    get: async () => {
      registrar(dados.has(path) ? [path] : []);
      return snap(path);
    },
    update: async (patch) => {
      medidas.gravacoes++;
      dados.set(path, { ...dados.get(path), ...structuredClone(patch) });
    },
    set: async (valor, opts) => {
      medidas.gravacoes++;
      dados.set(
        path,
        opts?.merge ? { ...dados.get(path), ...structuredClone(valor) } : structuredClone(valor),
      );
    },
  });
  function query(path, filtros = [], limite = Infinity, ordem, cursor) {
    const q = {
      doc: (id = "medido-" + ++sequencia) => ref(path + "/" + id),
      where: (campo, op, valor) =>
        query(path, [...filtros, [campo, op, valor]], limite, ordem, cursor),
      limit: (n) => query(path, filtros, n, ordem, cursor),
      orderBy: (campo, direcao) => query(path, filtros, limite, [campo, direcao], cursor),
      startAfter: (doc) => query(path, filtros, limite, ordem, doc.ref?.path || doc.id),
      get: async () => {
        let encontrados = [...dados].filter(
          ([p, d]) =>
            (path.startsWith("**/")
              ? p.split("/").at(-2) === path.slice(3)
              : p.startsWith(path + "/") && p.split("/").length === path.split("/").length + 1) &&
            filtros.every(([k, op, v]) => {
              if (op === "==") return d[k] === v;
              if (op === ">=") return d[k] >= v;
              if (op === "<") return d[k] < v;
              if (op === "array-contains-any")
                return Array.isArray(d[k]) && d[k].some((x) => v.includes(x));
              throw Error("Operador nao instrumentado: " + op);
            }),
        );
        encontrados.sort(([a, x], [b, y]) =>
          ordem
            ? (x[ordem[0]] < y[ordem[0]]
                ? -1
                : x[ordem[0]] > y[ordem[0]]
                  ? 1
                  : a.localeCompare(b)) * (ordem[1] === "desc" ? -1 : 1)
            : a.localeCompare(b),
        );
        if (cursor)
          encontrados = encontrados.slice(
            encontrados.findIndex(([p]) =>
              cursor.includes("/") ? p === cursor : p.split("/").at(-1) === cursor,
            ) + 1,
          );
        encontrados = encontrados.slice(0, limite).map(([p]) => snap(p));
        registrar(encontrados);
        return {
          docs: encontrados,
          size: encontrados.length,
          empty: !encontrados.length,
          forEach: (fn) => encontrados.forEach(fn),
        };
      },
      onSnapshot: (cb) => {
        q.get().then(cb);
        return () => {};
      },
    };
    return q;
  }
  return {
    dados,
    medidas,
    collection: query,
    collectionGroup: (nome) => query("**/" + nome),
    zerar() {
      for (const k of Object.keys(medidas)) medidas[k] = 0;
    },
    runTransaction: async (fn) => {
      const escritas = [];
      const r = await fn({
        get: (r) => r.get(),
        update: (r, p) => escritas.push(() => r.update(p)),
        set: (r, p, o) => escritas.push(() => r.set(p, o)),
      });
      for (const escrever of escritas) await escrever();
      return r;
    },
  };
}
module.exports = { criarBancoMedido };
