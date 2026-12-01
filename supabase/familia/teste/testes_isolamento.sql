-- Testes de isolamento e regras do módulo Família (só dados fictícios, ambiente isolado).
-- Rodar com: scripts/testar-familia.sh
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = notice;

create or replace function public.tst(rotulo text, cond boolean) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'FALHOU: %', rotulo; end if;
  raise notice 'ok  %', rotulo;
end $$;
grant execute on function public.tst(text, boolean) to authenticated, anon;

-- ids fictícios
\set bruno   '''00000000-0000-0000-0000-00000000b001'''
\set josias  '''00000000-0000-0000-0000-00000000a002'''
\set ajud    '''00000000-0000-0000-0000-00000000c003'''
\set estr    '''00000000-0000-0000-0000-00000000d004'''

-- ---------- cadastro ----------
set role authenticated; set teste.uid = :bruno;
select fam_entrar();
insert into fam_convites (email, nome) values ('josias.teste@exemplo.invalid', 'Josias Teste');

set teste.uid = :ajud;
do $$ begin perform fam_entrar(); raise exception 'deveria recusar'; exception when others then
  perform tst('login da equipe da Tijolos não entra na família', sqlerrm = 'Login da equipe não entra na família'); end $$;
set teste.uid = :estr;
do $$ begin perform fam_entrar(); raise exception 'deveria recusar'; exception when others then
  perform tst('login sem convite não entra na família', sqlerrm = 'Sem convite para este login'); end $$;
set teste.uid = :josias;
select fam_entrar();
select tst('Josias vira membro pelo convite', (select count(*) = 1 from fam_membros where user_id = auth.uid()));
select tst('convite não pode ser lido pelo Josias', (select count(*) = 0 from fam_convites));

-- ---------- 2. Josias não recebe nada da empresa ----------
select tst('Josias não é admin nem equipe', not is_admin() and not e_equipe());
select tst('Josias não lê config (cadastro, saldos, custos)', (select count(*) = 0 from config));
select tst('Josias não lê cargas', (select count(*) = 0 from cargas));
select tst('Josias não lê fin_movimentos', (select count(*) = 0 from fin_movimentos));
select tst('Josias não lê fin_contas', (select count(*) = 0 from fin_contas));
select tst('Josias não lê perfis da equipe', (select count(*) = 0 from profiles));
do $$ begin
  insert into fin_movimentos (chave, tipo, valor, escopo) values ('x', 'saida', 1, 'empresa');
  raise exception 'deveria recusar';
exception when others then perform tst('Josias não grava em fin_movimentos', sqlerrm like '%row-level security%'); end $$;
select tst('antes da autorização, pessoal do Bruno vem vazio', (select count(*) = 0 from fam_pessoal_legado('2026-12-01', '2026-12-31')));

-- ---------- casal: precisa do aceite dos dois ----------
set teste.uid = :josias;
insert into fam_casal (convidou, convidado) values (auth.uid(), :bruno);
select tst('casal só com convite não vale', fam_casa_id() is null);
set teste.uid = :bruno;
select fam_aceitar_casal((select id from fam_casal where convidado = auth.uid()));
select tst('casal aceito pelos dois vale', fam_casa_id() is not null);
select tst('Bruno continua admin', is_admin());
select tst('Bruno ainda não vê nada pessoal do Josias (sem autorização)', (select count(*) = 0 from pf_movimentos where titular_id = :josias));

-- ---------- dados pessoais do Josias ----------
set teste.uid = :josias;
insert into pf_contas (id, nome, tipo, banco, saldo_inicial, saldo_inicial_em)
  values ('00000000-0000-0000-0000-0000000c0a01', 'Conta Josias', 'corrente', 'Banco Teste', 1000, '2026-11-30');
insert into pf_contas (id, nome, tipo, saldo_inicial, saldo_inicial_em)
  values ('00000000-0000-0000-0000-0000000c0a02', 'Poupança Josias', 'poupanca', 0, '2026-11-30');
insert into pf_categorias (id, nome, tipo) values ('00000000-0000-0000-0000-0000000ca801', 'Salário', 'entrada'),
  ('00000000-0000-0000-0000-0000000ca802', 'Mercado', 'saida');
insert into pf_importacoes (id, conta_id, formato, hash_arquivo, saldo_final_extrato, saldo_final_em)
  values ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-0000000c0a01', 'csv', 'sha256:extrato-dez', 3400, '2026-12-10');
