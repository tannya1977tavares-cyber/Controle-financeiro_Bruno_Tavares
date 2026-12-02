"use strict";
/* Módulo Família: regras de cálculo das finanças pessoais por titular e da Nossa Casa.
   Sem tela e sem banco aqui: dá pra testar no Node. As mesmas contas existem no servidor
   (supabase/familia/001_familia.sql); aqui servem para mostrar na hora e funcionar sem internet. */
(function (raiz) {

const r2 = v => Math.round((+v || 0) * 100) / 100;
const cent = v => Math.round((+v || 0) * 100);
const pad = n => String(n).padStart(2, "0");
const ymd = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const pd = s => { const [y, m, d] = String(s).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
const diaDe = q => ymd(new Date(q));
const addDias = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ymd(d); };
const segunda = dia => { const d = pd(dia); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return ymd(d); };
const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const CATEGORIAS_CASA = [["moradia", "Moradia"], ["agua", "Água"], ["luz", "Luz"], ["internet", "Internet"], ["alimentacao", "Alimentação"],
  ["transporte", "Transporte"], ["saude", "Saúde"], ["lazer", "Lazer"], ["outros", "Outros"]];
const DIVISOES = [["meio", "50/50"], ["percentual", "Porcentagem"], ["fixo", "Valor fixo"], ["proporcional_renda", "Proporcional à renda"]];
// só "normal" entra em renda e gasto; o resto mexe no saldo da conta mas não infla os totais
const NATUREZAS = [["normal", "Normal"], ["transferencia_propria", "Entre minhas contas"], ["transferencia_familia", "Transferência no casal"],
  ["reembolso_casa", "Acerto da casa"], ["ajuste_conciliado", "Ajuste conferido"]];
const contaNosTotais = m => !m.cancelado && (m.natureza || "normal") === "normal";

/* ---------- divisão de uma despesa da casa ----------
   devolve {idA: valor, idB: valor} somando exatamente o total (centavo que sobra vai pra quem pagou) */
function dividir(valor, divisao, a, b, o) {
  o = o || {};
  const t = cent(valor);
  if (!(t > 0)) throw new Error("Valor inválido");
  let ca;
  if (divisao === "meio") ca = Math.floor(t / 2);
  else if (divisao === "percentual") {
    const p = +o.pctA;
    if (!(p >= 0 && p <= 100)) throw new Error("Porcentagem deve ficar entre 0 e 100");
    ca = Math.round(t * p / 100);
  } else if (divisao === "fixo") {
    const f = cent(o.fixoA);
    if (!(f >= 0 && f <= t)) throw new Error("O valor fixo não pode passar do total");
    ca = f;
  } else if (divisao === "proporcional_renda") {
    const ra = +o.rendaA || 0, rb = +o.rendaB || 0;
    if (!(ra + rb > 0)) throw new Error("Sem renda no mês para dividir proporcionalmente");
    ca = Math.round(t * ra / (ra + rb));
  } else throw new Error("Divisão desconhecida");
  let cb = t - ca;
  // centavo ímpar no 50/50 fica com quem pagou
  if (divisao === "meio" && t % 2 && o.pagador === a) { ca += 1; cb -= 1; }
  return { [a]: ca / 100, [b]: cb / 100 };
}

/* ---------- painel da casa (mesma conta do servidor: casa_resumo) ----------
   gasto da casa = soma das despesas; acertos/reembolsos nunca entram como gasto nem receita */
function resumoCasa(despesas, acertos, membros, de, ate) {
  const noPer = d => d >= de && d <= ate;
  const ds = (despesas || []).filter(d => !d.cancelado && noPer(String(d.quando).slice(0, 10)));
  const as = (acertos || []).filter(x => !x.cancelado && noPer(String(x.quando).slice(0, 10)));
  const porCat = {};
  ds.forEach(d => { porCat[d.categoria] = r2((porCat[d.categoria] || 0) + +d.valor); });
  const m = {};
  membros.forEach(u => {
    const pagou = r2(ds.filter(d => d.pagador_id === u).reduce((s, d) => s + +d.valor, 0));
    const parte = r2(ds.reduce((s, d) => s + (+((d.partes || {})[u]) || 0), 0));
    const enviou = r2(as.filter(x => x.de_id === u).reduce((s, x) => s + +x.valor, 0));
    const recebeu = r2(as.filter(x => x.para_id === u).reduce((s, x) => s + +x.valor, 0));
    m[u] = { pagou, parte, enviou, recebeu, saldo: r2(pagou - parte + enviou - recebeu) };
  });
  return { gasto: r2(ds.reduce((s, d) => s + +d.valor, 0)), porCategoria: porCat, membros: m, despesas: ds.length };
}

/* quem deve a quem, em uma frase de dados: {de, para, valor} ou null */
function acertoPendente(res, a, b) {
  const sa = res.membros[a] ? res.membros[a].saldo : 0;
  if (Math.abs(sa) < 0.01) return null;
  return sa > 0 ? { de: b, para: a, valor: r2(sa) } : { de: a, para: b, valor: r2(-sa) };
}

/* ---------- totais pessoais ---------- */
function totais(movs, de, ate) {
  const l = (movs || []).filter(m => contaNosTotais(m) && diaDe(m.quando) >= de && diaDe(m.quando) <= ate);
  const ent = r2(l.filter(m => m.tipo === "entrada").reduce((s, m) => s + +m.valor, 0));
  const sai = r2(l.filter(m => m.tipo === "saida").reduce((s, m) => s + +m.valor, 0));
  return { entradas: ent, saidas: sai, resultado: r2(ent - sai), economia: ent > 0 ? r2((ent - sai) / ent * 100) : 0, n: l.length };
}

function porCategoria(movs, cats, de, ate, tipo) {
  const nome = id => ((cats || []).find(c => c.id === id) || {}).nome || "Sem categoria";
  const out = {};
  (movs || []).filter(m => contaNosTotais(m) && m.tipo === (tipo || "saida") && diaDe(m.quando) >= de && diaDe(m.quando) <= ate)
    .forEach(m => { const k = nome(m.categoria_id); out[k] = r2((out[k] || 0) + +m.valor); });
  return Object.entries(out).sort((x, y) => y[1] - x[1]).map(([nome, v]) => ({ nome, v }));
}

/* evolução: uma linha por semana (segunda a domingo) ou por dia */
function evolucao(movs, de, ate, passo) {
  const out = [];
  let d = passo === "semana" ? segunda(de) : de;
  while (d <= ate) {
    const fim = passo === "semana" ? addDias(d, 6) : d;
    const t = totais(movs, d, fim);
    out.push({ de: d, ate: fim, entradas: t.entradas, saidas: t.saidas, resultado: t.resultado });
    d = addDias(fim, 1);
  }
  return out;
}

/* ---------- saldo e auditoria por conta ----------
   saldo calculado = saldo inicial + entradas − saídas (todas as naturezas, pois o dinheiro mexeu na conta).
   Nunca ajusta: só mostra a diferença para revisar. */
function saldoConta(conta, movs, ate) {
  const l = (movs || []).filter(m => m.conta_id === conta.id && !m.cancelado && diaDe(m.quando) > String(conta.saldo_inicial_em).slice(0, 10) && diaDe(m.quando) <= ate);
  const ent = r2(l.filter(m => m.tipo === "entrada").reduce((s, m) => s + +m.valor, 0));
  const sai = r2(l.filter(m => m.tipo === "saida").reduce((s, m) => s + +m.valor, 0));
  // transferência para outra conta minha: entra no destino
  const recebidas = r2((movs || []).filter(m => m.conta_destino_id === conta.id && !m.cancelado && m.natureza === "transferencia_propria"
    && diaDe(m.quando) > String(conta.saldo_inicial_em).slice(0, 10) && diaDe(m.quando) <= ate).reduce((s, m) => s + +m.valor, 0));
  return { inicial: r2(conta.saldo_inicial), entradas: r2(ent + recebidas), saidas: sai, saldo: r2(+conta.saldo_inicial + ent + recebidas - sai) };
}

function auditoria(conta, movs, extrato, ate) {
  const s = saldoConta(conta, movs, extrato && extrato.em ? extrato.em : ate);
  const pend = (movs || []).filter(m => m.conta_id === conta.id && !m.cancelado && m.pendente).length;
  const out = Object.assign({}, s, { pendentes: pend, extrato: extrato ? r2(extrato.saldo) : null, extratoEm: extrato ? extrato.em : null });
  out.diferenca = extrato ? r2(extrato.saldo - s.saldo) : null;
  out.ok = extrato ? Math.abs(out.diferenca) < 0.01 : null;
  return out;
}

/* ---------- duplicidade ----------
   Valor + data iguais NÃO bastam: duas compras iguais no mesmo dia são legítimas.
   Evidências fortes: identificador do banco. Depois: mesma conta, tipo, valor, contraparte e horário próximo,
   e só se a candidata ainda não tem evidência da mesma origem (duas linhas de extrato = duas compras). */
function chaveDedup(m) {
  if (m.id_banco) return "id|" + (m.conta_id || "") + "|" + m.id_banco;
  if (m.ref) return (m.origem || "x") + "|" + m.ref;
  return "man|" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function mesmaTransacao(nova, existentes, evidenciasDe) {
  evidenciasDe = evidenciasDe || (() => []);
  const cand = (existentes || []).filter(m => !m.cancelado && m.titular_id === nova.titular_id && m.tipo === nova.tipo
    && cent(m.valor) === cent(nova.valor) && (!nova.conta_id || !m.conta_id || m.conta_id === nova.conta_id));
  if (nova.id_banco) {
    const igual = cand.find(m => m.id_banco === nova.id_banco);
    if (igual) return { tipo: "mesma", mov: igual, motivo: "mesmo identificador do banco" };
  }
  const tNova = new Date(nova.quando).getTime(), temHora = nova.temHora !== false;
  const perto = cand.filter(m => {
    if (nova.id_banco && m.id_banco && m.id_banco !== nova.id_banco) return false; // ids diferentes = compras diferentes
    if (evidenciasDe(m).some(e => e.origem === nova.origem)) return false;         // já tem essa origem: é outra compra
    const dt = Math.abs(new Date(m.quando).getTime() - tNova);
    const mesmoDia = diaDe(m.quando) === diaDe(nova.quando);
    return temHora && m.temHora !== false ? dt <= 15 * 60000 : mesmoDia;
  });
  if (!perto.length) return { tipo: "nova" };
  const nc = norm(nova.contraparte);
  const mesmoNome = nc ? perto.filter(m => norm(m.contraparte) && (norm(m.contraparte).includes(nc) || nc.includes(norm(m.contraparte)))) : [];
  if (mesmoNome.length === 1 && (perto.length === 1 || nc)) return { tipo: "mesma", mov: mesmoNome[0], motivo: "mesmo valor, conta, contraparte e horário próximo" };
  return { tipo: "duvida", opcoes: perto, motivo: perto.length > 1 ? "mais de um lançamento parecido" : "contraparte diferente ou ausente" };
}

/* ---------- parcelamento: soma exata ---------- */
function parcelas(total, n, primeiroVenc) {
  const t = cent(total), base = Math.floor(t / n), sobra = t - base * n;
  const out = [];
  for (let i = 0; i < n; i++) {
    const d = pd(primeiroVenc); d.setMonth(d.getMonth() + i);
    out.push({ parcela: i + 1, parcelas: n, valor: (base + (i < sobra ? 1 : 0)) / 100, vencimento: ymd(d) });
  }
  return out;
}

/* contas a pagar: pagamento parcial não soma duas vezes (pago conta uma vez, o resto fica aberto) */
function situacaoConta(c, pagamentos) {
  const pago = r2((pagamentos || []).filter(p => !p.cancelado).reduce((s, p) => s + +p.valor, 0));
  return { valor: r2(c.valor), pago: Math.min(pago, r2(c.valor)), falta: r2(Math.max(0, c.valor - pago)), excedente: r2(Math.max(0, pago - c.valor)), quitada: pago >= +c.valor - 0.005 };
}

/* ---------- orçamento e alertas ---------- */
function orcamento(limites, movs, cats, mes) {
  const de = mes + "-01", d = pd(de); d.setMonth(d.getMonth() + 1); d.setDate(0); const ate = ymd(d);
  const gastos = {};
  porCategoria(movs, cats, de, ate, "saida").forEach(x => { gastos[x.nome] = x.v; });
  return (limites || []).map(l => {
    const nome = ((cats || []).find(c => c.id === l.categoria_id) || {}).nome || "?";
    const g = gastos[nome] || 0, pct = l.limite > 0 ? Math.round(g / l.limite * 100) : 0;
    return { categoria_id: l.categoria_id, nome, limite: r2(l.limite), gasto: g, pct, alerta: pct >= (l.alerta_pct || 80), estourou: g > l.limite };
  });
}

function vencimentos(contas, hoje, dias) {
  const ate = addDias(hoje, dias == null ? 7 : dias);
  return (contas || []).filter(c => !c.cancelado && !c.pago_em && String(c.vencimento).slice(0, 10) <= ate)
    .map(c => Object.assign({}, c, { atrasada: String(c.vencimento).slice(0, 10) < hoje }))
    .sort((a, b) => String(a.vencimento).localeCompare(String(b.vencimento)));
}

/* ---------- metas e objetivos ---------- */
function progressoObjetivo(obj, contribuicoes, membros) {
  const cs = (contribuicoes || []).filter(c => !c.cancelado && c.objetivo_id === obj.id);
  const total = r2(cs.reduce((s, c) => s + +c.valor, 0));
  const por = {};
  (membros || []).forEach(u => { por[u] = r2(cs.filter(c => c.membro_id === u).reduce((s, c) => s + +c.valor, 0)); });
  return { total, falta: r2(Math.max(0, obj.alvo - total)), pct: obj.alvo > 0 ? Math.min(100, Math.round(total / obj.alvo * 100)) : 0, por };
}

/* ---------- fila local por titular (troca de login no mesmo celular) ----------
   cada item guarda o titular; só sai da fila para o titular dono. Sem dono = não envia. */
function filaDoTitular(itens, titular) { return (itens || []).filter(a => a.titular && a.titular === titular); }

const api = { CATEGORIAS_CASA, DIVISOES, NATUREZAS, contaNosTotais, dividir, resumoCasa, acertoPendente, totais, porCategoria, evolucao,
  saldoConta, auditoria, chaveDedup, mesmaTransacao, parcelas, situacaoConta, orcamento, vencimentos, progressoObjetivo, filaDoTitular,
  r2, ymd, pd, diaDe, addDias, segunda, norm };
if (typeof module !== "undefined" && module.exports) module.exports = api; else raiz.Familia = api;
})(typeof window !== "undefined" ? window : globalThis);
