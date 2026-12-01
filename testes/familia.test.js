/* Módulo Família: divisão da casa, reembolso, duplicidade, parcelas, auditoria e fila por titular (dados fictícios) */
const assert = require("assert");
const F = require("../www/familia.js");
const B = "bruno", J = "josias";

// divisão: soma sempre o total, centavo ímpar fica com quem pagou
assert.deepStrictEqual(F.dividir(200, "meio", B, J, { pagador: B }), { bruno: 100, josias: 100 });
assert.deepStrictEqual(F.dividir(100.01, "meio", B, J, { pagador: B }), { bruno: 50.01, josias: 50 });
assert.deepStrictEqual(F.dividir(100.01, "meio", B, J, { pagador: J }), { bruno: 50, josias: 50.01 });
assert.deepStrictEqual(F.dividir(300, "percentual", B, J, { pctA: 70 }), { bruno: 210, josias: 90 });
assert.deepStrictEqual(F.dividir(300, "fixo", B, J, { fixoA: 120 }), { bruno: 120, josias: 180 });
assert.deepStrictEqual(F.dividir(1000, "proporcional_renda", B, J, { rendaA: 6000, rendaB: 4000 }), { bruno: 600, josias: 400 });
assert.throws(() => F.dividir(100, "fixo", B, J, { fixoA: 150 }));
assert.throws(() => F.dividir(100, "proporcional_renda", B, J, { rendaA: 0, rendaB: 0 }));
for (const v of [0.03, 99.99, 1234.57]) for (const p of [33, 50, 66.6]) {
  const x = F.dividir(v, "percentual", B, J, { pctA: p });
  assert.strictEqual(Math.round((x.bruno + x.josias) * 100), Math.round(v * 100));
}

// 9. Bruno paga R$ 200 de mercado; Josias manda R$ 100: gasto da casa continua R$ 200
const desp = [{ id: "d1", quando: "2026-12-03", valor: 200, categoria: "alimentacao", pagador_id: B, partes: { bruno: 100, josias: 100 } }];
let res = F.resumoCasa(desp, [], [B, J], "2026-12-01", "2026-12-31");
assert.strictEqual(res.gasto, 200);
assert.deepStrictEqual(F.acertoPendente(res, B, J), { de: J, para: B, valor: 100 });
const acertos = [{ quando: "2026-12-04", valor: 100, de_id: J, para_id: B }];
res = F.resumoCasa(desp, acertos, [B, J], "2026-12-01", "2026-12-31");
assert.strictEqual(res.gasto, 200, "reembolso não vira gasto");
assert.strictEqual(F.acertoPendente(res, B, J), null, "depois do reembolso ninguém deve nada");
assert.deepStrictEqual(res.porCategoria, { alimentacao: 200 });
// e no pessoal do Josias o Pix de reembolso não entra como despesa
const pessoalJ = [{ quando: "2026-12-04T12:00:00", tipo: "saida", valor: 100, natureza: "reembolso_casa" },
  { quando: "2026-12-05T12:00:00", tipo: "entrada", valor: 3000, natureza: "normal" }];
assert.deepStrictEqual(F.totais(pessoalJ, "2026-12-01", "2026-12-31"), { entradas: 3000, saidas: 0, resultado: 3000, economia: 100, n: 1 });
// despesa cancelada sai do painel, mas continua no histórico
res = F.resumoCasa(desp.concat([{ quando: "2026-12-05", valor: 80, categoria: "luz", pagador_id: J, partes: { bruno: 40, josias: 40 }, cancelado: true }]), acertos, [B, J], "2026-12-01", "2026-12-31");
assert.strictEqual(res.gasto, 200);

// 7. duas compras iguais (mesmo valor e dia) com ids diferentes são duas
const ex = [{ id: "m1", titular_id: J, conta_id: "c", tipo: "saida", valor: 50, contraparte: "Padaria", quando: "2026-12-06T10:00:00", id_banco: "E1" }];
assert.strictEqual(F.mesmaTransacao({ titular_id: J, conta_id: "c", tipo: "saida", valor: 50, contraparte: "Padaria", quando: "2026-12-06T10:05:00", id_banco: "E2", origem: "extrato" }, ex).tipo, "nova");
// duas linhas de extrato iguais sem id: a candidata já tem evidência de extrato → é outra compra
const evExtrato = () => [{ origem: "extrato" }];
const exSemId = [{ id: "m2", titular_id: J, conta_id: "c", tipo: "saida", valor: 50, contraparte: "Padaria", quando: "2026-12-06T10:00:00" }];
assert.strictEqual(F.mesmaTransacao({ titular_id: J, conta_id: "c", tipo: "saida", valor: 50, contraparte: "Padaria", quando: "2026-12-06T10:00:00", origem: "extrato" }, exSemId, evExtrato).tipo, "nova");

