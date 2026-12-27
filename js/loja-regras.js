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
function cardapioNoiteLojaUI(config = {}, em = Date.now()) {
  if (!config.excecoes) return null;
  const noite = noiteLojaUI(config, em);
  const cardapio = config.excecoes[noite?.dia]?.cardapio;
  return Array.isArray(cardapio) ? cardapio : null;
}
function turnosCardapioLojaUI(config = {}, em = Date.now()) {
  if (!config.excecoes) return [];
  const turnos = [-86400000, 0, 86400000].flatMap((deslocamento) => {
    const dia = dataLojaUI(em + deslocamento);
    const intervalo = intervaloLojaUI(dia, horarioDiaLojaUI(config, dia));
    if (!intervalo || intervalo.fim <= em) return [];
    const cardapio = config.excecoes[dia]?.cardapio;
    const precos = precosNoiteLojaUI(config, intervalo.inicio).produtos;
    return [
      {
        ...intervalo,
        cardapio: Array.isArray(cardapio) ? cardapio : null,
        ...(precos ? { precos } : {}),
      },
    ];
  });
  return turnos.some((turno) => turno.cardapio || turno.precos) ? turnos : [];
}
const camposCarneLojaUI = {
  artesanal: ["preco", "Artesanal"],
  industrial: ["precoIndustrial", "Industrial"],
  frango: ["precoFrango", "Frango"],
  file: ["precoFile", "Filé"],
};
function variantesCarneLojaUI(produto, permitidas = produto.variantesDaData) {
  const categoria = String(produto.categoria || "").toLowerCase();
  if (categoria && !["lanches", "combos"].includes(categoria)) return [];
  const principal = produto.tipoBase === "hamburguer" ? "artesanal" : produto.tipoBase;
  return Object.entries(camposCarneLojaUI)
    .map(([valor, [campo, nome]]) => ({ valor, nome, preco: Number(produto[campo]) || 0 }))
    .filter(
      ({ valor, preco }) =>
        preco > 0 &&
        (!produto.opcoes || produto.opcoes[valor] === true) &&
        (!permitidas || permitidas.includes(valor)),
    )
    .sort((a, b) => Number(b.valor === principal) - Number(a.valor === principal));
}
function chaveCarneLojaUI(tipo) {
  return String(tipo || "")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/^file mignon$/, "file");
}
function tipoCarneComponenteComboLojaUI(componente, escolha, tipoBase) {
  if (!escolha || componente.categoria !== "lanches") return componente;
  const fixa = chaveCarneLojaUI(componente.tipoCarne);
  if (["frango", "file"].includes(fixa) && fixa !== tipoBase) return componente;
  return { ...componente, tipoCarne: escolha.nome };
}
function idItemAgendaLojaUI(item) {
  return typeof item === "string" ? item : item?.id;
}
function itemCardapioLojaUI(produto, cardapio) {
  return cardapio?.find((item) => idItemAgendaLojaUI(item) === (produto.produtoId || produto.id));
}
function produtoNoCardapioLojaUI(produto, cardapio) {
  return !Array.isArray(cardapio) || !!itemCardapioLojaUI(produto, cardapio);
}
function varianteNoCardapioLojaUI(produto, cardapio, tipo = produto.tipoCarne || produto.tipo) {
  const item = itemCardapioLojaUI(produto, cardapio);
  return (
    !Array.isArray(cardapio) ||
    (!!item && (!Array.isArray(item.variantes) || item.variantes.includes(chaveCarneLojaUI(tipo))))
  );
}
function produtoDaDataLojaUI(produto, cardapio, precos) {
  if (!produtoNoCardapioLojaUI(produto, cardapio)) return null;
  const variantes = itemCardapioLojaUI(produto, cardapio)?.variantes;
  const ajustado = precificarProdutoLojaUI(produto, precos);
  if (!Array.isArray(variantes)) return ajustado;
  const habilitadas = variantesCarneLojaUI(ajustado, variantes).map(({ valor }) => valor);
  return habilitadas.length ? { ...ajustado, variantesDaData: habilitadas } : null;
}
function regraEntregaDataLojaUI(config = {}, em = Date.now()) {
  if (!config.excecoes) return null;
  const noite = noiteLojaUI(config, em);
  return config.excecoes[noite?.dia]?.entrega || null;
}
function politicaEntregaLojaUI(config = {}, em = Date.now()) {
  const especial = regraEntregaDataLojaUI(config, em);
  const anterior = precosNoiteLojaUI(config, em).entrega;
  return {
    ...(especial ? { feriado: anterior?.feriado } : anterior),
    padrao: config.entregaPadrao,
    especial,
  };
}
function precificarProdutoLojaUI(produto, precos) {
  if (!precos) return produto;
  const especifico = precos.itens?.find((item) => item.id === produto.id);
  const centavos =
    especifico?.centavos ??
    (!precos.categoria || precos.categoria === produto.categoria ? precos.centavos : null);
  let ajustado = produto;
  for (const [tipo, [campo]] of Object.entries(camposCarneLojaUI)) {
    const ajuste = especifico?.variantes?.[tipo] ?? centavos;
    if (!Number.isSafeInteger(ajuste) || !ajuste || Math.abs(ajuste) > 100000) continue;
    const valor = Number(produto[campo]);
    if (Number.isFinite(valor) && valor > 0) {
      if (ajustado === produto) ajustado = { ...produto };
      ajustado[campo] = Math.max(1, Math.round(valor * 100) + ajuste) / 100;
    }
  }
  return ajustado;
}
function adicionalPermitidoProdutoLojaUI(produto, adicional) {
  return (
    produto?.permiteAdicionais !== false &&
    (produto?.modoAdicional !== "selecionar" ||
      !!produto.adicionaisPermitidos?.includes(adicional.id))
  );
}
function precoAdicionalProdutoLojaUI(produto, adicional) {
  const precos = produto?.precosAdicionais;
  const especial = precos && Object.hasOwn(precos, adicional.id) ? precos[adicional.id] : undefined;
  return Number.isFinite(especial) && especial >= 0 && especial <= 100000
    ? especial
    : adicional.preco;
}
function estadoCanalLojaUI(config = {}, canal = "site", em = Date.now()) {
  const manual = config.canais?.[canal];
  if (typeof manual === "boolean") return { aberta: manual, modo: "manual" };
  if (manual !== null) return { aberta: config.aberta !== false, modo: "manual" };
  const noite = noiteLojaUI(config, em);
  if (noite) return { aberta: true, modo: "programado", inicio: noite.inicio, fim: noite.fim };
  return { aberta: false, modo: "programado" };
}
function tipoPedidoDisponivelLojaUI(config = {}, tipo, em = Date.now()) {
  const chave = { Entrega: "entrega", Retirada: "retirada", Local: "local" }[tipo];
  const especial = chave === "entrega" ? regraEntregaDataLojaUI(config, em)?.ativa : null;
  if (typeof especial === "boolean") return especial;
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
    cardapioNoiteLojaUI,
    turnosCardapioLojaUI,
    variantesCarneLojaUI,
    chaveCarneLojaUI,
    tipoCarneComponenteComboLojaUI,
    produtoNoCardapioLojaUI,
    varianteNoCardapioLojaUI,
    produtoDaDataLojaUI,
    politicaEntregaLojaUI,
    precificarProdutoLojaUI,
    precoAdicionalProdutoLojaUI,
    estadoCanalLojaUI,
    tipoPedidoDisponivelLojaUI,
    modoPagamentoLojaUI,
    exigePagamentoAntecipadoLojaUI,
  };
