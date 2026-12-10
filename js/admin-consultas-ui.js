async function chamarConsultasAdminUI(acao, dados = {}) {
  const protegida = typeof equipeProtegidaAtivaUI === "function" && equipeProtegidaAtivaUI();
  const usuario =
    protegida && typeof usuarioEquipeProtegidaUI === "function"
      ? await usuarioEquipeProtegidaUI()
      : null;
  if (protegida && !usuario) throw Error("Entre novamente com o acesso do proprietário.");
  const r = await fetch("/api/admin-consultas", {
    method: "POST",
    cache: "no-store",
    credentials: globalThis.firebaseConfigPreview ? "same-origin" : "omit",
    referrerPolicy: "no-referrer",
    headers: {
      "Content-Type": "application/json",
      ...(usuario ? { Authorization: "Bearer " + (await usuario.getIdToken()) } : {}),
    },
    body: JSON.stringify({ acao, ...dados }),
  });
  if (r.status === 404)
    throw Error("Publique também a API de consultas da administração para usar esta função.");
  const retorno = await r.json();
  if (!r.ok) throw Error(retorno.erro || "Não foi possível consultar esta área.");
  return retorno;
}
let preparandoHistoricoFinanceiroUI = false;
async function prepararHistoricoFinanceiroUI() {
  if (preparandoHistoricoFinanceiroUI || !financeiroLiberado) return;
  preparandoHistoricoFinanceiroUI = true;
  const botao = document.getElementById("preparar-historico-financeiro"),
    status = document.getElementById("financeiro-status");
  if (botao) botao.disabled = true;
  try {
    let estado;
    for (let i = 0; i < 10; i++) {
      estado = await chamarConsultasAdminUI("prepararFinanceiro");
      status.textContent = `Preparando histórico… ${estado.total} registro(s) conferido(s).`;
      if (estado.pronto) break;
    }
    if (estado.pronto) {
      if (botao) botao.hidden = true;
      await carregarFinanceiro();
    } else {
      status.textContent = `${estado.total} registro(s) conferido(s). Continue a preparação para concluir o histórico.`;
      if (botao) botao.textContent = "Continuar preparação do histórico";
    }
  } catch (e) {
    status.textContent = e.message;
  } finally {
    preparandoHistoricoFinanceiroUI = false;
    if (botao) botao.disabled = false;
  }
}
