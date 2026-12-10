const { ErroRecuperacao } = require("./recuperacao-acesso.cjs");
const { calcularCupomRankUI, resolverCupomRankUI } = require("../../js/cupons-rank.js");
const { nivelRankMensalUI } = require("../../js/rank-mensal.js");

const centavos = (v) => Math.round(Number(v || 0) * 100);
const conflito = (mensagem) => new ErroRecuperacao(409, mensagem);
const bonusMesa = 1000;

function pedidoQr(pedido) {
  return pedido.origem === "autoatendimento" && pedido.tipo === "Local" && !!pedido.mesa;
}

function codigoMesa(valor) {
  if (typeof valor !== "string" || !/^[A-Z0-9_-]{0,60}$/.test(valor.trim().toUpperCase()))
    throw new ErroRecuperacao(400, "Código do cupom inválido.");
  return valor.trim().toUpperCase();
}

async function conferirBeneficiosMesa({ db, t, pedido, codigo, em }) {
  const subtotal = centavos(pedido.valorAntesDesconto ?? pedido.valorTotal);
  const clienteRef = pedido.clienteId
    ? db.collection("clientes").doc(String(pedido.clienteId))
    : null;
  const cupomRef = codigo ? db.collection("cuponsDesconto").doc(codigo) : null;
  const vinculoRef = clienteRef && codigo ? clienteRef.collection("cupons").doc(codigo) : null;
  const [cs, us, vs] = await Promise.all([
    clienteRef ? t.get(clienteRef) : null,
    cupomRef ? t.get(cupomRef) : null,
    vinculoRef ? t.get(vinculoRef) : null,
  ]);
  const cliente =
    pedido.clienteAuthUid && cs?.exists && cs.data().authUid === pedido.clienteAuthUid
      ? cs.data()
      : null;
  const vinculo = cliente && vs?.exists ? vs.data() : null;
  let cupom = null;
  let descontoCupom = 0;
  if (codigo) {
    const original = us?.data();
    if (
      !original ||
      original.ativo !== true ||
      original.usadoEm ||
      (vinculo && (vinculo.ativo === false || !(Number(vinculo.usosRestantes) > 0))) ||
      (Array.isArray(original.clientesPermitidos) &&
        !original.clientesPermitidos.includes(cliente ? String(pedido.clienteId) : ""))
    )
      throw conflito("Cupom indisponível para este pedido ou esta conta.");
    try {
      cupom = resolverCupomRankUI(original, cliente, (c) => nivelRankMensalUI(c, em));
      descontoCupom = centavos(
        calcularCupomRankUI(cupom, { base: subtotal / 100, taxa: 0, itens: pedido.itens }).desconto,
      );
    } catch (e) {
      throw conflito(e.message);
    }
  }
  const descontoFidelidade =
    cliente?.fidelidadeAtiva === true &&
    centavos(cliente.bonusDisponivel) >= bonusMesa &&
    subtotal - descontoCupom >= bonusMesa
      ? bonusMesa
      : 0;
  return {
    cotacao: {
      subtotal,
      codigo,
      descontoCupom,
      descontoFidelidade,
      total: subtotal - descontoCupom - descontoFidelidade,
    },
    cliente,
    clienteRef,
    cupom,
    cupomRef,
    vinculo,
    vinculoRef,
  };
}

function beneficiosIguais(a, b) {
  return (
    !!a &&
    ["subtotal", "codigo", "descontoCupom", "descontoFidelidade", "total"].every(
      (k) => a[k] === b[k],
    )
  );
}

