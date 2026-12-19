const { criarDbOperacaoRest } = require("./_lib/operacao-firestore-rest.cjs");
const { configurado, obterPlataformaAcesso } = require("./_lib/recuperacao-runtime.cjs");

const versaoValida = /^(?:inicial|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/;
let banco;
function bancoCatalogo() {
  if (!banco) {
    const { app, conta } = obterPlataformaAcesso();
    banco = criarDbOperacaoRest({
      projectId: conta.project_id,
      obterToken: () => app.options.credential.getAccessToken(),
      colecoes: ["config", "produtos", "adicionais"],
    });
  }
  return banco;
}

function criarHandlerCardapioPublico({ obterBanco = bancoCatalogo, pronto = configurado } = {}) {
  const emCurso = new Map();
  let ultimo;
  async function carregar(db, versao) {
    const ref = db.collection("config").doc("loja");
    const versaoAtual = async () => (await ref.get()).data()?.versaoCatalogo || "inicial";
    if ((await versaoAtual()) !== versao) return null;
    const [produtos, adicionais] = await Promise.all(
      ["produtos", "adicionais"].map((colecao) =>
        db.collection(colecao).where("ativo", "==", true).get(),
      ),
    );
    // A revisão e os produtos são gravados juntos pelo ADM.
    if ((await versaoAtual()) !== versao) return null;
    const itens = (snap) => snap.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
    return {
      versao,
      produtos: itens(produtos).filter((p) => !p.somenteAtendente),
      adicionais: itens(adicionais).filter((a) => !a.esgotado),
    };
  }
  return async (req, res) => {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    const responder = (status, dados) => {
      res.statusCode = status;
      res.end(JSON.stringify(dados));
    };
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return responder(405, { erro: "Método indisponível." });
    }
    const params = new URL(req.url, "http://localhost").searchParams;
    const versao = params.get("v");
    if ([...params].length !== 1 || !versaoValida.test(versao || ""))
      return responder(400, { erro: "Versão do cardápio inválida." });
    if (!pronto()) return responder(503, { erro: "Cardápio indisponível." });

    try {
      let dados = ultimo?.versao === versao ? ultimo.dados : null;
      if (!dados) {
        if (!emCurso.has(versao)) {
          emCurso.set(
            versao,
            carregar(obterBanco(), versao).finally(() => emCurso.delete(versao)),
          );
        }
        dados = await emCurso.get(versao);
        if (!dados) return responder(409, { erro: "O cardápio foi atualizado." });
        ultimo = { versao, dados };
      }
      res.setHeader("Cache-Control", "public, max-age=86400, immutable");
      res.setHeader("Vercel-CDN-Cache-Control", "public, s-maxage=86400");
      return responder(200, dados);
    } catch {
      return responder(503, { erro: "Não foi possível carregar o cardápio." });
    }
  };
}

module.exports = criarHandlerCardapioPublico();
module.exports.criarHandlerCardapioPublico = criarHandlerCardapioPublico;
