/* Prévia navegável: substitui o Supabase por um banco em memória com dados FICTÍCIOS.
   Nada aqui fala com o servidor real. Abra previa.html?u=josias ou ?u=bruno. */
(function () {
  const U = { bruno: "00000000-0000-0000-0000-00000000b001", josias: "00000000-0000-0000-0000-00000000a002" };
  const quem = (new URLSearchParams(location.search).get("u") || "josias");
  const uid = U[quem] || null;
  const id = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));
  // dados no mês passado (já aconteceram) e a prévia abre nesse mês
  const hoje = new Date(), ref = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1), mes = ref.getFullYear() + "-" + String(ref.getMonth() + 1).padStart(2, "0");
  if (uid) try { const k = "fam-local-" + uid, v = JSON.parse(localStorage.getItem(k) || "{}"); if (!v.mes) localStorage.setItem(k, JSON.stringify(Object.assign(v, { mes }))); } catch (e) {}
  const d = (dia, h) => new Date(mes + "-" + String(dia).padStart(2, "0") + "T" + (h || "12:00") + ":00").toISOString();
  const C = { conta: "c0000000-0000-0000-0000-000000000001", poup: "c0000000-0000-0000-0000-000000000002", sal: "ca000000-0000-0000-0000-000000000001", mer: "ca000000-0000-0000-0000-000000000002", tra: "ca000000-0000-0000-0000-000000000003", laz: "ca000000-0000-0000-0000-000000000004", sau: "ca000000-0000-0000-0000-000000000005" };
  const casal = "fa000000-0000-0000-0000-000000000001";
  const T = {
    profiles: quem === "bruno" ? [{ id: U.bruno, nome: "Bruno Teste", admin: true, aparencia: {} }] : [],
    fam_membros: [{ user_id: U.bruno, nome: "Bruno", legado_fin: true }, { user_id: U.josias, nome: "Josias", legado_fin: false }],
    fam_casal: [{ id: casal, convidou: U.bruno, convidado: U.josias, aceito_em: d(1), revogado_em: null, criado_em: d(1) }],
    fam_compartilhamentos: [{ dono: U.bruno, leitor: U.josias, autorizado_em: d(1) }, { dono: U.josias, leitor: U.bruno, autorizado_em: d(1) }],
    fam_convites: [{ email: "josias@exemplo.invalid", nome: "Josias", usado_em: d(1) }],
    pf_contas: [{ id: C.conta, titular_id: U.josias, nome: "Conta Exemplo", tipo: "corrente", banco: "Nubank", saldo_inicial: 1200, saldo_inicial_em: mes + "-01", ativo: true },
      { id: C.poup, titular_id: U.josias, nome: "Poupança", tipo: "poupanca", banco: null, saldo_inicial: 800, saldo_inicial_em: mes + "-01", ativo: true }],
    pf_categorias: [["sal", "Salário", "entrada"], ["mer", "Mercado", "saida"], ["tra", "Transporte", "saida"], ["laz", "Lazer", "saida"], ["sau", "Saúde", "saida"]].map(([k, nome, tipo], i) => ({ id: C[k], titular_id: U.josias, nome, tipo, ativo: true, ordem: i })),
    pf_movimentos: [
      [5, "08:10", "entrada", 3200, "Empresa Exemplo Ltda", "sal", "normal"], [6, "10:00", "saida", 50, "Padaria Exemplo", "mer", "normal"], [6, "10:05", "saida", 50, "Padaria Exemplo", "mer", "normal"],
      [7, "18:20", "saida", 186.4, "Supermercado Exemplo", "mer", "normal"], [8, "07:40", "saida", 32.9, "Aplicativo de transporte", "tra", "normal"], [9, "21:00", "saida", 89, "Cinema Exemplo", "laz", "normal"],
      [10, "09:00", "saida", 500, "Poupança", null, "transferencia_propria"], [4, "12:30", "saida", 100, "Bruno", null, "reembolso_casa"], [11, "15:00", "saida", 64.5, "Farmácia Exemplo", "sau", "normal"]
    ].map(([dia, h, tipo, valor, cp, cat, nat], i) => ({ id: "m" + i, titular_id: U.josias, conta_id: C.conta, quando: d(dia, h), tipo, valor, contraparte: cp, descricao: cp, categoria_id: cat ? C[cat] : null, natureza: nat, conta_destino_id: nat === "transferencia_propria" ? C.poup : null, chave_dedup: "x" + i, pendente: false, cancelado: false, explicacao: "Regra: \"" + cp.toLowerCase() + "\"" })),
    pf_evidencias: [{ id: id(), titular_id: U.josias, movimento_id: "m0", origem: "notificacao", ref: "n1", dados: {}, situacao: "vinculada" }, { id: id(), titular_id: U.josias, movimento_id: "m0", origem: "extrato", ref: "e1", dados: {}, situacao: "vinculada" },
      { id: id(), titular_id: U.josias, movimento_id: null, origem: "comprovante", ref: "c1", situacao: "revisar", dados: { contraparte: "Padaria Exemplo", valor: 50, quando: d(6, "10:03"), tipo: "saida", motivo: "mais de um lançamento parecido", opcoes: ["m1", "m2"] } }],
    pf_contas_pagar: [{ id: id(), titular_id: U.josias, descricao: "Celular", tipo: "pagar", valor: 59.9, vencimento: mes + "-15", recorrencia: "mensal" }, { id: id(), titular_id: U.josias, descricao: "Notebook", tipo: "pagar", valor: 333.34, vencimento: mes + "-20", parcela: 1, parcelas: 3 }],
    pf_metas: [{ id: id(), titular_id: U.josias, nome: "Curso de inglês", alvo: 2400, guardado: 900, prazo: (+mes.slice(0, 4) + 1) + "-06-30" }],
    pf_orcamentos: [{ titular_id: U.josias, mes, categoria_id: C.mer, limite: 300, alerta_pct: 80 }, { titular_id: U.josias, mes, categoria_id: C.laz, limite: 200, alerta_pct: 80 }],
    pf_importacoes: [{ id: id(), titular_id: U.josias, conta_id: C.conta, formato: "csv", hash_arquivo: "h", saldo_final_extrato: 3328.7, saldo_final_em: mes + "-11", criado_em: d(11) }],
    pf_regras: [], pf_dispositivos: [],
    casa_despesas: [
      { id: id(), casa_id: casal, criado_por: U.bruno, pagador_id: U.bruno, quando: mes + "-03", valor: 200, descricao: "Supermercado", categoria: "alimentacao", divisao: "meio", partes: { [U.bruno]: 100, [U.josias]: 100 }, recorrente: false, cancelado: false },
      { id: id(), casa_id: casal, criado_por: U.josias, pagador_id: U.josias, quando: mes + "-05", valor: 129.9, descricao: "Internet", categoria: "internet", divisao: "meio", partes: { [U.bruno]: 64.95, [U.josias]: 64.95 }, recorrente: true, vencimento: mes + "-05", cancelado: false },
      { id: id(), casa_id: casal, criado_por: U.bruno, pagador_id: U.bruno, quando: mes + "-10", valor: 1500, descricao: "Aluguel", categoria: "moradia", divisao: "proporcional_renda", partes: { [U.bruno]: 900, [U.josias]: 600 }, recorrente: true, vencimento: mes + "-10", cancelado: false },
      { id: id(), casa_id: casal, criado_por: U.josias, pagador_id: U.josias, quando: mes + "-12", valor: 210.35, descricao: "Conta de luz", categoria: "luz", divisao: "meio", partes: { [U.bruno]: 105.17, [U.josias]: 105.18 }, recorrente: true, vencimento: mes + "-12", cancelado: false }],
    casa_acertos: [{ id: id(), casa_id: casal, criado_por: U.josias, de_id: U.josias, para_id: U.bruno, valor: 100, quando: mes + "-04", descricao: "Metade do mercado", cancelado: false }],
    casa_objetivos: [{ id: "o1", casa_id: casal, criado_por: U.bruno, nome: "Reserva de emergência", tipo: "reserva", alvo: 10000, cancelado: false }, { id: "o2", casa_id: casal, criado_por: U.josias, nome: "Viagem de férias", tipo: "viagem", alvo: 6000, prazo: (+mes.slice(0, 4) + 1) + "-07-01", cancelado: false }],
    casa_contribuicoes: [{ id: id(), casa_id: casal, objetivo_id: "o1", membro_id: U.bruno, valor: 2500, quando: mes + "-02" }, { id: id(), casa_id: casal, objetivo_id: "o1", membro_id: U.josias, valor: 1500, quando: mes + "-02" }, { id: id(), casa_id: casal, objetivo_id: "o2", membro_id: U.josias, valor: 800, quando: mes + "-08" }],
    hist_alteracoes: [{ id: 1, tabela: "casa_despesas", acao: "INSERT", autor: U.bruno, em: d(3) }, { id: 2, tabela: "pf_movimentos", acao: "UPDATE", autor: U.josias, em: d(6) }]
  };
  // pessoal do Bruno visto pelo Josias: só linhas pessoais (como a função segura do servidor devolve)
  const legado = [[2, "entrada", 2000, "Salário (pró-labore)", "Entradas pessoais"], [3, "saida", 200, "Supermercado", "Mercado"], [7, "entrada", 250, "Comissão da semana", "Entradas pessoais"], [8, "saida", 120, "Barbearia", "Cuidados pessoais"], [9, "saida", 300, "Combustível carro pessoal", "Transporte"], [10, "saida", 1500, "Aluguel", "Moradia"]]
    .map(([dia, tipo, valor, cp, cat], i) => ({ id: "l" + i, quando: d(dia), tipo, valor, contraparte: cp, categoria: cat, banco: "Nubank" }));

  class Q {
    constructor(t) { this.t = t; this.f = []; this.op = "select"; this.um = false; this.talvez = false; }
    select() { if (this.op === "select") this.op = "select"; this.ret = true; return this; }
    insert(r) { this.op = "insert"; this.rows = [].concat(r); return this; }
    upsert(r, o) { this.op = "upsert"; this.rows = [].concat(r); this.o = o || {}; return this; }
    update(v) { this.op = "update"; this.v = v; return this; }
    delete() { this.op = "delete"; return this; }
    eq(k, v) { this.f.push(x => String(x[k]) === String(v)); return this; }
    in(k, l) { this.f.push(x => l.includes(x[k])); return this; }
    is(k, v) { this.f.push(x => (x[k] ?? null) === v); return this; }
    gte(k, v) { this.f.push(x => x[k] >= v); return this; }
    order() { return this; } limit() { return this; }
    single() { this.um = true; return this; } maybeSingle() { this.um = true; this.talvez = true; return this; }
    then(ok, ko) { return Promise.resolve(this.run()).then(ok, ko); }
    run() {
      const tb = T[this.t] = T[this.t] || [];
      const mine = x => Object.assign({ id: id(), criado_em: new Date().toISOString(), titular_id: x.casa_id || x.dono || x.email ? undefined : uid, criado_por: x.casa_id ? uid : undefined }, x);
      let out;
      if (this.op === "insert" || this.op === "upsert") {
        out = [];
        for (const r of this.rows) {
          const n = mine(r); Object.keys(n).forEach(k => n[k] === undefined && delete n[k]);
          if (this.t === "pf_importacoes" && tb.some(x => x.hash_arquivo === n.hash_arquivo)) return { data: null, error: { code: "23505", message: "duplicate key" } };
          const dup = n.chave_dedup && tb.find(x => x.titular_id === n.titular_id && x.chave_dedup === n.chave_dedup);
          if (dup) { if (this.op === "upsert" && this.o.ignoreDuplicates) continue; return { data: null, error: { code: "23505", message: "duplicate key" } }; }
          tb.push(n); out.push(n);
        }
      } else if (this.op === "update") { out = tb.filter(x => this.f.every(f => f(x))); out.forEach(x => Object.assign(x, this.v)); }
      else if (this.op === "delete") { out = tb.filter(x => this.f.every(f => f(x))); T[this.t] = tb.filter(x => !out.includes(x)); }
      else out = tb.filter(x => this.f.every(f => f(x)));
      out = JSON.parse(JSON.stringify(out));
      if (this.um) return out.length ? { data: out[0], error: null } : (this.talvez ? { data: null, error: null } : { data: null, error: { code: "PGRST116", message: "no rows" } });
      return { data: out, error: null };
    }
  }
  const user = uid ? { id: uid, email: quem + "@exemplo.invalid" } : null;
  window.supabase = { createClient: () => ({
    from: t => new Q(t),
    rpc: async (f, a) => {
      if (f === "fam_pessoal_legado") return { data: legado.filter(x => x.quando.slice(0, 10) >= a.de && x.quando.slice(0, 10) <= a.ate), error: null };
      if (f === "fam_aceitar_casal") { T.fam_casal.forEach(c => { if (c.id === a.p_id) c.aceito_em = new Date().toISOString(); }); return { error: null }; }
      return { data: null, error: null };
    },
    channel: () => ({ on() { return this; }, subscribe() {} }), removeChannel() {},
    storage: { from: () => ({ upload: async () => ({ error: null }) }) },
    auth: {
      getSession: async () => ({ data: { session: user ? { user } : null } }), getUser: async () => ({ data: { user } }),
      signInWithPassword: async () => ({ data: { user }, error: null }), signOut: async () => ({}), onAuthStateChange() {},
      signUp: async () => ({ data: { user, session: { user } }, error: null }), resetPasswordForEmail: async () => ({ error: null }), updateUser: async () => ({ error: null })
    }
  }) };
})();