// A consulta de um preço não toma saldo do cliente nem consome cupom. Só a primeira
// tentativa confirmada reserva os benefícios, na transação que cria o pagamento.
async function prepararReservaMesa({ db, t, ref, pedido, em }) {
  const previa = pedido.beneficiosMesaCotados;
  if (!pedidoQr(pedido) || !previa || pedido.beneficiosMesaReservados)
    return { patch: {}, salvar() {} };
  const conferido = await conferirBeneficiosMesa({ db, t, pedido, codigo: previa.codigo, em });
  const { cotacao, cliente, clienteRef, cupom, cupomRef, vinculo, vinculoRef } = conferido;
  if (!beneficiosIguais(previa, cotacao))
    throw conflito("Os benefícios mudaram. Confira o cupom e o valor antes de pagar.");
  const { descontoCupom, descontoFidelidade, subtotal, total } = cotacao;
  if (!descontoCupom && !descontoFidelidade) return { patch: {}, salvar() {} };
  const patch = {
    beneficiosMesaCotados: null,
    beneficiosMesaReservados: true,
    valorAntesDesconto: subtotal / 100,
    valorTotal: total / 100,
    saldoPendente: total / 100,
    descontoCupom: descontoCupom / 100,
    descontoFidelidade: descontoFidelidade / 100,
    cupomDescontoCodigo: cotacao.codigo,
    cupomVinculoConsumido: !!vinculo,
    fidelidadeReserva: descontoFidelidade
      ? { centavos: descontoFidelidade, status: "reservado", reservadoEm: em }
      : null,
  };
  return {
    patch,
    salvar() {
      if (descontoFidelidade)
        t.update(clienteRef, {
          bonusDisponivel: (centavos(cliente.bonusDisponivel) - descontoFidelidade) / 100,
        });
      if (cupom?.uso === "unico")
        t.update(cupomRef, {
          ativo: false,
          usadoEm: em,
          usadoPor: cliente ? pedido.clienteId : "",
          origemUso: ref.path,
        });
      if (vinculo)
        t.update(vinculoRef, { usosRestantes: Number(vinculo.usosRestantes) - 1, ultimoUsoEm: em });
    },
  };
}

async function prepararLiberacaoMesa({ db, t, ref, pedido }) {
  if (!pedido.beneficiosMesaReservados)
    return { patch: { beneficiosMesaCotados: null }, salvar() {} };
  const codigo = pedido.cupomDescontoCodigo;
  const clienteRef = pedido.clienteId
    ? db.collection("clientes").doc(String(pedido.clienteId))
    : null;
  const cupomRef = codigo ? db.collection("cuponsDesconto").doc(codigo) : null;
  const vinculoRef =
    clienteRef && codigo && pedido.cupomVinculoConsumido
      ? clienteRef.collection("cupons").doc(codigo)
      : null;
  const bonus =
    pedido.fidelidadeReserva?.status === "reservado" ? pedido.fidelidadeReserva.centavos : 0;
  const [cliente, cupom, vinculo] = await Promise.all([
    bonus && clienteRef ? t.get(clienteRef) : null,
    cupomRef ? t.get(cupomRef) : null,
    vinculoRef ? t.get(vinculoRef) : null,
  ]);
  if (bonus && (!cliente?.exists || cliente.data().authUid !== pedido.clienteAuthUid))
    throw conflito("Não foi possível devolver a fidelidade. Peça ajuda à equipe.");
  const patch = {
    beneficiosMesaCotados: null,
    beneficiosMesaReservados: false,
    valorTotal: pedido.valorAntesDesconto,
    saldoPendente: pedido.valorAntesDesconto,
    descontoCupom: 0,
    descontoFidelidade: 0,
    cupomDescontoCodigo: "",
    cupomVinculoConsumido: false,
    fidelidadeReserva: null,
  };
  return {
    patch,
    salvar() {
      if (bonus)
        t.update(clienteRef, {
          bonusDisponivel: (centavos(cliente.data().bonusDisponivel) + bonus) / 100,
        });
      if (cupom?.data()?.origemUso === ref.path)
        t.update(cupomRef, { ativo: true, usadoEm: null, usadoPor: "", origemUso: "" });
      if (vinculo?.exists)
        t.update(vinculoRef, { usosRestantes: Number(vinculo.data().usosRestantes) + 1 });
    },
  };
}

module.exports = {
  pedidoQr,
  codigoMesa,
  conferirBeneficiosMesa,
  beneficiosIguais,
  prepararReservaMesa,
  prepararLiberacaoMesa,
};
