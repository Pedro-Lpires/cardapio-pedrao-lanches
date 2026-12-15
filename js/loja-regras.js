/* Estado dos canais e horários da noite, compartilhado pelo navegador e pelo servidor. */
function dataLojaUI(em) {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Cuiaba",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(em));
  return ["year", "month", "day"].map((k) => p.find((v) => v.type === k).value).join("-");
}
function horariosPadraoLojaUI() {
  return Array.from({ length: 7 }, () => ({ ativo: true, abre: "18:00", fecha: "01:00" }));
}
function intervaloLojaUI(data, regra) {
  if (
    !regra?.ativo ||
    !/^\d{2}:\d{2}$/.test(regra.abre || "") ||
    !/^\d{2}:\d{2}$/.test(regra.fecha || "")
  )
    return null;
  const inicio = Date.parse(`${data}T${regra.abre}:00-04:00`);
  let fim = Date.parse(`${data}T${regra.fecha}:00-04:00`);
  if (!Number.isFinite(inicio) || !Number.isFinite(fim)) return null;
  if (fim <= inicio) fim += 86400000;
  return { inicio, fim };
}
function horarioDiaLojaUI(config, dia) {
  const especial = config.excecoes?.[dia];
  if (especial && !especial.herdarHorario) return especial;
  if (especial?.feriado && config.feriados?.horario) return config.feriados.horario;
  const semana = new Date(`${dia}T12:00:00-04:00`).getUTCDay();
  return (config.horarios || horariosPadraoLojaUI())[semana];
}
function noiteLojaUI(config = {}, em = Date.now()) {
  const hoje = dataLojaUI(em);
  for (const dia of [dataLojaUI(em - 86400000), hoje]) {
    const intervalo = intervaloLojaUI(dia, horarioDiaLojaUI(config, dia));
    if (intervalo && em >= intervalo.inicio && em < intervalo.fim) return { dia, ...intervalo };
  }
  return null;
}
function precosNoiteLojaUI(config = {}, em = Date.now()) {
  if (!config.feriados && !config.excecoes) return {};
  const noite = noiteLojaUI(config, em);
  if (!noite) return {};
  const especial = config.excecoes?.[noite.dia];
  const geral = especial?.feriado ? config.feriados?.precos : null;
  const precos = { ...geral, ...especial?.precos };
  if (especial?.feriado) precos.entrega = { ...precos.entrega, feriado: true };
  return precos;
}
function precificarProdutoLojaUI(produto, precos) {
  if (!precos) return produto;
  const especifico = precos.itens?.find((item) => item.id === produto.id);
  const centavos =
    especifico?.centavos ??
    (!precos.categoria || precos.categoria === produto.categoria ? precos.centavos : null);
  if (!Number.isSafeInteger(centavos) || !centavos || Math.abs(centavos) > 100000) return produto;
  const ajustado = { ...produto };
  for (const campo of ["preco", "precoIndustrial", "precoFrango", "precoFile"]) {
    const valor = Number(produto[campo]);
    if (Number.isFinite(valor) && valor > 0)
      ajustado[campo] = Math.max(1, Math.round(valor * 100) + centavos) / 100;
  }
  return ajustado;
}
function estadoCanalLojaUI(config = {}, canal = "site", em = Date.now()) {
  const manual = config.canais?.[canal];
  if (typeof manual === "boolean") return { aberta: manual, modo: "manual" };
  if (manual !== null) return { aberta: config.aberta !== false, modo: "manual" };
  const noite = noiteLojaUI(config, em);
  if (noite) return { aberta: true, modo: "programado", inicio: noite.inicio, fim: noite.fim };
  return { aberta: false, modo: "programado" };
}
function tipoPedidoDisponivelLojaUI(config = {}, tipo) {
  const chave = { Entrega: "entrega", Retirada: "retirada", Local: "local" }[tipo];
  return !!chave && config.tiposPedido?.[chave] !== false;
}
function modoPagamentoLojaUI(config = {}, canal = "site") {
  const modo = config.pagamentos?.[canal];
  return ["normal", "opcional", "online_dinheiro", "somente_online"].includes(modo)
    ? modo
    : "normal";
}
function exigePagamentoAntecipadoLojaUI(config = {}, canal = "site") {
  return ["online_dinheiro", "somente_online"].includes(modoPagamentoLojaUI(config, canal));
}
if (typeof module !== "undefined")
  module.exports = {
    dataLojaUI,
    horariosPadraoLojaUI,
    intervaloLojaUI,
    horarioDiaLojaUI,
    noiteLojaUI,
    precosNoiteLojaUI,
    precificarProdutoLojaUI,
    estadoCanalLojaUI,
    tipoPedidoDisponivelLojaUI,
    modoPagamentoLojaUI,
    exigePagamentoAntecipadoLojaUI,
  };