insert into pf_movimentos (conta_id, quando, tipo, valor, contraparte, categoria_id, chave_dedup, id_banco) values
  ('00000000-0000-0000-0000-0000000c0a01', '2026-12-05 08:00-03', 'entrada', 3000, 'Empregador Teste', '00000000-0000-0000-0000-0000000ca801', 'csv|E2E001', 'E2E001'),
  -- 7. duas compras legítimas iguais (mesmo valor, mesmo dia, mesmo lugar) com ids diferentes
  ('00000000-0000-0000-0000-0000000c0a01', '2026-12-06 10:00-03', 'saida', 50, 'Padaria Teste', '00000000-0000-0000-0000-0000000ca802', 'csv|E2E002', 'E2E002'),
  ('00000000-0000-0000-0000-0000000c0a01', '2026-12-06 10:05-03', 'saida', 50, 'Padaria Teste', '00000000-0000-0000-0000-0000000ca802', 'csv|E2E003', 'E2E003');
-- transferência para a própria poupança: mexe no saldo da conta, não é gasto
insert into pf_movimentos (conta_id, quando, tipo, valor, natureza, conta_destino_id, chave_dedup)
  values ('00000000-0000-0000-0000-0000000c0a01', '2026-12-07 09:00-03', 'saida', 500, 'transferencia_propria', '00000000-0000-0000-0000-0000000c0a02', 'manual|tr1');
select tst('7. duas despesas iguais e legítimas ficam separadas',
  (select count(*) = 2 from pf_movimentos where contraparte = 'Padaria Teste'));

-- 6. importar o mesmo extrato de novo não muda nada
insert into pf_importacoes (conta_id, formato, hash_arquivo) values ('00000000-0000-0000-0000-0000000c0a01', 'csv', 'sha256:extrato-dez')
  on conflict (titular_id, hash_arquivo) do nothing;
insert into pf_movimentos (conta_id, quando, tipo, valor, contraparte, chave_dedup, id_banco) values
  ('00000000-0000-0000-0000-0000000c0a01', '2026-12-06 10:00-03', 'saida', 50, 'Padaria Teste', 'csv|E2E002', 'E2E002')
  on conflict do nothing;
select tst('6. reimportar o mesmo extrato não altera os totais',
  (select count(*) = 1 from pf_importacoes) and (select sum(valor) = 100 from pf_movimentos where contraparte = 'Padaria Teste'));

-- 5. notificação + comprovante + extrato = uma transação só
insert into pf_evidencias (movimento_id, origem, ref) select id, 'extrato', 'csv|E2E001' from pf_movimentos where id_banco = 'E2E001';
insert into pf_evidencias (movimento_id, origem, ref) select id, 'notificacao', 'notif|banco|1733389200000' from pf_movimentos where id_banco = 'E2E001';
insert into pf_evidencias (movimento_id, origem, ref) select id, 'comprovante', 'sha256:comprovante1' from pf_movimentos where id_banco = 'E2E001';
insert into pf_evidencias (movimento_id, origem, ref) select id, 'notificacao', 'notif|banco|1733389200000' from pf_movimentos where id_banco = 'E2E001'
  on conflict do nothing;
select tst('5. três evidências, uma movimentação de R$ 3.000',
  (select count(*) = 3 from pf_evidencias) and (select count(*) = 1 from pf_movimentos where valor = 3000));

-- 11. auditoria mostra a diferença real (não ajusta sozinha)
-- 1000 + 3000 − 50 − 50 − 500 = 3400 calculado; extrato diz 3400 → diferença 0
select tst('11. auditoria bate quando está certo',
  (select (pf_auditoria_conta('00000000-0000-0000-0000-0000000c0a01', '2026-12-10')->>'diferenca')::numeric = 0));
insert into pf_movimentos (conta_id, quando, tipo, valor, contraparte, chave_dedup)
  values ('00000000-0000-0000-0000-0000000c0a01', '2026-12-08 09:00-03', 'saida', 30, 'Lançado a mais', 'manual|erro');
select tst('11. auditoria acusa diferença de R$ 30 sem mascarar',
  (select (pf_auditoria_conta('00000000-0000-0000-0000-0000000c0a01', '2026-12-10')->>'diferenca')::numeric = 30));
select tst('saldo original do lançamento continua intacto (nada foi ajustado)',
  (select count(*) = 0 from pf_movimentos where natureza = 'ajuste_conciliado'));

-- ---------- autorização mútua de consulta ----------
set teste.uid = :bruno;
select tst('Bruno sem autorização do Josias não vê os lançamentos dele', (select count(*) = 0 from pf_movimentos));
set teste.uid = :josias;
insert into fam_compartilhamentos (dono, leitor) values (auth.uid(), :bruno);
set teste.uid = :bruno;
select tst('1. com autorização, Bruno vê os lançamentos do Josias', (select count(*) = 5 from pf_movimentos where titular_id = :josias));
do $$ begin
  update pf_movimentos set valor = 1 where titular_id = '00000000-0000-0000-0000-00000000a002';
  perform tst('Bruno não consegue alterar lançamentos do Josias', not found);
end $$;
select tst('Bruno não vê as regras de categoria do Josias', (select count(*) = 0 from pf_regras));
insert into fam_compartilhamentos (dono, leitor) values (auth.uid(), :josias);

