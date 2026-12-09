const cents = (v) => Math.round(Number(v || 0) * 100);

function criarRateio(pesoRestante, restanteAntes, restanteDepois) {
  return (valor) => {
    if (!pesoRestante) return 0;
    const peso = cents(valor);
    const inicial = Math.round((restanteAntes * peso) / pesoRestante);
    const final = Math.round((restanteDepois * peso) / pesoRestante);
    pesoRestante -= peso;
    restanteAntes -= inicial;
    restanteDepois -= final;
    return (final - inicial) / 100;
  };
}

// Rateia o acumulado em centavos para que as parcelas e a quitação fechem.
function ratearRecebimento(pedido, recebimento, pagoAntes) {
  const total = cents(pedido.valorTotal);
  const antes = Math.min(total, pagoAntes);
  const depois = Math.min(total, antes + cents(recebimento.valor));
  const itens = pedido.itens || [];
  const bruto = itens.reduce(
    (s, i) => s + cents(i.subtotal) + cents(i.totalMolhosPagos),
    cents(pedido.taxaEntrega),
  );
  const proporcional = (valor, pago) => (total ? Math.round((valor * pago) / total) : 0);
  const descontos = [
    pedido.descontoCupom,
    pedido.descontoFidelidade,
    pedido.descontoCreditoEntrega,
  ];
  const totalDescontos = descontos.reduce((s, valor) => s + cents(valor), 0);
  const descontoAntes = proporcional(totalDescontos, antes);
  const descontoDepois = proporcional(totalDescontos, depois);
  const ajuste = total - (bruto - totalDescontos);
  const ajusteAntes = proporcional(ajuste, antes);
  const ajusteDepois = proporcional(ajuste, depois);
  const desconto = criarRateio(totalDescontos, descontoAntes, descontoDepois);
  const parcela = criarRateio(
    bruto,
    antes + descontoAntes - ajusteAntes,
    depois + descontoDepois - ajusteDepois,
  );
  const taxaEntrega = parcela(pedido.taxaEntrega);
  const itensFinanceiro = itens.map((i) => ({
    ...i,
    subtotal: parcela(i.subtotal),
    totalMolhosPagos: parcela(i.totalMolhosPagos),
  }));
  const [descontoCupom, descontoFidelidade, descontoCreditoEntrega] = descontos.map(desconto);
  return {
    ...recebimento,
    itensFinanceiro,
    itens: itensFinanceiro,
    taxaEntrega,
    descontoCupom,
    descontoFidelidade,
    descontoCreditoEntrega,
    ajusteArredondamento: (ajusteDepois - ajusteAntes) / 100,
  };
}
function recebimentosRevisados(pedido, anteriores = []) {
  let pagoAntes = 0;
  return anteriores.map((r) => {
    const revisado = ratearRecebimento(pedido, r, pagoAntes);
    pagoAntes += cents(r.valor);
    return revisado;
  });
}
module.exports = { ratearRecebimento, recebimentosRevisados };
