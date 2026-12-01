"use strict";
/* Telas do módulo Família: finanças pessoais por titular (Josias), consulta autorizada do parceiro e Nossa Casa.
   Usa as utilidades de app.js (sb, esc, brl, abrirJanela...), que já existem quando estas funções rodam.
   Nada aqui lê tabelas da empresa: só fam_*, pf_*, casa_* e a função fam_pessoal_legado. */
const FamApp = (function () {
  const F = window.Familia;
  let FD = vazioFD(), FL = {}, ativo = false, chaveLocal = "";
  function vazioFD() {
    return { ok: false, faltaBanco: false, uid: null, eu: null, parceiro: null, membros: [], casal: [], casa: null, comps: [], convites: [],
      contas: [], cats: [], movs: [], evid: [], pagar: [], metas: [], orc: [], imps: [], despesas: [], acertos: [], objetivos: [], contribs: [], legado: [], legadoMes: null };
  }
  const salvarFL = () => gravar(chaveLocal, FL);
  const hoje = () => hojeS();
  const mesDe = () => FL.mes || hoje().slice(0, 7);
  const perMes = () => [mesDe() + "-01", fimMes(mesDe())];
  const nomeDe = uid => { const m = FD.membros.find(x => x.user_id === uid); return m ? m.nome : "?"; };
  const catNome = id => ((FD.cats.find(c => c.id === id)) || {}).nome || "Sem categoria";
  const contaNome = id => ((FD.contas.find(c => c.id === id)) || {}).nome || "Sem conta";
  const meus = l => l.filter(x => x.titular_id === FD.uid);
  const doParceiro = l => FD.parceiro ? l.filter(x => x.titular_id === FD.parceiro.user_id) : [];
  const ehLegado = uid => !!(FD.membros.find(m => m.user_id === uid) || {}).legado_fin;
  let fmsg = "", ferro = "", ocupado = false;

  /* ---------- carregar ---------- */
  async function carregar() {
    const u = (await sb.auth.getUser()).data.user;
    if (!u) return false;
    FD.uid = u.id;
    const m = await sb.from("fam_membros").select("*");
    if (m.error) { FD.faltaBanco = /relation|does not exist|schema cache/i.test(m.error.message || ""); FD.ok = false; return false; }
    FD.membros = m.data || []; FD.eu = FD.membros.find(x => x.user_id === u.id) || null;
    if (!FD.eu) { FD.ok = false; return false; }
    const q = await Promise.all([
      sb.from("fam_casal").select("*").order("criado_em", { ascending: false }),
      sb.from("fam_compartilhamentos").select("*"),
      sb.from("pf_contas").select("*").order("nome"),
      sb.from("pf_categorias").select("*").order("ordem"),
      sb.from("pf_movimentos").select("*").order("quando", { ascending: false }).limit(5000),
      sb.from("pf_evidencias").select("*"),
      sb.from("pf_contas_pagar").select("*").order("vencimento"),
      sb.from("pf_metas").select("*"),
      sb.from("pf_orcamentos").select("*"),
      sb.from("pf_importacoes").select("*").order("criado_em", { ascending: false }),
      sb.from("casa_despesas").select("*").order("quando", { ascending: false }),
      sb.from("casa_acertos").select("*").order("quando", { ascending: false }),
      sb.from("casa_objetivos").select("*"),
      sb.from("casa_contribuicoes").select("*"),
      FD.eu.legado_fin ? sb.from("fam_convites").select("*") : Promise.resolve({ data: [] })
    ]);
    const e = q.find(x => x.error);
    if (e) { ferro = falhou(e.error, "carregar a família"); return false; }
    [FD.casal, FD.comps, FD.contas, FD.cats, FD.movs, FD.evid, FD.pagar, FD.metas, FD.orc, FD.imps, FD.despesas, FD.acertos, FD.objetivos, FD.contribs, FD.convites] = q.map(x => x.data || []);
    const c = FD.casal.find(x => !x.revogado_em && x.aceito_em);
    FD.casa = c ? c.id : null;
    const pid = c ? (c.convidou === FD.uid ? c.convidado : c.convidou) : null;
    FD.parceiro = pid ? FD.membros.find(x => x.user_id === pid) || { user_id: pid, nome: "Parceiro" } : null;
    FD.ok = true;
    if (!meus(FD.cats).length) await categoriasIniciais();
    await lerRegras();
    await carregarLegado();
    return true;
  }
  // pessoal do Bruno (dados antigos): só pela função segura, e só se autorizado
  async function carregarLegado() {
    FD.legado = []; FD.legadoMes = mesDe();
    const p = FD.parceiro;
    if (!p || !p.legado_fin) return;
    const [de, ate] = perMes();
    const r = await sb.rpc("fam_pessoal_legado", { de, ate });
    if (!r.error) FD.legado = (r.data || []).map(x => Object.assign({ titular_id: p.user_id, natureza: "normal", descricao: x.contraparte, legado: true }, x));
  }
  async function categoriasIniciais() {
    const base = [["Salário", "entrada"], ["Outras receitas", "entrada"], ["Moradia", "saida"], ["Mercado", "saida"], ["Transporte", "saida"],
      ["Saúde", "saida"], ["Lazer", "saida"], ["Contas da casa", "saida"], ["Compras", "saida"], ["Outros gastos", "saida"]];
    const r = await sb.from("pf_categorias").insert(base.map(([nome, tipo], i) => ({ nome, tipo, ordem: i }))).select();
    if (!r.error) FD.cats = FD.cats.concat(r.data);
  }

  /* ---------- entrar / sair ---------- */
  async function iniciar(user) {
    ativo = true; FD = vazioFD(); chaveLocal = "fam-local-" + user.id;
    FL = Object.assign({ aba: "pessoal", vista: "painel", mes: hoje().slice(0, 7), filtro: {} }, ler(chaveLocal, {}));
    main.innerHTML = '<div class="carregando">Carregando…</div>';
    const ok = await carregar();
    if (!ok && !FD.eu) return false;
    renderFam();
    sincronizarAvisos();
    return true;
  }
  function limpar() { const cfg = document.getElementById("cfgbtn"); if (cfg) cfg.style.display = ""; ativo = false; FD = vazioFD(); FL = {}; fmsg = ""; ferro = ""; }
  const emModoFamilia = () => ativo;

  /* ---------- avisos dos bancos do titular logado ---------- */
  async function sincronizarAvisos() {
    if (!Avisos || !FD.ok) return;
    try {
      const d = await Avisos.dono();
      if (d.dono !== FD.uid) return; // celular não é deste titular (ou sem consentimento): nada é lido
      const { itens } = await Avisos.pegar({ titular: FD.uid });
      if (!itens || !itens.length) return;
      const ok = [];
      for (const a of itens) {
        const m = LE.lerAviso(a);
        if (m) { const r = await registrar(Object.assign(m, { origem: "notificacao", ref: "not|" + a.chave })); if (!r) continue; }
        ok.push(a.chave);
      }
      if (ok.length) await Avisos.apagar({ chaves: ok });
      await carregar(); renderFam();
    } catch (e) {}
  }

  /* registra uma transação vinda de notificação, comprovante ou extrato, sem duplicar.
     mesma → só junta a evidência; dúvida → fila de revisão; nova → lança. Devolve false se falhar. */
  async function registrar(it, importacao_id, conta_id) {
    const conta = conta_id || ((FD.contas.find(c => c.titular_id === FD.uid && c.banco && F.norm(c.banco) === F.norm(it.banco || "")) || {}).id) || null;
    const nova = { titular_id: FD.uid, conta_id: conta, tipo: it.tipo, valor: +it.valor, contraparte: it.contraparte || "", quando: new Date(it.quando).toISOString(),
      id_banco: it.id_banco || null, origem: it.origem, temHora: it.origem !== "extrato" || /T\d\d:\d\d/.test(String(it.quando)) };
    const ref = it.ref || it.chave;
    if (FD.evid.some(e => e.titular_id === FD.uid && e.origem === it.origem && e.ref === ref)) return true; // já visto: idempotente
    const evDe = m => FD.evid.filter(e => e.movimento_id === m.id);
    const r = F.mesmaTransacao(nova, meus(FD.movs), evDe);
    const dados = { banco: it.banco || null, texto: String(it.texto || "").slice(0, 300), valor: nova.valor, quando: nova.quando, contraparte: nova.contraparte, tipo: nova.tipo };
    if (r.tipo === "mesma") {
      const e = await sb.from("pf_evidencias").insert({ movimento_id: r.mov.id, origem: it.origem, ref, importacao_id: importacao_id || null, dados: Object.assign(dados, { motivo: r.motivo }) }).select();
      if (!e.error) FD.evid = FD.evid.concat(e.data);
      return !e.error || e.error.code === "23505";
    }
    if (r.tipo === "duvida") {
      const e = await sb.from("pf_evidencias").insert({ origem: it.origem, ref, importacao_id: importacao_id || null, situacao: "revisar", dados: Object.assign(dados, { conta_id: conta, opcoes: r.opcoes.map(o => o.id), motivo: r.motivo }) }).select();
      if (!e.error) FD.evid = FD.evid.concat(e.data);
      return !e.error || e.error.code === "23505";
    }
    const cat = regraCategoria(nova);
    const row = { conta_id: conta, quando: nova.quando, tipo: nova.tipo, valor: nova.valor, contraparte: nova.contraparte, descricao: (it.texto || nova.contraparte || "").slice(0, 200),
      categoria_id: cat ? cat.categoria_id : null, natureza: cat && cat.natureza || "normal", id_banco: nova.id_banco, chave_dedup: F.chaveDedup({ conta_id: conta, id_banco: nova.id_banco, origem: it.origem, ref }),
      pendente: !cat || !conta, motivo_pendente: !conta ? "Sem conta cadastrada para " + (it.banco || "este banco") : !cat ? "Escolha a categoria" : null,
      explicacao: cat ? "Regra: \"" + cat.padrao + "\"" : "Sem regra parecida: aguarda você", importacao_id: undefined };
    delete row.importacao_id;
    const m = await sb.from("pf_movimentos").upsert(row, { onConflict: "titular_id,chave_dedup", ignoreDuplicates: true }).select();
    if (m.error) return false;
    const mv = (m.data || [])[0];
    if (mv) {
      FD.movs.unshift(mv);
      const e = await sb.from("pf_evidencias").insert({ movimento_id: mv.id, origem: it.origem, ref, importacao_id: importacao_id || null, dados }).select();
      if (!e.error) FD.evid = FD.evid.concat(e.data);
    }
    return true;
  }
  // aprendizado só do próprio titular (pf_regras é privada no banco)
  function regraCategoria(m) {
    const t = F.norm(m.contraparte);
    if (!t) return null;
    return FD.regrasCache && FD.regrasCache.find(r => r.titular_id === FD.uid && (!r.tipo || r.tipo === m.tipo) && t.includes(F.norm(r.padrao))) || null;
  }
  async function aprender(m, categoria_id, natureza) {
    const padrao = F.norm(m.contraparte).split(" ").slice(0, 3).join(" ");
    if (!padrao) return;
    await sb.from("pf_regras").insert({ padrao, tipo: m.tipo, categoria_id, natureza: natureza || "normal" });
    await lerRegras();
  }
  async function lerRegras() { const r = await sb.from("pf_regras").select("*"); FD.regrasCache = r.error ? [] : r.data; }

  /* ---------- pedaços de tela ---------- */
  const nav = acao => '<div class="nav"><button class="small" data-fa="' + acao + '" data-n="-1" aria-label="Mês anterior">‹</button><b>' + esc(mesLabel(mesDe())) + '</b><button class="small" data-fa="' + acao + '" data-n="1" aria-label="Próximo mês">›</button></div>';
  const stat = (l, v, cls) => '<div class="stat"><div class="l">' + esc(l) + '</div><div class="v ' + (cls || "") + '">' + v + "</div></div>";
  const pill = (grupo, atual, itens) => '<div class="filtros">' + itens.map(([k, t]) => '<button data-fa="' + grupo + '" data-v="' + k + '" aria-pressed="' + (atual === k) + '">' + esc(t) + "</button>").join("") + "</div>";
  const vazio = t => '<p class="muted">' + esc(t) + "</p>";
  const sel = (id, ops, v) => '<select id="' + id + '">' + ops.map(([k, t]) => '<option value="' + esc(k) + '"' + (String(k) === String(v ?? "") ? " selected" : "") + ">" + esc(t) + "</option>").join("") + "</select>";
  const campo = (id, rot, html) => '<div class="field"><label for="' + id + '">' + esc(rot) + "</label>" + html + "</div>";
  const inp = (id, v, extra) => '<input id="' + id + '" value="' + esc(v ?? "") + '"' + (extra || "") + ">";
  const din = v => v === "" || v == null ? "" : String(v).replace(".", ",");

  function linhaMov(m, soLer) {
    const nat = m.natureza && m.natureza !== "normal" ? '<span class="chip">' + esc((F.NATUREZAS.find(n => n[0] === m.natureza) || [])[1] || m.natureza) + "</span> " : "";
    const ev = FD.evid.filter(e => e.movimento_id === m.id).map(e => e.origem);
    const det = [m.legado ? esc(m.categoria || "") : esc(catNome(m.categoria_id)), m.legado ? esc(m.banco || "") : esc(contaNome(m.conta_id)), ev.length > 1 ? ev.length + " comprovações" : ""].filter(Boolean).join(" · ");
    return '<div class="mv"' + (soLer || m.legado ? "" : ' data-fa="mov" data-id="' + m.id + '"') + '><div class="grow"><div class="trunc"><b>' + esc(m.contraparte || m.descricao || (m.tipo === "entrada" ? "Entrada" : "Saída")) + "</b>" + (m.cancelado ? ' <span class="chip red">Cancelado</span>' : m.pendente ? ' <span class="chip red">Revisar</span>' : "") + '</div><div class="muted trunc">' + diaCurto(F.diaDe(m.quando)) + " · " + nat + det + "</div></div><b class=\"" + (m.tipo === "entrada" ? "pos" : "neg") + '"' + (m.cancelado ? ' style="text-decoration:line-through"' : "") + ">" + (m.tipo === "entrada" ? "+" : "−") + brl(m.valor) + "</b></div>";
  }

  /* painel mensal/semanal de um titular (o meu ou o do parceiro autorizado) */
  function painelPessoal(movs, cats, nome, soLer) {
    const per = FL.per || "mes";
    const [de, ate] = per === "semana" ? [F.segunda(hoje()), F.addDias(F.segunda(hoje()), 6)] : perMes();
    const t = F.totais(movs, de, ate);
    const nomeCat = id => ((cats.find(c => c.id === id)) || {}).nome;
    const porCat = movs.some(m => m.legado) ? Object.entries(movs.filter(m => F.contaNosTotais(m) && m.tipo === "saida" && F.diaDe(m.quando) >= de && F.diaDe(m.quando) <= ate).reduce((o, m) => { o[m.categoria || "Outros"] = F.r2((o[m.categoria || "Outros"] || 0) + +m.valor); return o; }, {})).map(([nome, v]) => ({ nome, v })) : F.porCategoria(movs, cats, de, ate, "saida");
    const fat = Painel.fatias(porCat.map(x => ({ nome: esc(x.nome), v: x.v })));
    const evo = F.evolucao(movs, F.addDias(de, -7 * 7), ate < hoje() ? ate : hoje(), "semana");
    let acum = 0;
    const pts = F.evolucao(movs, de, ate, "dia").map(d => { acum += d.resultado; return { dia: d.de, acum: F.r2(acum), futuro: d.de > hoje() }; });
    const saldoTotal = soLer && movs.some(m => m.legado) ? null : FD.contas.filter(c => c.titular_id === (movs[0] || {}).titular_id && c.ativo && c.tipo !== "cartao").reduce((s, c) => s + F.saldoConta(c, movs, hoje()).saldo, 0);
    return pill("per", per, [["mes", "Mês"], ["semana", "Semana"]]) + (per === "mes" ? nav("mes") : '<p class="muted">Semana de ' + diaCurto(de) + " a " + diaCurto(ate) + "</p>") +
      '<section class="card"><h2>' + esc(nome) + "</h2><div class=\"stats\">" + stat("Entradas", brl0(t.entradas), "pos") + stat("Saídas", brl0(t.saidas), "neg") + stat("Resultado", brl0(t.resultado), t.resultado >= 0 ? "pos" : "neg") + stat("Economia", (t.entradas ? Math.round(t.economia) : 0) + "%", t.economia >= 0 ? "pos" : "neg") +
      (saldoTotal != null ? stat("Saldo nas contas", brl0(saldoTotal), saldoTotal >= 0 ? "pos" : "neg") : "") + "</div>" +
      '<p class="hint">Transferências entre contas e acertos do casal não contam como renda nem gasto.</p></section>' +
      (pts.length > 1 ? '<section class="card"><h2>Sobra acumulada</h2>' + Painel.graficoLinha(pts, "Sobra acumulada") + "</section>" : "") +
      '<section class="card"><h2>Gastos por categoria</h2>' + (fat.total ? '<div class="pn-pz-box">' + Painel.pizza(fat, 170, "gastos") + "</div>" + Painel.legenda(fat) : vazio("Nenhum gasto nesse período.")) + "</section>" +
      '<section class="card"><h2>Últimas semanas</h2>' + Painel.barrasH(evo.slice(-8).map(e => ({ nome: diaCurto(e.de) + " a " + diaCurto(e.ate), v: e.resultado, valor: brl0(e.resultado), cls: e.resultado >= 0 ? "pos" : "neg" }))) + "</section>";
  }

  /* ---------- Pessoal (meu) ---------- */
  const VISTAS = [["painel", "Painel"], ["lanc", "Lançamentos"], ["contas", "Contas"], ["pagar", "A pagar"], ["metas", "Metas"], ["revisar", "Revisar"], ["rel", "Relatório"]];
  function vPessoal() {
    const v = FL.vista || "painel", nRev = meus(FD.movs).filter(m => m.pendente && !m.cancelado).length + FD.evid.filter(e => e.titular_id === FD.uid && e.situacao === "revisar").length;
    const menu = '<div class="filtros" style="flex-wrap:wrap">' + VISTAS.map(([k, t]) => '<button data-fa="vista" data-v="' + k + '" aria-pressed="' + (v === k) + '">' + esc(t) + (k === "revisar" && nRev ? " (" + nRev + ")" : "") + "</button>").join("") + "</div>";
    const corpo = ({ painel: () => alertasHtml() + painelPessoal(meus(FD.movs), FD.cats, "Meu mês"), lanc: vLancamentos, contas: vContas, pagar: vPagar, metas: vMetas, revisar: vRevisar, rel: vRelatorio })[v]();
    return menu + corpo + '<div class="btns" style="position:sticky;bottom:76px"><button class="pri" data-fa="novo-mov">+ Lançamento</button><button data-fa="importar">Importar extrato</button></div>';
  }
  function alertasHtml() {
    const venc = F.vencimentos(meus(FD.pagar), hoje(), 7), orc = F.orcamento(meus(FD.orc).filter(o => o.mes === mesDe()), meus(FD.movs), FD.cats, mesDe()).filter(o => o.alerta);
    if (!venc.length && !orc.length) return "";
    return '<section class="card"><h2>Atenção</h2>' + venc.map(c => '<div class="row"><span class="grow trunc">' + (c.atrasada ? '<span class="chip red">Atrasada</span> ' : "") + esc(c.descricao) + " · " + diaCurto(c.vencimento) + '</span><b class="' + (c.tipo === "pagar" ? "neg" : "pos") + '">' + brl(c.valor) + "</b></div>").join("") +
      orc.map(o => '<div class="row"><span class="grow trunc">' + esc(o.nome) + ": " + o.pct + "% do orçamento</span><b class=\"" + (o.estourou ? "neg" : "") + '">' + brl0(o.gasto) + " de " + brl0(o.limite) + "</b></div>").join("") + "</section>";
  }
  function filtrar(l) {
    const f = FL.filtro || {}, [de, ate] = [f.de || perMes()[0], f.ate || perMes()[1]], b = F.norm(f.busca);
    return l.filter(m => F.diaDe(m.quando) >= de && F.diaDe(m.quando) <= ate && (!f.cat || m.categoria_id === f.cat) && (!f.conta || m.conta_id === f.conta) && (!f.tipo || m.tipo === f.tipo) && (!b || F.norm(m.contraparte + " " + m.descricao).includes(b)) && (f.cancelados || !m.cancelado));
  }
  function vLancamentos() {
    const f = FL.filtro || {}, l = filtrar(meus(FD.movs));
    return '<section class="card"><h2>Pesquisar</h2><div class="grid2">' + campo("ff-de", "De", '<input type="date" id="ff-de" value="' + (f.de || perMes()[0]) + '">') + campo("ff-ate", "Até", '<input type="date" id="ff-ate" value="' + (f.ate || perMes()[1]) + '">') + "</div>" +
      '<div class="grid2">' + campo("ff-cat", "Categoria", sel("ff-cat", [["", "Todas"]].concat(meus(FD.cats).map(c => [c.id, c.nome])), f.cat)) + campo("ff-conta", "Conta", sel("ff-conta", [["", "Todas"]].concat(meus(FD.contas).map(c => [c.id, c.nome])), f.conta)) + "</div>" +
      '<div class="grid2">' + campo("ff-tipo", "Tipo", sel("ff-tipo", [["", "Entradas e saídas"], ["entrada", "Entradas"], ["saida", "Saídas"]], f.tipo)) + campo("ff-busca", "Texto", inp("ff-busca", f.busca, ' placeholder="Nome, descrição"')) + "</div>" +
      '<label class="row" style="justify-content:flex-start;gap:8px"><input type="checkbox" id="ff-canc"' + (f.cancelados ? " checked" : "") + "> Mostrar cancelados</label>" +
      '<div class="btns"><button class="pri" data-fa="filtrar">Filtrar</button><button data-fa="limpar-filtro">Limpar</button></div></section>' +
      '<section class="card"><div class="row"><b>' + l.length + " lançamento(s)</b><span>" + brl0(F.totais(l, "0000", "9999").resultado) + "</span></div>" + (l.length ? l.map(m => linhaMov(m)).join("") : vazio("Nada nesse filtro.")) + "</section>";
  }
  function vContas() {
    const cs = meus(FD.contas);
    return '<section class="card"><h2>Minhas contas</h2>' + (cs.length ? cs.map(c => {
      const ult = FD.imps.find(i => i.conta_id === c.id && i.saldo_final_extrato != null);
      const a = F.auditoria(c, meus(FD.movs), ult ? { saldo: ult.saldo_final_extrato, em: String(ult.saldo_final_em).slice(0, 10) } : null, hoje());
      return '<div class="mv" data-fa="conta" data-id="' + c.id + '"><div class="grow"><b>' + esc(c.nome) + "</b>" + (c.ativo ? "" : ' <span class="chip">Inativa</span>') + '<div class="muted trunc">' + esc((({ corrente: "Conta corrente", poupanca: "Poupança", carteira: "Carteira", cartao: "Cartão", investimento: "Investimento" })[c.tipo])) + (c.banco ? " · " + esc(c.banco) : "") +
        (a.extrato != null ? (a.ok ? ' · <span class="pos">bate com o extrato</span>' : ' · <span class="neg">diferença ' + brl(a.diferenca) + "</span>") : "") + '</div></div><b class="' + (a.saldo >= 0 ? "pos" : "neg") + '">' + brl(a.saldo) + "</b></div>";
    }).join("") : vazio("Cadastre seu banco, carteira ou cartão para começar.")) + '<div class="btns"><button class="pri" data-fa="nova-conta">+ Conta</button></div></section>';
  }
  function vPagar() {
    const l = meus(FD.pagar).filter(c => !c.cancelado);
    const abertas = l.filter(c => !c.pago_em), pagas = l.filter(c => c.pago_em).slice(-20).reverse();
    const lin = c => '<div class="mv" data-fa="conta-pagar" data-id="' + c.id + '"><div class="grow"><b class="trunc">' + esc(c.descricao) + (c.parcelas > 1 ? " · " + c.parcela + "/" + c.parcelas : "") + "</b>" + (!c.pago_em && c.vencimento < hoje() ? ' <span class="chip red">Atrasada</span>' : "") +
      '<div class="muted">' + (c.tipo === "pagar" ? "Pagar" : "Receber") + " · vence " + diaCurto(c.vencimento) + (c.recorrencia ? " · " + esc(c.recorrencia) : "") + (c.pago_em ? " · pago em " + diaCurto(c.pago_em) : "") + '</div></div><b class="' + (c.tipo === "pagar" ? "neg" : "pos") + '">' + brl(c.valor) + "</b></div>";
    return '<section class="card"><h2>Em aberto</h2>' + (abertas.length ? abertas.map(lin).join("") : vazio("Nenhuma conta em aberto.")) + '<div class="btns"><button class="pri" data-fa="nova-pagar">+ Conta a pagar ou receber</button></div></section>' +
      (pagas.length ? '<section class="card"><h2>Histórico</h2>' + pagas.map(lin).join("") + "</section>" : "");
  }
  function vMetas() {
    const orc = F.orcamento(meus(FD.orc).filter(o => o.mes === mesDe()), meus(FD.movs), FD.cats, mesDe());
    return '<section class="card"><h2>Metas</h2>' + (meus(FD.metas).length ? meus(FD.metas).map(m => { const p = Math.min(100, Math.round(m.guardado / m.alvo * 100)); return '<div class="pn-bh" data-fa="meta" data-id="' + m.id + '"><div class="row"><span class="grow trunc">' + esc(m.nome) + (m.prazo ? " · até " + diaCurto(m.prazo) : "") + "</span><b>" + brl0(m.guardado) + " de " + brl0(m.alvo) + '</b></div><div class="bar" style="width:' + Math.max(2, p) + '%;background:var(--brand)"></div></div>'; }).join("") : vazio("Nenhuma meta ainda.")) +
      '<div class="btns"><button class="pri" data-fa="nova-meta">+ Meta</button></div></section>' +
      '<section class="card"><h2>Orçamento do mês</h2>' + nav("mes") + (orc.length ? orc.map(o => '<div class="pn-bh"><div class="row"><span class="grow trunc">' + esc(o.nome) + "</span><b class=\"" + (o.estourou ? "neg" : "") + '">' + brl0(o.gasto) + " de " + brl0(o.limite) + '</b></div><div class="bar" style="width:' + Math.max(2, Math.min(100, o.pct)) + "%;background:" + (o.estourou ? "var(--danger)" : o.alerta ? "var(--s3)" : "var(--brand)") + '"></div></div>').join("") : vazio("Sem limites neste mês.")) +
      '<div class="btns"><button data-fa="novo-orc">+ Limite por categoria</button></div></section>';
  }
  function vRevisar() {
    const pend = meus(FD.movs).filter(m => m.pendente && !m.cancelado);
    const ev = FD.evid.filter(e => e.titular_id === FD.uid && e.situacao === "revisar");
    return '<section class="card"><h2>Para revisar</h2><p class="hint">Nada é descartado sozinho: escolha o que é cada um.</p>' +
      (pend.length ? pend.map(m => '<div class="mv" data-fa="mov" data-id="' + m.id + '"><div class="grow"><b class="trunc">' + esc(m.contraparte || m.descricao || "") + '</b><div class="muted trunc">' + diaCurto(F.diaDe(m.quando)) + " · " + esc(m.motivo_pendente || "Confira") + '</div></div><b class="' + (m.tipo === "entrada" ? "pos" : "neg") + '">' + brl(m.valor) + "</b></div>").join("") : "") +
      ev.map(e => '<div class="card" style="margin:8px 0"><b>' + esc(e.dados.contraparte || "Sem nome") + " · " + brl(e.dados.valor) + '</b><p class="muted">' + esc(({ notificacao: "Aviso do banco", comprovante: "Comprovante", extrato: "Extrato" })[e.origem] || e.origem) + " de " + diaCurto(F.diaDe(e.dados.quando)) + " · " + esc(e.dados.motivo || "") + "</p>" +
        (e.dados.opcoes || []).map(id => { const m = FD.movs.find(x => x.id === id); return m ? '<button class="small" data-fa="ev-mesma" data-ev="' + e.id + '" data-id="' + id + '">É o mesmo que: ' + esc(m.contraparte || "") + " " + diaCurto(F.diaDe(m.quando)) + " " + horaMov(m) + "</button>" : ""; }).join(" ") +
        ' <button class="small pri" data-fa="ev-nova" data-ev="' + e.id + '">É outro lançamento</button></div>').join("") +
      (!pend.length && !ev.length ? vazio("Tudo em dia.") : "") + "</section>";
  }
  function vRelatorio() {
    const [de, ate] = perMes(), l = meus(FD.movs), t = F.totais(l, de, ate);
    const auds = meus(FD.contas).map(c => { const ult = FD.imps.find(i => i.conta_id === c.id && i.saldo_final_extrato != null); return { c, a: F.auditoria(c, l, ult ? { saldo: ult.saldo_final_extrato, em: String(ult.saldo_final_em).slice(0, 10) } : null, hoje()) }; });
    const dup = FD.evid.filter(e => e.titular_id === FD.uid && e.movimento_id).reduce((o, e) => { o[e.movimento_id] = (o[e.movimento_id] || 0) + 1; return o; }, {});
    return nav("mes") + '<section class="card"><h2>Resumo de ' + esc(mesLabel(mesDe())) + '</h2><div class="stats">' + stat("Entradas", brl(t.entradas), "pos") + stat("Saídas", brl(t.saidas), "neg") + stat("Resultado", brl(t.resultado), t.resultado >= 0 ? "pos" : "neg") + "</div>" +
      Painel.barrasH(F.porCategoria(l, FD.cats, de, ate, "saida").map(x => ({ nome: esc(x.nome), v: x.v, valor: brl0(x.v) }))) + "</section>" +
      '<section class="card"><h2>Auditoria das contas</h2><p class="hint">Saldo inicial + entradas − saídas = saldo calculado, comparado com o último extrato importado. Diferença não é ajustada sozinha.</p>' +
      (auds.length ? auds.map(({ c, a }) => '<div class="row"><span class="grow trunc"><b>' + esc(c.nome) + "</b> " + brl0(a.inicial) + " + " + brl0(a.entradas) + " − " + brl0(a.saidas) + " = " + brl(a.saldo) + "</span><b class=\"" + (a.extrato == null ? "" : a.ok ? "pos" : "neg") + '">' + (a.extrato == null ? "sem extrato" : a.ok ? "bate" : "dif. " + brl(a.diferenca)) + "</b></div>" + (a.pendentes ? '<p class="hint">' + a.pendentes + " lançamento(s) para revisar nessa conta.</p>" : "")).join("") : vazio("Sem contas.")) +
      '<p class="hint">' + Object.values(dup).filter(n => n > 1).length + " lançamento(s) comprovados por mais de uma fonte (aviso, comprovante, extrato), contados uma vez só.</p>" +
      '<div class="btns"><button data-fa="exportar">Exportar CSV do mês</button><button data-fa="historico">Histórico de alterações</button></div></section>';
  }

  /* ---------- parceiro (só leitura) ---------- */
  function vParceiro() {
    const p = FD.parceiro;
    if (!p) return '<section class="card"><h2>Ainda sem casal</h2><p class="muted">Quando vocês dois confirmarem o vínculo em Ajustes, a consulta aparece aqui.</p></section>';
    const autorizado = FD.comps.some(c => c.dono === p.user_id && c.leitor === FD.uid && !c.revogado_em);
    if (!autorizado) return '<section class="card"><h2>' + esc(p.nome) + '</h2><p class="muted">' + esc(p.nome) + " ainda não autorizou a consulta das finanças pessoais.</p></section>";
    const movs = p.legado_fin ? FD.legado : doParceiro(FD.movs);
    const l = movs.filter(m => F.diaDe(m.quando).slice(0, 7) === mesDe()).sort((a, b) => String(b.quando).localeCompare(String(a.quando)));
    return '<p class="hint">Só consulta: quem edita é ' + esc(p.nome) + "." + (p.legado_fin ? " Mostra só o pessoal, nada da empresa." : "") + "</p>" + painelPessoal(movs, p.legado_fin ? [] : FD.cats, "Pessoal de " + p.nome, true) +
      '<section class="card"><h2>Lançamentos</h2>' + (l.length ? l.map(m => linhaMov(m, true)).join("") : vazio("Nada neste mês.")) + "</section>";
  }

  /* ---------- Nossa Casa ---------- */
  function rendaDe(uid, de, ate) {
    if (uid === FD.uid && ehLegado(uid)) return F.totais((D.movs || []).filter(m => m.escopo === "pessoal" && !m.ignorado && !m.pendente).map(m => Object.assign({ natureza: "normal" }, m)), de, ate).entradas;
    if (ehLegado(uid)) return FD.comps.some(c => c.dono === uid && c.leitor === FD.uid && !c.revogado_em) ? F.totais(FD.legado, de, ate).entradas : null;
    if (uid !== FD.uid && !FD.comps.some(c => c.dono === uid && c.leitor === FD.uid && !c.revogado_em)) return null;
    return F.totais(FD.movs.filter(m => m.titular_id === uid), de, ate).entradas;
  }
  function vCasa() {
    if (!FD.casa) return vSemCasal();
    const [de, ate] = perMes(), eu = FD.uid, ele = FD.parceiro.user_id, res = F.resumoCasa(FD.despesas, FD.acertos, [eu, ele], de, ate);
    const rEu = rendaDe(eu, de, ate), rEle = rendaDe(ele, de, ate), renda = rEu != null && rEle != null ? rEu + rEle : null;
    const ac = F.acertoPendente(res, eu, ele), cat = n => (F.CATEGORIAS_CASA.find(c => c[0] === n) || [n, n])[1];
    const v = FL.vistaCasa || "painel";
    const menu = pill("vista-casa", v, [["painel", "Painel"], ["despesas", "Despesas"], ["acertos", "Acertos"], ["objetivos", "Objetivos"], ["calendario", "Vencimentos"]]);
    let h = "";
    if (v === "painel") {
      const fat = Painel.fatias(Object.entries(res.porCategoria).map(([k, x]) => ({ nome: esc(cat(k)), v: x })));
      const orc = FD.orcCasa || [];
      h = nav("mes") + '<section class="card"><h2>Nossa Casa</h2><div class="stats">' + stat("Renda " + nomeDe(eu), rEu == null ? "—" : brl0(rEu), "pos") + stat("Renda " + nomeDe(ele), rEle == null ? "não autorizada" : brl0(rEle), "pos") +
        stat("Renda da família", renda == null ? "—" : brl0(renda), "pos") + stat("Despesas da casa", brl0(res.gasto), "neg") + (renda != null ? stat("Resultado", brl0(renda - res.gasto), renda - res.gasto >= 0 ? "pos" : "neg") : "") + "</div>" +
        '<div class="row" style="margin-top:8px"><b>' + (ac ? esc(nomeDe(ac.de)) + " deve " + brl(ac.valor) + " para " + esc(nomeDe(ac.para)) : "Tudo acertado neste mês") + "</b>" + (ac ? '<button class="small pri" data-fa="novo-acerto" data-de="' + ac.de + '" data-para="' + ac.para + '" data-v="' + ac.valor + '">Registrar acerto</button>' : "") + "</div>" +
        '<p class="hint">Reembolsos entre vocês acertam a conta, mas não viram renda nem despesa da casa.</p></section>' +
        '<section class="card"><h2>Quem pagou e quanto cabe a cada um</h2>' + [eu, ele].map(u => { const m = res.membros[u]; return '<div class="row"><span class="grow">' + esc(nomeDe(u)) + " pagou " + brl0(m.pagou) + " · parte " + brl0(m.parte) + "</span><b class=\"" + (m.saldo >= 0 ? "pos" : "neg") + '">' + (m.saldo >= 0 ? "a receber " : "a pagar ") + brl(Math.abs(m.saldo)) + "</b></div>"; }).join("") + "</section>" +
        '<section class="card"><h2>Gastos da casa por categoria</h2>' + (fat.total ? '<div class="pn-pz-box">' + Painel.pizza(fat, 170, "casa") + "</div>" + Painel.legenda(fat) : vazio("Nenhuma despesa no mês.")) + "</section>";
    } else if (v === "despesas") {
      const l = FD.despesas.filter(d => String(d.quando).slice(0, 7) === mesDe());
      h = nav("mes") + '<section class="card"><h2>Despesas da casa</h2>' + (l.length ? l.map(d => '<div class="mv" data-fa="despesa" data-id="' + d.id + '"><div class="grow"><b class="trunc">' + esc(d.descricao || cat(d.categoria)) + "</b>" + (d.cancelado ? ' <span class="chip red">Cancelada</span>' : "") + '<div class="muted trunc">' + diaCurto(d.quando) + " · " + esc(cat(d.categoria)) + " · pagou " + esc(nomeDe(d.pagador_id)) + " · " + esc((F.DIVISOES.find(x => x[0] === d.divisao) || [])[1] || "") + '</div></div><b class="neg">' + brl(d.valor) + "</b></div>").join("") : vazio("Nenhuma despesa neste mês.")) + "</section>";
    } else if (v === "acertos") {
      const l = FD.acertos.filter(a => String(a.quando).slice(0, 7) === mesDe());
      h = nav("mes") + '<section class="card"><h2>Acertos e reembolsos</h2>' + (l.length ? l.map(a => '<div class="mv" data-fa="acerto" data-id="' + a.id + '"><div class="grow"><b>' + esc(nomeDe(a.de_id)) + " → " + esc(nomeDe(a.para_id)) + "</b>" + (a.cancelado ? ' <span class="chip red">Cancelado</span>' : "") + '<div class="muted trunc">' + diaCurto(a.quando) + (a.descricao ? " · " + esc(a.descricao) : "") + "</div></div><b>" + brl(a.valor) + "</b></div>").join("") : vazio("Nenhum acerto neste mês.")) +
        '<div class="btns"><button class="pri" data-fa="novo-acerto">+ Acerto</button></div></section>';
    } else if (v === "objetivos") {
      h = '<section class="card"><h2>Objetivos da casa</h2>' + (FD.objetivos.filter(o => !o.cancelado).map(o => { const p = F.progressoObjetivo(o, FD.contribs, [eu, ele]); return '<div class="pn-bh" data-fa="objetivo" data-id="' + o.id + '"><div class="row"><span class="grow trunc">' + esc(o.nome) + (o.prazo ? " · até " + diaCurto(o.prazo) : "") + "</span><b>" + brl0(p.total) + " de " + brl0(o.alvo) + '</b></div><div class="bar" style="width:' + Math.max(2, p.pct) + '%;background:var(--brand)"></div><p class="hint">' + esc(nomeDe(eu)) + " " + brl0(p.por[eu]) + " · " + esc(nomeDe(ele)) + " " + brl0(p.por[ele]) + "</p></div>"; }).join("") || vazio("Reserva de emergência, viagem, compras: crie o primeiro.")) +
        '<div class="btns"><button class="pri" data-fa="novo-objetivo">+ Objetivo</button></div></section>';
    } else {
      const rec = FD.despesas.filter(d => d.recorrente && !d.cancelado);
      const prox = rec.map(d => { const dia = String(d.vencimento || d.quando).slice(8, 10), m = mesDe(); return Object.assign({}, d, { proxima: m + "-" + (dia > fimMes(m).slice(8) ? fimMes(m).slice(8) : dia) }); }).sort((a, b) => a.proxima.localeCompare(b.proxima));
      h = nav("mes") + '<section class="card"><h2>Contas da casa que se repetem</h2>' + (prox.length ? prox.map(d => '<div class="row"><span class="grow trunc">' + diaCurto(d.proxima) + " · " + esc(d.descricao || cat(d.categoria)) + (FD.despesas.some(x => !x.cancelado && x.descricao === d.descricao && String(x.quando).slice(0, 7) === mesDe()) ? ' <span class="chip">lançada</span>' : d.proxima < hoje() ? ' <span class="chip red">em aberto</span>' : "") + "</span><b>" + brl(d.valor) + "</b></div>").join("") : vazio("Marque uma despesa como recorrente para ela aparecer aqui.")) + "</section>";
    }
    return menu + h + '<div class="btns" style="position:sticky;bottom:76px"><button class="pri" data-fa="nova-despesa">+ Despesa da casa</button></div>';
  }
  function vSemCasal() {
    const conv = FD.casal.find(c => !c.revogado_em && !c.aceito_em);
    if (conv && conv.convidado === FD.uid) return '<section class="card"><h2>Convite para a Nossa Casa</h2><p>' + esc(nomeDe(conv.convidou)) + ' quer ligar as finanças da casa com você.</p><div class="btns"><button class="pri" data-fa="aceitar-casal" data-id="' + conv.id + '">Aceitar</button></div></section>';
    if (conv) return '<section class="card"><h2>Convite enviado</h2><p class="muted">Esperando ' + esc(nomeDe(conv.convidado)) + " aceitar.</p></section>";
    const outros = FD.membros.filter(m => m.user_id !== FD.uid);
    return '<section class="card"><h2>Nossa Casa</h2><p class="muted">A área da casa abre quando vocês dois confirmarem o vínculo.</p>' + (outros.length ? outros.map(m => '<div class="btns"><button class="pri" data-fa="convidar-casal" data-id="' + m.user_id + '">Convidar ' + esc(m.nome) + "</button></div>").join("") : '<p class="hint">A outra pessoa ainda não entrou no app.</p>') + "</section>";
  }

  /* ---------- Ajustes ---------- */
  function vAjustes() {
    const p = FD.parceiro, meuComp = p && FD.comps.find(c => c.dono === FD.uid && c.leitor === p.user_id && !c.revogado_em);
    return '<section class="card"><h2>' + esc(FD.eu.nome) + '</h2><div class="btns"><button data-fa="mudar-nome">Mudar nome</button><button data-fa="mudar-senha">Trocar senha</button></div></section>' +
      (p ? '<section class="card"><h2>Compartilhar com ' + esc(p.nome) + '</h2><p class="muted">' + (meuComp ? esc(p.nome) + " pode consultar suas finanças pessoais (sem alterar)." : esc(p.nome) + " não vê suas finanças pessoais.") + "</p>" +
        '<div class="btns"><button class="' + (meuComp ? "" : "pri") + '" data-fa="compartilhar" data-v="' + (meuComp ? "0" : "1") + '">' + (meuComp ? "Parar de compartilhar" : "Autorizar consulta") + "</button></div>" +
        '<p class="hint">Desfazer o vínculo do casal fecha a Nossa Casa e corta a consulta dos dois lados.</p><div class="btns"><button class="danger small" data-fa="desfazer-casal">Desfazer vínculo</button></div></section>' : "") +
      '<section class="card"><h2>Avisos dos bancos neste celular</h2><p class="muted" id="fa-dono">Verificando…</p><div class="btns"><button data-fa="capturar" data-v="1">Usar este celular para os meus avisos</button><button data-fa="capturar" data-v="0">Desligar</button></div><p class="hint">Os avisos ficam ligados a quem autorizou. Se outra pessoa entrar neste celular, eles não vão para ela.</p></section>' +
      '<section class="card"><h2>Minhas categorias</h2>' + meus(FD.cats).map(c => '<div class="row"><span>' + esc(c.nome) + '</span><span class="muted">' + (c.tipo === "entrada" ? "Entrada" : "Saída") + "</span></div>").join("") + '<div class="grid2"><input id="fa-ncat" placeholder="Nova categoria">' + sel("fa-ncat-t", [["saida", "Saída"], ["entrada", "Entrada"]], "saida") + '</div><div class="btns"><button data-fa="nova-cat">Criar</button></div></section>' +
      (FD.eu.legado_fin ? '<section class="card"><h2>Convidar para a família</h2>' + FD.convites.map(c => '<div class="row"><span class="grow trunc">' + esc(c.nome) + " · " + esc(c.email) + '</span><span class="muted">' + (c.usado_em ? "entrou" : c.cancelado_em ? "cancelado" : "aguardando") + "</span></div>").join("") +
        '<div class="grid2">' + inp("fa-cv-nome", "", ' placeholder="Nome"') + inp("fa-cv-email", "", ' type="email" placeholder="E-mail dele"') + '</div><div class="btns"><button data-fa="convite">Criar convite</button></div><p class="hint">A pessoa entra em "Primeiro acesso" com esse e-mail e cria a própria senha. Ninguém mais vê a senha.</p></section>' : "") +
      (D.perfil ? "" : '<div class="btns"><button class="danger" data-fa="sair">Sair</button></div>');
  }

  /* ---------- render ---------- */
  function abasJosias() {
    const p = FD.parceiro;
    return [["pessoal", "Pessoal"], ["parceiro", p ? p.nome.split(" ")[0] : "Parceiro"], ["casa", "Nossa Casa"], ["ajustes", "Ajustes"]];
  }
  function topo() { return (ferro ? '<div class="errmsg" role="alert">' + esc(ferro) + "</div>" : "") + (fmsg ? '<div class="okmsg" role="status">' + esc(fmsg) + "</div>" : ""); }
  function corpoAba(a) { return ({ pessoal: vPessoal, parceiro: vParceiro, casa: vCasa, ajustes: vAjustes })[a](); }
  // app só da família (Josias): abre no Pessoal
  function renderFam() {
    if (!ativo) return;
    const navEl = document.getElementById("nav");
    navEl.hidden = false; document.getElementById("syncbtn").hidden = false; const cfg = document.getElementById("cfgbtn"); cfg.hidden = true; cfg.style.display = "none";
    document.getElementById("brandbtn").textContent = "Financeiro Tavares";
    if (!FD.ok) { document.getElementById("tabs").innerHTML = ""; main.innerHTML = topo() + '<section class="card"><h2>Família ainda não liberada</h2><p class="muted">' + (FD.faltaBanco ? "O módulo Família ainda não foi ativado no servidor." : "Seu acesso ainda não foi ligado à família.") + '</p><div class="btns"><button data-fa="sair">Sair</button></div></section>'; return; }
    document.getElementById("tabs").style.gridTemplateColumns = "repeat(4,minmax(0,1fr))";
    document.getElementById("tabs").innerHTML = abasJosias().map(([k, t]) => '<button data-fa="aba" data-v="' + k + '"' + ((FL.aba || "pessoal") === k ? ' aria-current="page"' : "") + ">" + svg(k === "casa" ? "inicio" : k === "ajustes" ? "mais" : k === "parceiro" ? "pessoas" : "painel") + esc(t) + "</button>").join("");
    main.innerHTML = topo() + corpoAba(FL.aba || "pessoal");
    if ((FL.aba || "pessoal") === "ajustes") mostrarDono();
  }
  // dentro do app do Bruno: aba Família com Josias, Nossa Casa e ajustes da família
  async function abrirParaBruno() {
    if (!FD.uid || !FL.mes) { chaveLocal = "fam-local-" + D.perfil.id; FL = Object.assign({ aba: "parceiro", mes: hoje().slice(0, 7), filtro: {} }, ler(chaveLocal, {})); }
    try { await sb.rpc("fam_entrar"); } catch (e) {}
    await carregar();
  }
  function vBruno() {
    if (!FD.ok) return '<section class="card"><h2>Família</h2><p class="muted">' + (FD.faltaBanco ? "O módulo Família ainda não foi ativado no servidor (aguarda sua aprovação)." : "Carregando…") + "</p></section>";
    const a = FL.aba === "pessoal" ? "parceiro" : FL.aba || "parceiro";
    return topo() + pill("aba", a, [["parceiro", FD.parceiro ? FD.parceiro.nome : "Josias"], ["casa", "Nossa Casa"], ["ajustes", "Ajustes da família"]]) + corpoAba(a);
  }
  function redesenhar() { if (ativo) renderFam(); else render(); }
  async function mostrarDono() {
    const el = document.getElementById("fa-dono"); if (!el) return;
    if (!Avisos) { el.textContent = "Disponível só no celular (app instalado)."; return; }
    try { const d = await Avisos.dono(); el.textContent = d.dono === FD.uid ? "Ligado: os avisos dos seus bancos neste celular vão para você." : d.dono ? "Este celular está ligado a outra pessoa. Seus avisos não são lidos aqui." : "Desligado. Nenhum aviso é lido para você neste celular."; } catch (e) { el.textContent = "Não deu pra verificar."; }
  }

  /* ---------- janelas (formulários) ---------- */
  function janelaMov(m) {
    m = m || { tipo: "saida", quando: new Date().toISOString(), natureza: "normal", valor: "" };
    const cats = meus(FD.cats).filter(c => c.ativo);
    abrirJanela("<h2>" + (m.id ? "Lançamento" : "Novo lançamento") + "</h2>" + (m.explicacao ? '<p class="hint">Por que está assim: ' + esc(m.explicacao) + "</p>" : "") +
      (m.id ? '<p class="hint">Comprovado por: ' + (FD.evid.filter(e => e.movimento_id === m.id).map(e => esc(({ notificacao: "aviso do banco", comprovante: "comprovante", extrato: "extrato", manual: "lançamento à mão" })[e.origem])).join(", ") || "lançamento à mão") + "</p>" : "") +
      '<div class="grid2">' + campo("fm-tipo", "Tipo", sel("fm-tipo", [["saida", "Saída"], ["entrada", "Entrada"]], m.tipo)) + campo("fm-valor", "Valor (R$)", inp("fm-valor", din(m.valor), ' inputmode="decimal"')) + "</div>" +
      '<div class="grid2">' + campo("fm-dia", "Data", '<input type="date" id="fm-dia" value="' + F.diaDe(m.quando) + '">') + campo("fm-conta", "Conta", sel("fm-conta", [["", "Sem conta"]].concat(meus(FD.contas).map(c => [c.id, c.nome])), m.conta_id)) + "</div>" +
      campo("fm-cp", "Favorecido / de quem", inp("fm-cp", m.contraparte)) + campo("fm-desc", "Descrição", inp("fm-desc", m.descricao)) +
      '<div class="grid2">' + campo("fm-cat", "Categoria", sel("fm-cat", [["", "Escolha"]].concat(cats.map(c => [c.id, (c.tipo === "entrada" ? "↑ " : "↓ ") + c.nome])), m.categoria_id)) + campo("fm-forma", "Forma", sel("fm-forma", [["", "—"], ["pix", "Pix"], ["debito", "Débito"], ["credito", "Crédito"], ["dinheiro", "Dinheiro"], ["boleto", "Boleto"], ["transferencia", "Transferência"]], m.forma)) + "</div>" +
      campo("fm-nat", "Tipo de movimento", sel("fm-nat", F.NATUREZAS, m.natureza)) +
      '<div id="fm-dest"' + (m.natureza === "transferencia_propria" ? "" : " hidden") + ">" + campo("fm-destino", "Para a conta", sel("fm-destino", [["", "—"]].concat(meus(FD.contas).map(c => [c.id, c.nome])), m.conta_destino_id)) + "</div>" +
      (m.id ? "" : '<label class="row" style="justify-content:flex-start;gap:8px"><input type="checkbox" id="fm-casa"> Também é despesa da Nossa Casa (dividir)</label>') +
      '<div id="fm-msg"></div><div class="btns"><button class="pri" data-fa="salvar-mov" data-id="' + (m.id || "") + '">Salvar</button>' + (m.id && !m.cancelado ? '<button class="danger" data-fa="cancelar-mov" data-id="' + m.id + '">Cancelar lançamento</button>' : "") + '<button data-acao="fechar">Fechar</button></div>');
  }
  function janelaConta(c) {
    c = c || { tipo: "corrente", saldo_inicial: 0, saldo_inicial_em: hoje(), ativo: true };
    abrirJanela("<h2>" + (c.id ? "Conta" : "Nova conta") + "</h2>" + campo("fc-nome", "Nome", inp("fc-nome", c.nome, ' placeholder="Ex.: Nubank"')) +
      '<div class="grid2">' + campo("fc-tipo", "Tipo", sel("fc-tipo", [["corrente", "Conta corrente"], ["poupanca", "Poupança"], ["carteira", "Carteira"], ["cartao", "Cartão"], ["investimento", "Investimento"]], c.tipo)) + campo("fc-banco", "Banco (como aparece nos avisos)", sel("fc-banco", [["", "—"]].concat([...new Set(Object.values(LE.BANCOS))].map(b => [b, b])), c.banco)) + "</div>" +
      '<div class="grid2">' + campo("fc-saldo", "Saldo inicial (R$)", inp("fc-saldo", din(c.saldo_inicial), ' inputmode="decimal"')) + campo("fc-em", "Saldo no fim do dia", '<input type="date" id="fc-em" value="' + String(c.saldo_inicial_em).slice(0, 10) + '">') + "</div>" +
      '<div class="grid2">' + campo("fc-lim", "Limite (cartão)", inp("fc-lim", din(c.limite), ' inputmode="decimal"')) + campo("fc-vence", "Vence dia (cartão)", inp("fc-vence", c.vence_dia, ' inputmode="numeric"')) + "</div>" +
      (c.id ? '<label class="row" style="justify-content:flex-start;gap:8px"><input type="checkbox" id="fc-ativo"' + (c.ativo ? " checked" : "") + "> Conta ativa</label>" : "") +
      '<p class="hint">Mudar o saldo inicial fica no histórico de alterações. A diferença com o extrato continua aparecendo até ser explicada.</p><div id="fc-msg"></div><div class="btns"><button class="pri" data-fa="salvar-conta" data-id="' + (c.id || "") + '">Salvar</button><button data-acao="fechar">Fechar</button></div>');
  }
  function janelaPagar(c) {
    c = c || { tipo: "pagar", vencimento: hoje() };
    abrirJanela("<h2>" + (c.id ? esc(c.descricao) : "Conta a pagar ou receber") + "</h2>" +
      (c.id ? '<div class="row"><span>' + (c.tipo === "pagar" ? "Pagar" : "Receber") + " · vence " + diaCurto(c.vencimento) + "</span><b>" + brl(c.valor) + "</b></div>" + (c.pago_em ? '<p class="muted">Pago em ' + diaCurto(c.pago_em) + "</p>" : "") +
        '<div class="btns">' + (c.pago_em ? "" : '<button class="pri" data-fa="pagar-ok" data-id="' + c.id + '">Marcar como ' + (c.tipo === "pagar" ? "paga" : "recebida") + " e lançar</button>") + '<button class="danger" data-fa="pagar-cancelar" data-id="' + c.id + '">Cancelar</button><button data-acao="fechar">Fechar</button></div>' :
        '<div class="grid2">' + campo("fp-tipo", "Tipo", sel("fp-tipo", [["pagar", "A pagar"], ["receber", "A receber"]], "pagar")) + campo("fp-valor", "Valor total (R$)", inp("fp-valor", "", ' inputmode="decimal"')) + "</div>" + campo("fp-desc", "Descrição", inp("fp-desc", "")) +
        '<div class="grid2">' + campo("fp-venc", "1º vencimento", '<input type="date" id="fp-venc" value="' + hoje() + '">') + campo("fp-parc", "Parcelas", inp("fp-parc", "1", ' inputmode="numeric"')) + "</div>" +
        '<div class="grid2">' + campo("fp-rec", "Repetir", sel("fp-rec", [["", "Não repete"], ["mensal", "Todo mês"], ["semanal", "Toda semana"], ["anual", "Todo ano"]], "")) + campo("fp-cat", "Categoria", sel("fp-cat", [["", "—"]].concat(meus(FD.cats).map(x => [x.id, x.nome])), "")) + "</div>" +
        '<p class="hint">Parcelado: o total é dividido sem sobrar centavo; cada parcela fica com seu vencimento.</p><div id="fp-msg"></div><div class="btns"><button class="pri" data-fa="salvar-pagar">Salvar</button><button data-acao="fechar">Fechar</button></div>'));
  }
  function janelaDespesa(d, mov) {
    const eu = FD.uid, ele = FD.parceiro.user_id;
    d = d || { quando: mov ? F.diaDe(mov.quando) : hoje(), valor: mov ? mov.valor : "", descricao: mov ? (mov.contraparte || mov.descricao) : "", categoria: "alimentacao", divisao: "meio", pagador_id: eu, recorrente: false };
    const meu = d.criado_por ? d.criado_por === eu : true;
    abrirJanela("<h2>" + (d.id ? "Despesa da casa" : "Nova despesa da casa") + "</h2>" + (!meu ? '<p class="hint">Criada por ' + esc(nomeDe(d.criado_por)) + ": só quem criou pode mudar.</p>" : "") +
      '<div class="grid2">' + campo("fd-valor", "Valor (R$)", inp("fd-valor", din(d.valor), ' inputmode="decimal"')) + campo("fd-dia", "Data", '<input type="date" id="fd-dia" value="' + String(d.quando).slice(0, 10) + '">') + "</div>" +
      campo("fd-desc", "Descrição", inp("fd-desc", d.descricao)) +
      '<div class="grid2">' + campo("fd-cat", "Categoria", sel("fd-cat", F.CATEGORIAS_CASA, d.categoria)) + campo("fd-pag", "Quem pagou", sel("fd-pag", [[eu, nomeDe(eu)], [ele, nomeDe(ele)]], d.pagador_id)) + "</div>" +
      '<div class="grid2">' + campo("fd-div", "Divisão", sel("fd-div", F.DIVISOES, d.divisao)) + campo("fd-x", "Parte de " + nomeDe(eu) + " (% ou R$)", inp("fd-x", d.id ? din((d.partes || {})[eu]) : "", ' inputmode="decimal" placeholder="Só para % ou fixo"')) + "</div>" +
      '<label class="row" style="justify-content:flex-start;gap:8px"><input type="checkbox" id="fd-rec"' + (d.recorrente ? " checked" : "") + "> Conta que se repete todo mês</label>" +
      (d.id ? '<p class="muted">Partes: ' + Object.entries(d.partes || {}).map(([u, v]) => esc(nomeDe(u)) + " " + brl(v)).join(" · ") + "</p>" : "") +
      (mov ? '<p class="hint">Fica ligada ao seu lançamento pessoal, sem contar o gasto duas vezes.</p>' : "") +
      '<div id="fd-msg"></div><div class="btns">' + (meu && !d.cancelado ? '<button class="pri" data-fa="salvar-despesa" data-id="' + (d.id || "") + '" data-mov="' + (mov ? mov.id : "") + '">Salvar</button>' : "") + (d.id && meu && !d.cancelado ? '<button class="danger" data-fa="cancelar-despesa" data-id="' + d.id + '">Cancelar despesa</button>' : "") + '<button data-acao="fechar">Fechar</button></div>');
  }
  function janelaAcerto(pre) {
    const eu = FD.uid, ele = FD.parceiro.user_id;
    pre = pre || { de: eu, para: ele, v: "" };
    abrirJanela('<h2>Acerto entre vocês</h2><p class="hint">Ex.: você pagou o mercado e a outra pessoa te mandou a metade. Isso acerta a conta, sem virar renda nem despesa.</p>' +
      '<div class="grid2">' + campo("fa-de", "Quem enviou", sel("fa-de", [[eu, nomeDe(eu)], [ele, nomeDe(ele)]], pre.de)) + campo("fa-para", "Para", sel("fa-para", [[ele, nomeDe(ele)], [eu, nomeDe(eu)]], pre.para)) + "</div>" +
      '<div class="grid2">' + campo("fa-valor", "Valor (R$)", inp("fa-valor", din(pre.v), ' inputmode="decimal"')) + campo("fa-dia", "Data", '<input type="date" id="fa-dia" value="' + hoje() + '">') + "</div>" + campo("fa-desc", "Observação", inp("fa-desc", "")) +
      (ehLegado(eu) ? "" : campo("fa-mov", "É este lançamento meu (opcional)", sel("fa-mov", [["", "Não ligar"]].concat(meus(FD.movs).filter(m => !m.cancelado && m.natureza === "normal").slice(0, 40).map(m => [m.id, diaCurto(F.diaDe(m.quando)) + " " + (m.contraparte || "") + " " + brl(m.valor)])), ""))) +
      '<div id="fa-msg"></div><div class="btns"><button class="pri" data-fa="salvar-acerto">Salvar</button><button data-acao="fechar">Fechar</button></div>');
  }

  /* ---------- ações ---------- */
  const val = id => { const el = document.getElementById(id); return el ? el.value : ""; };
  const erroEm = (id, t) => { const el = document.getElementById(id); if (el) el.innerHTML = '<div class="errmsg">' + esc(t) + "</div>"; };
  async function salvar(p, idMsg, oque) { const r = await p; if (r.error) { erroEm(idMsg, falhou(r.error, oque)); return null; } return r; }
  async function depois(t) { fecharJanela(); fmsg = t || ""; ferro = ""; await carregar(); redesenhar(); }

  async function faz(a, ds) {
    if (ocupado) return; ocupado = true;
    try { await faz0(a, ds); } catch (e) { ferro = "Algo deu errado: " + (e.message || e); redesenhar(); } finally { ocupado = false; }
  }
  async function faz0(a, ds) {
    switch (a) {
      case "aba": FL.aba = ds.v; FL.vista = FL.vista || "painel"; fmsg = ""; salvarFL(); redesenhar(); window.scrollTo(0, 0); return;
      case "vista": FL.vista = ds.v; fmsg = ""; salvarFL(); redesenhar(); return;
      case "vista-casa": FL.vistaCasa = ds.v; salvarFL(); redesenhar(); return;
      case "per": FL.per = ds.v; salvarFL(); redesenhar(); return;
      case "mes": FL.mes = addMes(mesDe(), +ds.n); FL.filtro = {}; salvarFL(); await carregarLegado(); redesenhar(); return;
      case "filtrar": FL.filtro = { de: val("ff-de"), ate: val("ff-ate"), cat: val("ff-cat"), conta: val("ff-conta"), tipo: val("ff-tipo"), busca: val("ff-busca"), cancelados: document.getElementById("ff-canc").checked }; salvarFL(); redesenhar(); return;
      case "limpar-filtro": FL.filtro = {}; salvarFL(); redesenhar(); return;
      case "novo-mov": janelaMov(null); return;
      case "mov": janelaMov(FD.movs.find(m => m.id === ds.id)); return;
      case "salvar-mov": {
        const v = parseValor(val("fm-valor")), dia = val("fm-dia");
        if (!(v > 0) || !dia) return erroEm("fm-msg", "Coloque o valor e a data.");
        const nat = val("fm-nat");
        if (nat === "transferencia_propria" && !val("fm-destino")) return erroEm("fm-msg", "Escolha a conta de destino.");
        const row = { tipo: val("fm-tipo"), valor: v, quando: new Date(dia + "T12:00:00").toISOString(), conta_id: val("fm-conta") || null, contraparte: val("fm-cp").trim(), descricao: val("fm-desc").trim(),
          categoria_id: val("fm-cat") || null, forma: val("fm-forma") || null, natureza: nat, conta_destino_id: nat === "transferencia_propria" ? val("fm-destino") : null, pendente: false, motivo_pendente: null };
        if (ds.id) {
          const antes = FD.movs.find(m => m.id === ds.id);
          const r = await salvar(sb.from("pf_movimentos").update(Object.assign(row, { atualizado_em: new Date().toISOString() })).eq("id", ds.id), "fm-msg", "salvar");
          if (!r) return;
          if (antes && antes.categoria_id !== row.categoria_id && row.categoria_id && row.contraparte) await aprender(row, row.categoria_id, nat);
          return depois("Lançamento atualizado.");
        }
        const r = await salvar(sb.from("pf_movimentos").insert(Object.assign(row, { chave_dedup: F.chaveDedup({}), explicacao: "Lançado à mão" })).select().single(), "fm-msg", "salvar");
        if (!r) return;
        await sb.from("pf_evidencias").insert({ movimento_id: r.data.id, origem: "manual", ref: "man|" + r.data.id });
        const casa = document.getElementById("fm-casa");
        if (casa && casa.checked && FD.casa) { await carregar(); return janelaDespesa(null, r.data); }
        return depois("Lançamento salvo.");
      }
      case "cancelar-mov": {
        const motivo = prompt("Por que cancelar? (fica no histórico)");
        if (motivo == null) return;
        const r = await sb.from("pf_movimentos").update({ cancelado: true, cancelado_motivo: motivo || "Sem motivo", atualizado_em: new Date().toISOString() }).eq("id", ds.id);
        if (r.error) return erroEm("fm-msg", falhou(r.error, "cancelar"));
        return depois("Lançamento cancelado. Ele continua no histórico.");
      }
      case "nova-conta": janelaConta(null); return;
      case "conta": janelaConta(FD.contas.find(c => c.id === ds.id)); return;
      case "salvar-conta": {
        const nome = val("fc-nome").trim(), s = parseValor(val("fc-saldo") || "0");
        if (!nome || !isFinite(s)) return erroEm("fc-msg", "Coloque o nome e o saldo inicial.");
        const lim = parseValor(val("fc-lim")), vd = parseInt(val("fc-vence"), 10);
        const row = { nome, tipo: val("fc-tipo"), banco: val("fc-banco") || null, saldo_inicial: s, saldo_inicial_em: val("fc-em") || hoje(), limite: isFinite(lim) ? lim : null, vence_dia: vd >= 1 && vd <= 31 ? vd : null };
        const el = document.getElementById("fc-ativo"); if (el) row.ativo = el.checked;
        const r = await salvar(ds.id ? sb.from("pf_contas").update(row).eq("id", ds.id) : sb.from("pf_contas").insert(row), "fc-msg", "salvar a conta");
        if (r) return depois("Conta salva.");
        return;
      }
      case "nova-pagar": janelaPagar(null); return;
      case "conta-pagar": janelaPagar(FD.pagar.find(c => c.id === ds.id)); return;
      case "salvar-pagar": {
        const v = parseValor(val("fp-valor")), n = Math.max(1, Math.min(48, parseInt(val("fp-parc"), 10) || 1)), desc = val("fp-desc").trim(), venc = val("fp-venc");
        if (!(v > 0) || !desc || !venc) return erroEm("fp-msg", "Coloque descrição, valor e vencimento.");
        const grupo = n > 1 ? crypto.randomUUID() : null;
        const rows = F.parcelas(v, n, venc).map(p => ({ descricao: desc, tipo: val("fp-tipo"), valor: p.valor, vencimento: p.vencimento, parcela: n > 1 ? p.parcela : null, parcelas: n > 1 ? n : null, grupo, recorrencia: val("fp-rec") || null, categoria_id: val("fp-cat") || null }));
        if (await salvar(sb.from("pf_contas_pagar").insert(rows), "fp-msg", "salvar")) return depois(n > 1 ? n + " parcelas criadas." : "Conta salva.");
        return;
      }
      case "pagar-ok": {
        const c = FD.pagar.find(x => x.id === ds.id); if (!c) return;
        const dia = hoje();
        const m = await sb.from("pf_movimentos").insert({ tipo: c.tipo === "pagar" ? "saida" : "entrada", valor: c.valor, quando: new Date(dia + "T12:00:00").toISOString(), descricao: c.descricao + (c.parcelas ? " " + c.parcela + "/" + c.parcelas : ""), contraparte: c.descricao, categoria_id: c.categoria_id, conta_id: c.conta_id, chave_dedup: "conta|" + c.id, explicacao: "Conta marcada como paga" }).select().single();
        if (m.error && m.error.code !== "23505") { ferro = falhou(m.error, "lançar o pagamento"); return redesenhar(); }
        await sb.from("pf_contas_pagar").update({ pago_em: dia, movimento_id: m.data ? m.data.id : null }).eq("id", c.id);
        if (c.recorrencia && !c.parcelas) {
          const d = F.pd(c.vencimento); if (c.recorrencia === "mensal") d.setMonth(d.getMonth() + 1); else if (c.recorrencia === "anual") d.setFullYear(d.getFullYear() + 1); else d.setDate(d.getDate() + 7);
          await sb.from("pf_contas_pagar").insert({ descricao: c.descricao, tipo: c.tipo, valor: c.valor, vencimento: F.ymd(d), recorrencia: c.recorrencia, categoria_id: c.categoria_id, conta_id: c.conta_id });
        }
        return depois("Pago e lançado." + (c.recorrencia ? " A próxima já está na lista." : ""));
      }
      case "pagar-cancelar": await sb.from("pf_contas_pagar").update({ cancelado: true }).eq("id", ds.id); return depois("Conta cancelada.");
      case "nova-meta": {
        const nome = prompt("Nome da meta"); if (!nome) return;
        const alvo = parseValor(prompt("Quanto quer juntar (R$)?") || ""); if (!(alvo > 0)) return;
        await sb.from("pf_metas").insert({ nome: nome.trim(), alvo }); return depois("Meta criada.");
      }
      case "meta": {
        const m = FD.metas.find(x => x.id === ds.id); if (!m || m.titular_id !== FD.uid) return;
        const v = parseValor(prompt("Quanto já tem guardado para \"" + m.nome + "\"?", din(m.guardado)) || ""); if (!isFinite(v)) return;
        await sb.from("pf_metas").update({ guardado: v }).eq("id", m.id); return depois("Meta atualizada.");
      }
      case "novo-orc": {
        abrirJanela("<h2>Limite do mês</h2>" + campo("fo-cat", "Categoria", sel("fo-cat", meus(FD.cats).filter(c => c.tipo === "saida").map(c => [c.id, c.nome]), "")) + campo("fo-lim", "Limite (R$)", inp("fo-lim", "", ' inputmode="decimal"')) + '<div id="fo-msg"></div><div class="btns"><button class="pri" data-fa="salvar-orc">Salvar</button><button data-acao="fechar">Fechar</button></div>');
        return;
      }
      case "salvar-orc": {
        const v = parseValor(val("fo-lim")); if (!(v >= 0)) return erroEm("fo-msg", "Coloque o limite.");
        if (await salvar(sb.from("pf_orcamentos").upsert({ titular_id: FD.uid, mes: mesDe(), categoria_id: val("fo-cat"), limite: v }), "fo-msg", "salvar")) return depois("Limite salvo.");
        return;
      }
      case "ev-mesma": {
        const e = FD.evid.find(x => x.id === ds.ev); if (!e) return;
        await sb.from("pf_evidencias").update({ movimento_id: ds.id, situacao: "vinculada" }).eq("id", e.id);
        return depois("Juntado ao lançamento existente: conta uma vez só.");
      }
      case "ev-nova": {
        const e = FD.evid.find(x => x.id === ds.ev); if (!e) return;
        const d = e.dados || {};
        const m = await sb.from("pf_movimentos").insert({ conta_id: d.conta_id || null, quando: d.quando, tipo: d.tipo, valor: d.valor, contraparte: d.contraparte, descricao: d.texto, chave_dedup: "rev|" + e.id, pendente: true, motivo_pendente: "Escolha a categoria", explicacao: "Você confirmou que é outro lançamento" }).select().single();
        if (m.error) { ferro = falhou(m.error, "lançar"); return redesenhar(); }
        await sb.from("pf_evidencias").update({ movimento_id: m.data.id, situacao: "vinculada" }).eq("id", e.id);
        return depois("Lançado como outro lançamento.");
      }
      case "importar": {
        abrirJanela('<h2>Importar extrato</h2><p class="muted">CSV ou OFX do seu banco. Importar o mesmo arquivo de novo não muda nada.</p>' + campo("fi-conta", "Conta", sel("fi-conta", meus(FD.contas).map(c => [c.id, c.nome]), "")) +
          campo("fi-arq", "Arquivo", '<input type="file" id="fi-arq" accept=".csv,.ofx,.txt,text/csv">') + '<div class="grid2">' + campo("fi-saldo", "Saldo final do extrato (opcional)", inp("fi-saldo", "", ' inputmode="decimal"')) + campo("fi-em", "Saldo do dia", '<input type="date" id="fi-em" value="' + hoje() + '">') + "</div>" +
          '<div id="fi-msg"></div><div class="btns"><button class="pri" data-fa="importar-ok">Importar</button><button data-acao="fechar">Fechar</button></div>');
        if (!meus(FD.contas).length) erroEm("fi-msg", "Cadastre a conta primeiro (aba Contas).");
        return;
      }
      case "importar-ok": {
        const el = document.getElementById("fi-arq"), cid = val("fi-conta");
        if (!cid) return erroEm("fi-msg", "Cadastre e escolha a conta.");
        if (!el.files || !el.files[0]) return erroEm("fi-msg", "Escolha o arquivo.");
        const txt = await el.files[0].text(), conta = FD.contas.find(c => c.id === cid);
        const hash = "sha256:" + Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(txt)))).map(b => b.toString(16).padStart(2, "0")).join("");
        const sf = parseValor(val("fi-saldo"));
        const imp = await sb.from("pf_importacoes").insert({ conta_id: cid, formato: /<OFX>|<STMTTRN>/i.test(txt) ? "ofx" : "csv", hash_arquivo: hash, nome_arquivo: el.files[0].name, saldo_final_extrato: isFinite(sf) ? sf : null, saldo_final_em: isFinite(sf) ? val("fi-em") : null }).select().single();
        if (imp.error && imp.error.code === "23505") return erroEm("fi-msg", "Esse arquivo já foi importado. Nada mudou.");
        if (imp.error) return erroEm("fi-msg", falhou(imp.error, "importar"));
        const itens = LE.lerExtrato(txt, el.files[0].name, conta.banco || "Nubank");
        let n = 0;
        for (const it of itens) {
          const fit = /^ofx\|/.test(it.chave) && !/\|/.test(it.chave.slice(4)) ? it.chave.slice(4) : null;
          if (await registrar(Object.assign({}, it, { origem: "extrato", ref: it.chave, id_banco: fit }), imp.data.id, cid)) n++;
        }
        await sb.from("pf_importacoes").update({ linhas: itens.length }).eq("id", imp.data.id);
        return depois(itens.length + " linha(s) lidas; " + n + " conferidas. As duvidosas estão em Revisar.");
      }
      case "exportar": {
        const [de, ate] = perMes(), l = meus(FD.movs).filter(m => F.diaDe(m.quando) >= de && F.diaDe(m.quando) <= ate);
        const csv = "\ufeffData;Descrição;Favorecido;Valor;Tipo;Conta;Categoria;Natureza;Situação\n" + l.map(m => [F.diaDe(m.quando).split("-").reverse().join("/"), m.descricao || "", m.contraparte || "", (m.tipo === "saida" ? "-" : "") + String(m.valor).replace(".", ","), m.tipo, contaNome(m.conta_id), catNome(m.categoria_id), m.natureza, m.cancelado ? "cancelado" : m.pendente ? "revisar" : "ok"].map(x => '"' + String(x).replace(/"/g, '""') + '"').join(";")).join("\n");
        const nome = "pessoal-" + mesDe() + ".csv", b64 = btoa(unescape(encodeURIComponent(csv)));
        if (NATIVO && Avisos) await Avisos.abrirArquivo({ nome, base64: b64, tipo: "text/csv" });
        else { const aEl = document.createElement("a"); aEl.href = "data:text/csv;base64," + b64; aEl.download = nome; aEl.click(); }
        return;
      }
      case "historico": {
        const r = await sb.from("hist_alteracoes").select("*").order("em", { ascending: false }).limit(60);
        abrirJanela("<h2>Histórico de alterações</h2>" + ((r.data || []).map(h => '<div class="row"><span class="grow trunc">' + new Date(h.em).toLocaleString("pt-BR") + " · " + esc(nomeDe(h.autor)) + " · " + esc(({ INSERT: "criou", UPDATE: "mudou", DELETE: "apagou" })[h.acao]) + " " + esc(h.tabela.replace(/^(pf|casa)_/, "")) + "</span></div>").join("") || vazio("Nada ainda.")) + '<div class="btns"><button data-acao="fechar">Fechar</button></div>');
        return;
      }
      // casa
      case "nova-despesa": if (!FD.casa) return; janelaDespesa(null); return;
      case "despesa": janelaDespesa(FD.despesas.find(d => d.id === ds.id)); return;
      case "salvar-despesa": {
        const v = parseValor(val("fd-valor")), dia = val("fd-dia"), div = val("fd-div"), eu = FD.uid, ele = FD.parceiro.user_id, pag = val("fd-pag");
        if (!(v > 0) || !dia) return erroEm("fd-msg", "Coloque o valor e a data.");
        let partes;
        try {
          const x = parseValor(val("fd-x")), [de, ate] = [dia.slice(0, 7) + "-01", fimMes(dia.slice(0, 7))];
          const rEu = rendaDe(eu, de, ate), rEle = rendaDe(ele, de, ate);
          if (div === "proporcional_renda" && (rEu == null || rEle == null)) throw new Error("Para dividir pela renda, os dois precisam autorizar a consulta das finanças pessoais.");
          partes = F.dividir(v, div, eu, ele, { pagador: pag, pctA: x, fixoA: x, rendaA: rEu, rendaB: rEle });
        } catch (e) { return erroEm("fd-msg", e.message); }
        const row = { casa_id: FD.casa, pagador_id: pag, quando: dia, valor: v, descricao: val("fd-desc").trim(), categoria: val("fd-cat"), divisao: div, partes, recorrente: document.getElementById("fd-rec").checked, vencimento: document.getElementById("fd-rec").checked ? dia : null };
        if (ds.mov) { const m = FD.movs.find(x => x.id === ds.mov); if (m && m.titular_id === pag) row.movimento_id = m.id; }
        if (await salvar(ds.id ? sb.from("casa_despesas").update(row).eq("id", ds.id) : sb.from("casa_despesas").insert(row), "fd-msg", "salvar a despesa")) return depois("Despesa da casa salva.");
        return;
      }
      case "cancelar-despesa": await sb.from("casa_despesas").update({ cancelado: true }).eq("id", ds.id); return depois("Despesa cancelada (continua no histórico).");
      case "novo-acerto": if (!FD.casa) return; janelaAcerto(ds.de ? { de: ds.de, para: ds.para, v: ds.v } : null); return;
      case "acerto": {
        const x = FD.acertos.find(a => a.id === ds.id); if (!x || x.criado_por !== FD.uid || x.cancelado) return;
        if (confirm("Cancelar este acerto de " + brl(x.valor) + "?")) { await sb.from("casa_acertos").update({ cancelado: true }).eq("id", x.id); return depois("Acerto cancelado."); }
        return;
      }
      case "salvar-acerto": {
        const v = parseValor(val("fa-valor")), de = val("fa-de"), para = val("fa-para");
        if (!(v > 0)) return erroEm("fa-msg", "Coloque o valor.");
        if (de === para) return erroEm("fa-msg", "Quem enviou e quem recebeu precisam ser diferentes.");
        const mov = val("fa-mov") || null;
        if (await salvar(sb.from("casa_acertos").insert({ casa_id: FD.casa, de_id: de, para_id: para, valor: v, quando: val("fa-dia"), descricao: val("fa-desc").trim() || null, movimento_id: mov }), "fa-msg", "salvar o acerto")) {
          if (mov) await sb.from("pf_movimentos").update({ natureza: "reembolso_casa", atualizado_em: new Date().toISOString() }).eq("id", mov);
          return depois("Acerto salvo. O gasto da casa não muda.");
        }
        return;
      }
      case "novo-objetivo": {
        const nome = prompt("Objetivo (ex.: Reserva de emergência, Viagem)"); if (!nome) return;
        const alvo = parseValor(prompt("Quanto querem juntar (R$)?") || ""); if (!(alvo > 0)) return;
        const tipo = /reserva|emerg/i.test(nome) ? "reserva" : /viag/i.test(nome) ? "viagem" : /compr/i.test(nome) ? "compra" : "outro";
        await sb.from("casa_objetivos").insert({ casa_id: FD.casa, nome: nome.trim(), alvo, tipo }); return depois("Objetivo criado.");
      }
      case "objetivo": {
        const o = FD.objetivos.find(x => x.id === ds.id); if (!o) return;
        const v = parseValor(prompt("Quanto você está guardando para \"" + o.nome + "\" agora (R$)?") || ""); if (!(v > 0)) return;
        await sb.from("casa_contribuicoes").insert({ casa_id: FD.casa, objetivo_id: o.id, membro_id: FD.uid, valor: v, quando: hoje() }); return depois("Contribuição registrada com seu nome.");
      }
      case "convidar-casal": await sb.from("fam_casal").insert({ convidou: FD.uid, convidado: ds.id }); return depois("Convite enviado.");
      case "aceitar-casal": { const r = await sb.rpc("fam_aceitar_casal", { p_id: ds.id }); if (r.error) { ferro = falhou(r.error, "aceitar"); return redesenhar(); } return depois("Pronto: a Nossa Casa está aberta."); }
      case "desfazer-casal": if (!confirm("Desfazer o vínculo fecha a Nossa Casa e corta a consulta dos dois lados. Continuar?")) return; await sb.rpc("fam_revogar_casal"); return depois("Vínculo desfeito.");
      case "compartilhar": {
        const p = FD.parceiro; if (!p) return;
        const ja = FD.comps.find(c => c.dono === FD.uid && c.leitor === p.user_id);
        const r = ds.v === "1" ? (ja ? await sb.from("fam_compartilhamentos").update({ revogado_em: null, autorizado_em: new Date().toISOString() }).eq("dono", FD.uid).eq("leitor", p.user_id) : await sb.from("fam_compartilhamentos").insert({ dono: FD.uid, leitor: p.user_id }))
          : await sb.from("fam_compartilhamentos").update({ revogado_em: new Date().toISOString() }).eq("dono", FD.uid).eq("leitor", p.user_id);
        if (r.error) { ferro = falhou(r.error, "mudar o compartilhamento"); return redesenhar(); }
        return depois(ds.v === "1" ? p.nome + " agora pode consultar suas finanças pessoais." : p.nome + " não vê mais suas finanças pessoais.");
      }
      case "capturar": {
        if (!Avisos) { fmsg = "Só funciona no app instalado no celular."; return redesenhar(); }
        if (ds.v === "1") { const d = await Avisos.dono(); if (d.dono && d.dono !== FD.uid && !confirm("Este celular está ligado a outra pessoa. Passar a ler os avisos para você?")) return; await Avisos.definirDono({ uid: FD.uid, adotar: false }); await sb.from("pf_dispositivos").upsert({ id: "android", titular_id: FD.uid, revogado_em: null }); }
        else { await Avisos.definirDono({ uid: "" }); await sb.from("pf_dispositivos").update({ revogado_em: new Date().toISOString() }).eq("titular_id", FD.uid); }
        fmsg = ds.v === "1" ? "Avisos ligados. Libere o acesso a notificações do Android se ainda não liberou." : "Avisos desligados neste celular.";
        if (ds.v === "1" && Avisos.abrirAjustes) { try { const st = await Avisos.status(); if (!st.liberado) await Avisos.abrirAjustes(); } catch (e) {} }
        return redesenhar();
      }
      case "nova-cat": { const n = val("fa-ncat").trim(); if (!n) return; const r = await sb.from("pf_categorias").insert({ nome: n, tipo: val("fa-ncat-t"), ordem: 100 + FD.cats.length }); if (r.error) { ferro = falhou(r.error, "criar"); return redesenhar(); } return depois("Categoria criada."); }
      case "mudar-nome": { const n = prompt("Seu nome", FD.eu.nome); if (!n || !n.trim()) return; await sb.from("fam_membros").update({ nome: n.trim() }).eq("user_id", FD.uid); return depois("Nome atualizado."); }
      case "mudar-senha": {
        abrirJanela('<h2>Trocar senha</h2><form id="fa-senha-form">' + campo("fa-s1", "Nova senha", '<input type="password" id="fa-s1" autocomplete="new-password" minlength="8">') + campo("fa-s2", "Repita", '<input type="password" id="fa-s2" autocomplete="new-password">') + '<div id="fa-smsg"></div><div class="btns"><button class="pri" type="button" data-fa="senha-ok">Salvar</button><button type="button" data-acao="fechar">Fechar</button></div></form>');
        return;
      }
      case "senha-ok": {
        const s1 = val("fa-s1"), s2 = val("fa-s2");
        if (s1.length < 8) return erroEm("fa-smsg", "Use pelo menos 8 caracteres.");
        if (s1 !== s2) return erroEm("fa-smsg", "As duas senhas estão diferentes.");
        const r = await sb.auth.updateUser({ password: s1 });
        if (r.error) return erroEm("fa-smsg", "Não deu pra trocar: " + r.error.message);
        return depois("Senha trocada.");
      }
      case "convite": {
        const nome = val("fa-cv-nome").trim(), email = val("fa-cv-email").trim().toLowerCase();
        if (!nome || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { ferro = "Coloque nome e e-mail válidos."; return redesenhar(); }
        const r = await sb.from("fam_convites").insert({ email, nome });
        if (r.error) { ferro = falhou(r.error, "criar o convite"); return redesenhar(); }
        return depois("Convite criado. " + nome + " entra em \"Primeiro acesso\" com esse e-mail.");
      }
      case "sair": await sairFamilia(); return;
    }
  }
  async function sairFamilia() {
    limpar();
    try { await sb.auth.signOut({ scope: "local" }); } catch (e) {}
    D = vazio(); erro = ""; render();
  }

  document.addEventListener("click", e => {
    const b = e.target.closest("[data-fa]");
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    faz(b.dataset.fa, b.dataset);
  }, true);
  document.addEventListener("change", e => { if (e.target.id === "fm-nat") { const d = document.getElementById("fm-dest"); if (d) d.hidden = e.target.value !== "transferencia_propria"; } });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && ativo) { carregar().then(renderFam); sincronizarAvisos(); } });

  return { iniciar, limpar, emModoFamilia, renderFam, abrirParaBruno, vBruno, carregar, sincronizarAvisos, dados: () => FD };
})();
