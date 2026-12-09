/* Índice de consulta; nunca substitui os valores ou o histórico da venda. */
function instanteIndiceFinanceiroUI(v) {
  if (v == null || v === "") return NaN;
  return v?.toMillis ? v.toMillis() : typeof v === "number" ? v : Date.parse(v);
}
function diasIndiceFinanceiroUI(r) {
  const dias = new Set(
    (r.diasConsultaFinanceiro || []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
  );
  const incluir = (v) => {
    const ms = instanteIndiceFinanceiroUI(v);
    if (Number.isFinite(ms) && ms > 0)
      dias.add(new Date(ms - 14 * 3600000).toISOString().slice(0, 10));
  };
  for (const v of [
    r.criadoEmMs,
    r.dataMs,
    r.criadoEm,
    r.data,
    r.fechadoEm,
    r.pagamentoConfirmadoEm,
    r.pagoEm,
    r.solicitacaoFiscal?.solicitadoEm,
    r.solicitacaoFiscal?.solicitadaEm,
  ])
    incluir(v);
  for (const p of [...(r.pagamentos || []), ...(r.recebimentosPedido || [])]) {
    incluir(p.pagoEm);
    incluir(p.criadoEmMs);
  }
  return [...dias].sort();
}
function comIndiceFinanceiroUI(r) {
  return { ...r, diasConsultaFinanceiro: diasIndiceFinanceiroUI(r) };
}
async function consultarPeriodoIndiceFinanceiroUI(db, periodo) {
  const estado = await db.collection("config").doc("indiceFinanceiro").get();
  if (!estado.exists || estado.data().versao !== 1 || estado.data().pronto !== true)
    throw Object.assign(
      Error("Prepare o histórico financeiro uma vez antes de consultar os períodos."),
      { preparacaoFinanceiro: true },
    );
  const dias = [];
  for (let ms = periodo.inicio; ms < periodo.fim; ms += 86400000)
    dias.push(new Date(ms - 14 * 3600000).toISOString().slice(0, 10));
  if (!dias.length || dias.length > 366) throw Error("Selecione um período de até um ano.");
  async function carregar(colecao) {
    const mapa = new Map();
    for (let i = 0; i < dias.length; i += 30) {
      const s = await db
        .collection(colecao)
        .where("diasConsultaFinanceiro", "array-contains-any", dias.slice(i, i + 30))
        .get();
      for (const d of s.docs) mapa.set(d.id, d);
    }
    return mapa;
  }
  const [pedidos, comandas] = await Promise.all([carregar("pedidos"), carregar("comandas")]);
  // Vínculos podem ter sido criados em outra jornada. Buscar só os IDs necessários.
  const dependencias = new Map();
  const incluir = (mapa, colecao, id) => {
    if (
      typeof id !== "string" ||
      !id ||
      id.includes("/") ||
      mapa.has(id) ||
      dependencias.has(colecao + "/" + id)
    )
      return;
    dependencias.set(
      colecao + "/" + id,
      db
        .collection(colecao)
        .doc(id)
        .get()
        .then((d) => {
          if (d.exists) mapa.set(id, d);
        }),
    );
  };
  for (const d of [...pedidos.values()])
    incluir(comandas, "comandas", d.data().comandaId || d.data().vinculadoComanda);
  for (const d of [...comandas.values()]) incluir(pedidos, "pedidos", d.data().pedidoOrigemId);
  await Promise.all(dependencias.values());
  const resultado = [{ docs: [...pedidos.values()] }, { docs: [...comandas.values()] }];
  resultado.semData = Number(estado.data().semData || 0);
  return resultado;
}
if (typeof module !== "undefined")
  module.exports = {
    diasIndiceFinanceiroUI,
    comIndiceFinanceiroUI,
    consultarPeriodoIndiceFinanceiroUI,
  };