set teste.uid = :josias;
select tst('1. Josias vê só o pessoal do Bruno (2 linhas válidas)',
  (select count(*) = 1 from fam_pessoal_legado('2026-12-01', '2026-12-31')));
select tst('2. linha com carga, fornecedor ou ignorada não chega ao Josias',
  (select count(*) = 0 from fam_pessoal_legado('2026-12-01', '2026-12-31') where contraparte in ('Cerâmica Teste', 'Cliente Pessoal', 'Ignorado')));
select tst('2. a função não devolve observação nem carga',
  (select count(*) = 0 from information_schema.routines r join information_schema.parameters p using (specific_name)
    where r.routine_name = 'fam_pessoal_legado' and p.parameter_name in ('obs','carga_id','fornecedor','pessoa_id')));

-- ---------- 9. Nossa Casa: mercado de R$ 200 e reembolso de R$ 100 ----------
set teste.uid = :bruno;
insert into casa_despesas (casa_id, pagador_id, quando, valor, descricao, categoria, divisao, partes)
  values (fam_casa_id(), auth.uid(), '2026-12-03', 200, 'Supermercado', 'alimentacao', 'meio',
          jsonb_build_object(:bruno, 100, :josias, 100));
set teste.uid = :josias;
insert into pf_movimentos (conta_id, quando, tipo, valor, contraparte, natureza, chave_dedup)
  values ('00000000-0000-0000-0000-0000000c0a01', '2026-12-04 09:00-03', 'saida', 100, 'Bruno Teste', 'reembolso_casa', 'manual|reemb1');
insert into casa_acertos (casa_id, de_id, para_id, valor, quando, descricao, movimento_id)
  select fam_casa_id(), auth.uid(), :bruno, 100, '2026-12-04', 'Metade do mercado', id from pf_movimentos where chave_dedup = 'manual|reemb1';
select tst('9. gasto da casa continua R$ 200 depois do reembolso',
  (select (casa_resumo('2026-12-01', '2026-12-31')->>'gasto_casa')::numeric = 200));
select tst('9. depois do reembolso ninguém deve nada',
  (select bool_and((v->>'saldo_a_acertar')::numeric = 0) from jsonb_each(casa_resumo('2026-12-01', '2026-12-31')->'membros') x(k, v)));
select tst('9. reembolso não entra como despesa pessoal normal do Josias',
  (select coalesce(sum(valor), 0) = 130 from pf_movimentos where tipo = 'saida' and natureza = 'normal' and not cancelado));
do $$ begin
  insert into casa_despesas (casa_id, pagador_id, quando, valor, categoria, partes)
  values (fam_casa_id(), auth.uid(), '2026-12-05', 90, 'luz', jsonb_build_object(auth.uid(), 50));
  raise exception 'deveria recusar';
exception when others then perform tst('partes que não somam o valor são recusadas', sqlerrm like 'As partes%'); end $$;
do $$ begin
  update casa_despesas set valor = 1 where descricao = 'Supermercado';
  perform tst('Josias não altera despesa da casa criada pelo Bruno', not found);
end $$;
select tst('histórico registra quem criou a despesa da casa',
  (select count(*) >= 1 from hist_alteracoes where tabela = 'casa_despesas' and autor = :bruno));

-- ---------- 3. revogar corta o acesso ----------
set teste.uid = :bruno;
update fam_compartilhamentos set revogado_em = now() where dono = auth.uid();
set teste.uid = :josias;
select tst('3. depois da revogação, pessoal do Bruno some para o Josias',
  (select count(*) = 0 from fam_pessoal_legado('2026-12-01', '2026-12-31')));
select tst('3. Josias continua vendo os próprios dados', (select count(*) = 6 from pf_movimentos));
select fam_revogar_casal();
set teste.uid = :bruno;
select tst('3. desfazer o casal corta a consulta do Bruno aos dados do Josias', (select count(*) = 0 from pf_movimentos));
select tst('3. desfazer o casal fecha a Nossa Casa', fam_casa_id() is null and (select count(*) = 0 from casa_despesas));

-- ---------- visitante sem login ----------
reset role; set role anon; set teste.uid = '';
do $$ begin perform count(*) from pf_movimentos; raise exception 'deveria recusar';
exception when others then perform tst('visitante sem login não lê tabelas novas', sqlerrm like 'permission denied%'); end $$;
do $$ begin perform fam_pessoal_legado('2026-12-01', '2026-12-31'); raise exception 'deveria recusar';
exception when others then perform tst('visitante sem login não chama as funções novas', sqlerrm like 'permission denied%'); end $$;
reset role;

-- ---------- 13. nada do que já existia mudou ----------
select tst('13. fin_movimentos com as mesmas 4 linhas', (select count(*) = 4 from fin_movimentos));
select tst('13. políticas das tabelas antigas iguais', (select count(*) = 1 from pg_policies where tablename = 'fin_movimentos'));
\echo 'TODOS OS TESTES PASSARAM'
