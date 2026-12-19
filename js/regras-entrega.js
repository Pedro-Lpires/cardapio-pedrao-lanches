/* A mesma política é usada na tela e no servidor, sempre no horário de Cuiabá. */
function horarioNoturnoEntregaUI(em = Date.now()) {
  const hora = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Cuiaba",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(new Date(em)),
  );
  return hora >= 23 || hora < 6;
}
function tabelaPadraoEntregaUI() {
  return {
    dia: {
      faixas: { 2: 600, 3: 700, 4: 800, 5: 1000, 6: 1100, 7: 1300, 8: 1400, 9: 1500, 10: 1600 },
      porKm: 200,
    },
    noite: { faixas: { 2: 1000, 3: 1200, 4: 1500 }, limiteKm: 4 },
    fimSemana: 100,
    minimo: { acimaKm: 11, centavos: 5000 },
  };
}
function valorFaixaEntregaUI(km, faixas) {
  const chave = Object.keys(faixas || {})
    .map(Number)
    .sort((a, b) => a - b)
    .find((limite) => km <= limite);
  return [chave, faixas?.[chave]];
}
function conferirAlcanceEntregaUI(km, em = Date.now(), ajuste = null) {
  if (!Number.isFinite(km) || km < 0) throw Error("Confira a distância da entrega.");
  const especial = ajuste?.especial;
  const noturno = horarioNoturnoEntregaUI(em);
  const limite =
    especial?.limiteKm ??
    (noturno ? (ajuste?.padrao?.noite?.limiteKm ?? 4) : ajuste?.padrao?.dia?.limiteKm);
  if (especial?.ativa === false)
    throw Object.assign(Error("As entregas estão indisponíveis nesta noite."), {
      codigo: "ENTREGA_INDISPONIVEL",
    });
  if (Number.isFinite(limite) && km > limite)
    throw Object.assign(
      Error(
        especial?.limiteKm
          ? `Nesta noite entregamos até ${limite} km.`
          : noturno
            ? `Devido ao horário, entregamos até ${limite} km.`
            : `Nosso limite de entrega é de ${limite} km.`,
      ),
      { codigo: "LIMITE_ENTREGA", limiteKm: limite, distanciaKm: km },
    );
  return noturno;
}
function taxaEntregaRegraUI(km, em = Date.now(), ajuste = null) {
  const noturno = conferirAlcanceEntregaUI(km, em, ajuste);
  const especial = ajuste?.especial;
  const padrao = tabelaPadraoEntregaUI();
  const dia = { ...padrao.dia, ...ajuste?.padrao?.dia };
  const noite = { ...padrao.noite, ...ajuste?.padrao?.noite };
  if (especial?.modo === "faixas") {
    const [, valor] = valorFaixaEntregaUI(km, especial.faixas);
    return (valor ?? Math.round(km * (especial.porKm ?? dia.porKm))) / 100;
  }
  const aumento = especial?.modo === "acrescimo" ? especial.centavos : ajuste?.centavos;
  const [faixa, valorDia] = valorFaixaEntregaUI(km, dia.faixas);
  const [, valorNoite] = valorFaixaEntregaUI(km, noite.faixas);
  const valorExclusivo = noturno ? null : ajuste?.faixas?.[faixa];
  let taxa = Number.isSafeInteger(valorExclusivo)
    ? valorExclusivo
    : ((noturno ? valorNoite : valorDia) ?? valorDia ?? Math.round(km * dia.porKm));
  if (!Number.isSafeInteger(valorExclusivo) && Number.isSafeInteger(aumento)) taxa += aumento;
  if (noturno) return Math.max(0, taxa) / 100;
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Cuiaba",
    weekday: "short",
    day: "numeric",
    month: "numeric",
  }).formatToParts(new Date(em));
  const parte = (t) => partes.find((p) => p.type === t)?.value;
  const feriados = [
    "1/1",
    "3/4",
    "8/4",
    "21/4",
    "1/5",
    "4/6",
    "7/9",
    "12/10",
    "2/11",
    "15/11",
    "20/11",
    "25/12",
  ];
  if (
    ["Sat", "Sun"].includes(parte("weekday")) ||
    feriados.includes(parte("day") + "/" + parte("month")) ||
    ajuste?.feriado === true
  )
    taxa += ajuste?.padrao?.fimSemana ?? padrao.fimSemana;
  return Math.max(0, taxa) / 100;
}
function minimoEntregaAplicavelUI(km, ajuste) {
  const regra =
    ajuste?.especial?.minimo !== undefined
      ? ajuste.especial.minimo
      : ajuste?.padrao?.minimo !== undefined
        ? ajuste.padrao.minimo
        : tabelaPadraoEntregaUI().minimo;
  if (
    !Number.isSafeInteger(regra?.centavos) ||
    regra.centavos <= 0 ||
    !Number.isFinite(regra.acimaKm) ||
    regra.acimaKm < 0 ||
    (regra.acimaKm !== 0 && km <= regra.acimaKm)
  )
    return null;
  return regra;
}
function avisoMinimoEntregaUI(km, ajuste) {
  const regra = minimoEntregaAplicavelUI(km, ajuste);
  if (!regra) return "";
  const valor = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })
    .format(regra.centavos / 100)
    .replace(/\s/g, " ");
  const faixa =
    regra.acimaKm === 0
      ? "Para entrega"
      : `Para entregas acima de ${regra.acimaKm.toLocaleString("pt-BR")} km`;
  return `${faixa}, a compra mínima é ${valor} em itens antes dos descontos, sem contar o frete.`;
}
function validarMinimoEntregaUI(km, valorProdutos, ajuste) {
  const regra = minimoEntregaAplicavelUI(km, ajuste);
  if (regra && Math.round(Number(valorProdutos || 0) * 100) < regra.centavos)
    throw Error(avisoMinimoEntregaUI(km, ajuste));
}
if (typeof module !== "undefined" && module.exports)
  module.exports = {
    horarioNoturnoEntregaUI,
    tabelaPadraoEntregaUI,
    conferirAlcanceEntregaUI,
    taxaEntregaRegraUI,
    minimoEntregaAplicavelUI,
    avisoMinimoEntregaUI,
    validarMinimoEntregaUI,
  };
