/**
 * Simulação determinística de uso do QR. Executar com node tests/medir-uso-casinha.cjs.
 * Usa banco e PagBank fictícios, mas os serviços de mesa e pagamento do projeto.
 */
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const vm = require("node:vm");
const { criarBancoMedido } = require("./banco-medido.cjs");
const { criarEnsaio } = require("./pagamentos-fixture.cjs");
const { criarServicoMesaPublica } = require("../api/_lib/mesa-publica.cjs");
const { criarServicoPagamentosOnline } = require("../api/_lib/pagamentos-online.cjs");
const { criarServicoPedidoPublico } = require("../api/_lib/pedido-publico.cjs");
const { criarLimitadorPedido } = require("../api/_lib/pedido-publico-runtime.cjs");

const clientes = 100;
const pedidosPorCliente = 2;
const produtosAtivos = 63;
const adicionaisAtivos = 15;
const origemRede = "rede-ficticia-da-loja";
const assinatura = (texto) => crypto.createHash("sha256").update(texto).digest("hex");

async function simular(modo) {
  let em = Date.parse("2026-11-03T18:00:00Z");
  const agora = () => em;
  const { registros, pg, ordens, assinatura: assinarBanco } = criarEnsaio();
  registros.set("config/loja", { aberta: true, pagamentos: { site: "normal", mesa: modo } });
  pg.origem = "http://localhost";
  pg.teste = "a".repeat(32);
  for (let mesa = 1; mesa <= 20; mesa++) {
    registros.set("mesas/mesa-" + mesa, { numero: mesa, ocupada: false });
  }
  for (const [colecao, n] of [
    ["produtos", produtosAtivos],
    ["adicionais", adicionaisAtivos],
  ]) {
    const total = [...registros.keys()].filter((p) => p.startsWith(colecao + "/")).length;
    for (let i = total; i < n; i++)
      registros.set(colecao + "/carga-" + i, { nome: "Item de catálogo de teste", ativo: true });
  }
  const db = criarBancoMedido(Object.fromEntries(registros));
  const servicoPedidos = criarServicoPedidoPublico({
    db,
    auth: {},
    siteUrl: "https://pedrao.exemplo/",
    agora,
    consumirTentativa: criarLimitadorPedido(db),
  });
  const mesas = criarServicoMesaPublica({
    db,
    pedidos: servicoPedidos,
    auth: { createCustomToken: async () => "visita-ficticia" },
    agora,
    consumirTentativa: criarLimitadorPedido(db, {
      colecao: "authTentativasMesa",
      limites: [600, 300, 100],
    }),
  });
  const pagamentos = criarServicoPagamentosOnline({
    db,
    pedidos: servicoPedidos,
    equipe: {
      perfil: async () => ({ funcionario: { id: "ensaio", nome: "Atendente", admin: true } }),
    },
    pagbank: pg,
    agora,
    consumirTentativa: criarLimitadorPedido(db, {
      colecao: "authTentativasPagamento",
      limites: [3000, 300, 100],
    }),
  });
  const ctx = vm.createContext({ db });
  vm.runInContext(fs.readFileSync("js/mesas-limpeza.js", "utf8"), ctx);
  const lista = new Map();
  async function medir(nome, executar) {
    const antes = { ...db.medidas };
    const r = await executar();
    const resumo = lista.get(nome) || { vezes: 0, leituras: 0, gravacoes: 0, consultas: 0 };
    resumo.vezes++;
    resumo.leituras += db.medidas.leiturasMinimas - antes.leiturasMinimas;
    resumo.gravacoes += db.medidas.gravacoes - antes.gravacoes;
    resumo.consultas += db.medidas.consultas - antes.consultas;
    lista.set(nome, resumo);
    return r;
  }
  async function carregarCatalogo() {
    return Promise.all(
      ["produtos", "adicionais"].map((c) => db.collection(c).where("ativo", "==", true).get()),
    );
  }
  async function solicitar(visita, tipo) {
    const r = await medir(tipo === "conta" ? "Pedir a conta" : "Chamar atendente", () =>
      mesas.chamar({ ...visita, tipo }),
    );
    assert.equal(r.repetido, false, "A solicitação anterior já foi atendida");
    const chamado = [...db.dados]
      .reverse()
      .find(
        ([chave, dados]) =>
          chave.startsWith("chamadosMesa/") &&
          dados.mesaNumero === visita.mesa &&
          dados.status === "aberto",
      );
    assert.ok(chamado);
    await medir("Marcar chamado atendido", () =>
      db
        .collection("chamadosMesa")
        .doc(chamado[0].split("/")[1])
        .update({ status: "atendido", atendidoEmMs: em }),
    );
  }
  async function pagarOnline(visita, id, indice) {
    const estado = await medir("Abrir pagamento", () => pagamentos.estado(visita));
    assert.equal(estado.pedido.pedidoId, id);
    assert.ok(estado.pedido.saldo > 0);
    const { cobranca } = await medir("Criar cobrança Pix", () =>
      pagamentos.criarCobranca({
        ...visita,
        valor: estado.pedido.saldo,
        forma: "Pix",
        chaveCobranca: assinatura("pagamento|" + visita.segredo + "|" + indice),
      }),
    );
    await medir("Consulta enquanto aguarda", () => pagamentos.estado(visita));
    const ordem = ordens.get("ORDE_" + cobranca.id);
    const charge = ordem.charges[0];
    charge.status = "PAID";
    charge.paid_at = new Date(em).toISOString();
    charge.amount.summary.paid = charge.amount.value;
    const raw = JSON.stringify({ id: ordem.id });
    await medir("Confirmação do PagBank", () =>
      pagamentos.notificar({ raw, assinatura: assinarBanco(raw) }),
    );
    const final = await medir("Conferir ao voltar do banco", () => pagamentos.estado(visita));
    assert.equal(final.pedido.quitado, true);
    assert.equal(final.pedido.enviadoCozinha, true);
  }
  async function pagarDinheiro(visita, id) {
    const estado = await medir("Abrir pagamento", () => pagamentos.estado(visita));
    assert.equal(estado.pedido.pedidoId, id);
    const valor = estado.pedido.saldo;
    const { pedido } = await medir("Selecionar dinheiro no balcão", () =>
      pagamentos.balcao({ ...visita, valor }),
    );
    assert.equal(pedido.enviadoCozinha, false);
    const pendentes = await medir("Atendente abrir pagamentos pendentes", () =>
      pagamentos.pendentes({ authorization: "ensaio" }),
    );
    assert.ok(pendentes.pedidos.some((p) => p.pedidoId === id));
    const final = await medir("Atendente confirmar dinheiro recebido", () =>
      pagamentos.confirmarBalcao({
        authorization: "ensaio",
        pedidoId: id,
        forma: "Dinheiro",
        valor,
        chaveRecebimento: assinatura("recebimento|" + id),
      }),
    );
    assert.equal(final.pedido.quitado, true);
    assert.equal(final.pedido.enviadoCozinha, true);
    await medir("Conferir após o balcão", () => pagamentos.estado(visita));
  }
  async function fecharNoBalcaoNormal(sessao) {
    // Modelo do fechamento integral sem cadastro/cupom, com a rotina real de liberar a mesa.
    const refComanda = db.collection("comandas").doc(sessao.comandaId);
    const comanda = (await refComanda.get()).data();
    await db.runTransaction(async (t) => {
      t.update(refComanda, { status: "Fechada", valorPago: comanda.valorTotal, fechadoEm: em });
      t.update(db.collection("pedidos").doc(sessao.pedidoId), { valorPago: comanda.valorTotal });
    });
    await ctx.liberarMesaSemComandasAbertasOperacao(comanda.mesaId, comanda.mesa);
  }
  const casinha = typeof mesas.minhaMesa === "function";
  if (modo === "opcional" && !casinha)
    throw Error("O modo opcional com conta no fim exige a API nova da casinha.");
  for (let i = 0; i < clientes; i++) {
    // 100 visitas espaçadas em 6h40, fazendo rodízio nas mesmas 20 mesas.
    em += 4 * 60000;
    const visita = {
      mesa: (i % 20) + 1,
      nome: "Visita de teste " + i,
      origemRede,
      segredo: assinatura("visita|" + i),
    };
    await medir("Escanear QR", () => mesas.abrir({ mesa: visita.mesa, origemRede }));
    let { sessao } = await medir("Iniciar visita", () => mesas.iniciar(visita));
    await medir("Ler catálogo e adicionais", carregarCatalogo);
    for (let pedido = 0; pedido < pedidosPorCliente; pedido++) {
      if (!casinha && pedido > 0) {
        if (modo === "normal")
          await medir("Fechar comanda pelo painel", () => fecharNoBalcaoNormal(sessao));
        visita.segredo = assinatura("visita antiga|" + i + "|" + pedido);
        ({ sessao } = await medir("Iniciar segunda visita", () => mesas.iniciar(visita)));
        await medir("Reler catálogo na segunda visita", carregarCatalogo);
      }
      const envio = await medir(
        pedido === 0 ? "Enviar primeiro pedido" : "Enviar segundo pedido",
        () =>
          mesas.enviar({
            ...visita,
            chaveEnvio: assinatura("envio|" + i + "|" + pedido),
            itens: [{ produtoId: "bagunca", quantidade: 1, tipoCarne: "artesanal" }],
            valorTotalEsperado: 25,
          }),
      );
      sessao = envio.sessao;
      if (modo === "online_dinheiro" && pedido > 0) await pagarDinheiro(visita, sessao.pedidoId);
      else if (modo === "somente_online" || modo === "online_dinheiro")
        await pagarOnline(visita, sessao.pedidoId, pedido);
    }
    await solicitar(visita, "atendente");
    if (casinha) await medir("Consultar Minha Mesa novamente", () => mesas.minhaMesa(visita));
    if (modo === "normal") {
      await solicitar(visita, "conta");
      await medir("Fechar comanda pelo painel", () => fecharNoBalcaoNormal(sessao));
    } else if (modo === "opcional") {
      const conta = await medir("Preparar conta para pagar online", () =>
        mesas.prepararConta(visita),
      );
      const id = conta.pedidoId ?? conta.sessao?.pedidoId ?? sessao.pedidoId;
      await pagarOnline(visita, id, 0);
      await medir("Fechar comanda pelo painel", () => fecharNoBalcaoNormal(sessao));
    } else {
      await medir("Desocupar mesa depois de pagar", () =>
        pagamentos.desocuparMesa({ mesaId: "mesa-" + visita.mesa, authorization: "ensaio" }),
      );
    }
  }
  const total = { ...db.medidas };
  const catalogo = Object.fromEntries([...lista].filter(([nome]) => /catálogo/.test(nome)));
  const leiturasCatalogo = Object.values(catalogo).reduce((s, v) => s + v.leituras, 0);
  const producoes = [...db.dados.keys()].filter((k) => k.startsWith("filaCozinha/")).length;
  assert.equal(producoes, clientes * pedidosPorCliente, "Cada envio deve gerar um único lote");
  const chamados = [...db.dados.keys()].filter((k) => k.startsWith("chamadosMesa/")).length;
  assert.equal(chamados, modo === "normal" ? 2 * clientes : clientes);
  return {
    modo,
    fluxo: casinha ? "casinha" : "anterior",
    clientes,
    pedidos: clientes * pedidosPorCliente,
    documentosProducao: producoes,
    chamados,
    leituras: total.leiturasMinimas,
    leiturasCatalogo,
    gravacoes: total.gravacoes,
    consultas: total.consultas,
    // Incrementos de referência, fora do banco instrumentado de cada jornada.
    // Um leitor da fila e outro dos chamados, sem reconexão e sem filtros de regras.
    adicionaisPainelEstimados: {
      listenerChamados: 1 + chamados * 2,
      listenerCozinha: 1 + producoes * 3,
      marcarLotesProntos: { leituras: producoes, gravacoes: producoes },
    },
    etapas: Object.fromEntries(lista),
  };
}
async function main() {
  const modos = process.argv.slice(2);
  const relatorio = [];
  for (const modo of modos.length ? modos : ["normal", "somente_online", "online_dinheiro"])
    relatorio.push(await simular(modo));
  console.log(JSON.stringify(relatorio, null, 2));
}
if (require.main === module)
  main().catch((erro) => {
    console.error(erro);
    process.exitCode = 1;
  });
module.exports = { simular };