// 5. notificação + comprovante + extrato do mesmo Pix = uma transação
const pix = [{ id: "p1", titular_id: J, conta_id: "c", tipo: "saida", valor: 320, contraparte: "Maria Silva", quando: "2026-12-07T14:02:00", id_banco: "E2E9" }];
const evNotif = () => [{ origem: "notificacao" }];
let r = F.mesmaTransacao({ titular_id: J, conta_id: "c", tipo: "saida", valor: 320, contraparte: "MARIA SILVA", quando: "2026-12-07T14:03:00", origem: "comprovante" }, pix, evNotif);
assert.strictEqual(r.tipo, "mesma"); assert.strictEqual(r.mov.id, "p1");
r = F.mesmaTransacao({ titular_id: J, conta_id: "c", tipo: "saida", valor: 320, contraparte: "Pix Maria Silva", quando: "2026-12-07T00:00:00", temHora: false, id_banco: "E2E9", origem: "extrato" }, pix, evNotif);
assert.strictEqual(r.tipo, "mesma"); assert.strictEqual(r.motivo, "mesmo identificador do banco");
// dúvida vai para revisão, não é descartada
const dois = [{ id: "a", titular_id: J, tipo: "saida", valor: 20, contraparte: "Uber", quando: "2026-12-08T09:00:00" }, { id: "b", titular_id: J, tipo: "saida", valor: 20, contraparte: "Uber", quando: "2026-12-08T09:10:00" }];
r = F.mesmaTransacao({ titular_id: J, tipo: "saida", valor: 20, contraparte: "Uber", quando: "2026-12-08T09:05:00", origem: "comprovante" }, dois);
assert.strictEqual(r.tipo, "duvida"); assert.strictEqual(r.opcoes.length, 2);
// titular diferente nunca é a mesma transação
assert.strictEqual(F.mesmaTransacao({ titular_id: B, tipo: "saida", valor: 320, contraparte: "Maria Silva", quando: "2026-12-07T14:02:00", id_banco: "E2E9", origem: "notificacao" }, pix).tipo, "nova");

// 8. parcelamento e pagamento parcial conservam o total
const ps = F.parcelas(1000, 3, "2026-12-28");
assert.deepStrictEqual(ps.map(p => p.valor), [333.34, 333.33, 333.33]);
assert.deepStrictEqual(ps.map(p => p.vencimento), ["2026-12-28", "2027-01-28", "2027-02-28"]);
assert.deepStrictEqual(F.situacaoConta({ valor: 500 }, [{ valor: 200 }, { valor: 100 }]), { valor: 500, pago: 300, falta: 200, excedente: 0, quitada: false });
assert.strictEqual(F.situacaoConta({ valor: 500 }, [{ valor: 200 }, { valor: 300 }]).quitada, true);

// 11. auditoria acusa a diferença e não ajusta
const conta = { id: "c", saldo_inicial: 1000, saldo_inicial_em: "2026-11-30" };
const movs = [{ conta_id: "c", tipo: "entrada", valor: 3000, quando: "2026-12-05T08:00:00" }, { conta_id: "c", tipo: "saida", valor: 100, quando: "2026-12-06T08:00:00" },
  { conta_id: "c", tipo: "saida", valor: 500, natureza: "transferencia_propria", conta_destino_id: "poup", quando: "2026-12-07T08:00:00" }];
let a = F.auditoria(conta, movs, { saldo: 3400, em: "2026-12-10" });
assert.strictEqual(a.saldo, 3400); assert.strictEqual(a.ok, true);
a = F.auditoria(conta, movs.concat([{ conta_id: "c", tipo: "saida", valor: 30, quando: "2026-12-08T08:00:00" }]), { saldo: 3400, em: "2026-12-10" });
assert.strictEqual(a.diferenca, 30); assert.strictEqual(a.ok, false);
// transferência entre contas próprias: entra na poupança, não infla renda nem gasto
assert.strictEqual(F.saldoConta({ id: "poup", saldo_inicial: 0, saldo_inicial_em: "2026-11-30" }, movs, "2026-12-31").saldo, 500);
assert.deepStrictEqual(F.totais(movs, "2026-12-01", "2026-12-31"), { entradas: 3000, saidas: 100, resultado: 2900, economia: 96.67, n: 2 });

// orçamento e vencimentos
const cats = [{ id: "mer", nome: "Mercado" }];
const orc = F.orcamento([{ categoria_id: "mer", limite: 500, alerta_pct: 80 }], [{ tipo: "saida", valor: 450, categoria_id: "mer", quando: "2026-12-10T10:00:00" }], cats, "2026-12");
assert.deepStrictEqual([orc[0].pct, orc[0].alerta, orc[0].estourou], [90, true, false]);
const venc = F.vencimentos([{ vencimento: "2026-12-01", valor: 1 }, { vencimento: "2026-12-05", valor: 2 }, { vencimento: "2026-12-30", valor: 3 }, { vencimento: "2026-12-02", valor: 4, pago_em: "2026-12-02" }], "2026-12-03", 7);
assert.deepStrictEqual(venc.map(v => [v.valor, v.atrasada]), [[1, true], [2, false]]);

// objetivo da casa com contribuições identificadas
const prog = F.progressoObjetivo({ id: "o", alvo: 1000 }, [{ objetivo_id: "o", membro_id: B, valor: 300 }, { objetivo_id: "o", membro_id: J, valor: 200 }, { objetivo_id: "o", membro_id: J, valor: 999, cancelado: true }], [B, J]);
assert.deepStrictEqual(prog, { total: 500, falta: 500, pct: 50, por: { bruno: 300, josias: 200 } });

// 4/14. fila do celular: aviso de um titular nunca sai para o outro; sem dono não sai
const fila = [{ chave: "1", titular: B }, { chave: "2", titular: J }, { chave: "3" }];
assert.deepStrictEqual(F.filaDoTitular(fila, J).map(x => x.chave), ["2"]);
assert.deepStrictEqual(F.filaDoTitular(fila, B).map(x => x.chave), ["1"]);

// evolução semanal: segunda a domingo
const ev = F.evolucao(pessoalJ, "2026-12-01", "2026-12-13", "semana");
assert.deepStrictEqual(ev.map(e => [e.de, e.ate, e.entradas]), [["2026-11-30", "2026-12-06", 3000], ["2026-12-07", "2026-12-13", 0]]);

console.log("família (divisão, reembolso, duplicidade, parcelas, auditoria, fila por titular): tudo certo");
