-- Financeiro Tavares · Módulo Família (Nossa Casa) e finanças pessoais por titular
-- RASCUNHO para o ambiente isolado. NÃO aplicar em produção sem aprovação do Bruno.
--
-- Migração só aditiva: cria objetos novos (prefixos fam_, pf_, casa_, hist_) e não altera,
-- renomeia nem apaga nenhuma tabela, linha ou função existente (Tijolos e fin_* ficam iguais).
-- Desfazer: 001_familia_desfazer.sql.
--
-- Princípios:
--  * Membro da família NÃO tem linha em public.profiles: e_equipe() e is_admin() continuam falsos
--    para ele, então nada da empresa abre por política existente.
--  * Tudo negado por padrão (RLS ligado, sem política = sem acesso).
--  * Só o titular grava os próprios registros; o outro só lê, e só com autorização ativa.
--  * Reembolso/transferência entre o casal nunca entra como receita ou despesa.

begin;

-- ======================= Membros, casal e autorização =======================

create table public.fam_membros (
  user_id   uuid primary key references auth.users on delete cascade,
  nome      text not null check (length(trim(nome)) between 1 and 60),
  -- true só para o dono dos dados antigos (fin_movimentos escopo 'pessoal'); hoje o Bruno
  legado_fin boolean not null default false,
  criado_em timestamptz not null default now()
);
create unique index fam_membros_um_legado on public.fam_membros (legado_fin) where legado_fin;

-- Casal: precisa do aceite dos dois; revogável por qualquer um.
create table public.fam_casal (
  id           uuid primary key default gen_random_uuid(),
  convidou     uuid not null references public.fam_membros(user_id),
  convidado    uuid not null references public.fam_membros(user_id),
  aceito_em    timestamptz,
  revogado_em  timestamptz,
  revogado_por uuid references public.fam_membros(user_id),
  criado_em    timestamptz not null default now(),
  check (convidou <> convidado)
);
create unique index fam_casal_um_ativo_por_membro_a on public.fam_casal (convidou)  where revogado_em is null;
create unique index fam_casal_um_ativo_por_membro_b on public.fam_casal (convidado) where revogado_em is null;

-- Cada titular autoriza (ou revoga) quem pode CONSULTAR as finanças pessoais dele.
create table public.fam_compartilhamentos (
  dono          uuid not null references public.fam_membros(user_id),
  leitor        uuid not null references public.fam_membros(user_id),
  autorizado_em timestamptz not null default now(),
  revogado_em   timestamptz,
  primary key (dono, leitor),
  check (dono <> leitor)
);

create or replace function public.fam_eu_membro() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.fam_membros where user_id = (select auth.uid())) $$;

-- Casal ativo (aceito pelos dois e não revogado) do usuário logado
create or replace function public.fam_casa_id() returns uuid
language sql stable security definer set search_path = '' as
$$ select id from public.fam_casal
   where revogado_em is null and aceito_em is not null
     and (select auth.uid()) in (convidou, convidado) limit 1 $$;

create or replace function public.fam_parceiro() returns uuid
language sql stable security definer set search_path = '' as
$$ select case when convidou = (select auth.uid()) then convidado else convidou end
   from public.fam_casal where id = public.fam_casa_id() $$;

-- Pode ler as finanças pessoais de "dono"? (ele mesmo, ou parceiro do casal ativo que autorizou)
create or replace function public.fam_pode_ler(dono uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select dono = (select auth.uid())
       or (dono = public.fam_parceiro() and exists (
             select 1 from public.fam_compartilhamentos c
             where c.dono = fam_pode_ler.dono and c.leitor = (select auth.uid()) and c.revogado_em is null)) $$;

alter table public.fam_membros enable row level security;
alter table public.fam_casal enable row level security;
alter table public.fam_compartilhamentos enable row level security;

create policy fam_membros_ver on public.fam_membros for select to authenticated
  using (user_id = (select auth.uid()) or user_id = public.fam_parceiro()
         or exists (select 1 from public.fam_casal c where c.revogado_em is null
                    and (select auth.uid()) in (c.convidou, c.convidado) and user_id in (c.convidou, c.convidado)));
create policy fam_membros_nome on public.fam_membros for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- membros são criados só pelo fluxo de cadastro (função abaixo), nunca direto

create policy fam_casal_ver on public.fam_casal for select to authenticated
  using ((select auth.uid()) in (convidou, convidado));
create policy fam_casal_convidar on public.fam_casal for insert to authenticated
  with check (convidou = (select auth.uid()) and aceito_em is null and revogado_em is null and public.fam_eu_membro());
-- aceitar e revogar passam pelas funções fam_aceitar_casal / fam_revogar_casal

create policy fam_comp_ver on public.fam_compartilhamentos for select to authenticated
  using ((select auth.uid()) in (dono, leitor));
create policy fam_comp_autorizar on public.fam_compartilhamentos for insert to authenticated
  with check (dono = (select auth.uid()) and revogado_em is null and leitor = public.fam_parceiro());
create policy fam_comp_mudar on public.fam_compartilhamentos for update to authenticated
  using (dono = (select auth.uid())) with check (dono = (select auth.uid()));

create or replace function public.fam_aceitar_casal(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.fam_casal set aceito_em = now()
   where id = p_id and convidado = (select auth.uid()) and aceito_em is null and revogado_em is null;
  if not found then raise exception 'Convite não encontrado'; end if;
end $$;

create or replace function public.fam_revogar_casal() returns void
language plpgsql security definer set search_path = '' as $$
declare c public.fam_casal;
begin
  select * into c from public.fam_casal where revogado_em is null and (select auth.uid()) in (convidou, convidado);
  if c.id is null then return; end if;
  update public.fam_casal set revogado_em = now(), revogado_por = (select auth.uid()) where id = c.id;
  -- desfazer o casal corta também as autorizações de consulta dos dois lados
  update public.fam_compartilhamentos set revogado_em = now()
   where revogado_em is null and dono in (c.convidou, c.convidado) and leitor in (c.convidou, c.convidado);
end $$;

-- ======================= Finanças pessoais por titular (pf_) =======================

create table public.pf_contas (
  id uuid primary key default gen_random_uuid(),
  titular_id uuid not null default auth.uid() references public.fam_membros(user_id),
  nome text not null, banco text,
  tipo text not null check (tipo in ('corrente','poupanca','carteira','cartao','investimento')),
  saldo_inicial numeric(14,2) not null default 0, saldo_inicial_em date not null default current_date,
  limite numeric(14,2), fecha_dia int check (fecha_dia between 1 and 31), vence_dia int check (vence_dia between 1 and 31),
  ativo boolean not null default true, criado_em timestamptz not null default now()
);

create table public.pf_categorias (
  id uuid primary key default gen_random_uuid(),
  titular_id uuid not null default auth.uid() references public.fam_membros(user_id),
  nome text not null, tipo text not null check (tipo in ('entrada','saida')),
  pai_id uuid references public.pf_categorias(id), ativo boolean not null default true, ordem int default 0,
  unique (titular_id, tipo, nome)
);

create table public.pf_importacoes (
  id uuid primary key default gen_random_uuid(),
  titular_id uuid not null default auth.uid() references public.fam_membros(user_id),
  conta_id uuid references public.pf_contas(id),
  formato text not null check (formato in ('csv','ofx','pdf','imagem','notificacao')),
  hash_arquivo text not null, nome_arquivo text, linhas int, saldo_final_extrato numeric(14,2), saldo_final_em date,
  criado_em timestamptz not null default now(),
  unique (titular_id, hash_arquivo)   -- mesmo arquivo duas vezes = mesma importação
);

create table public.pf_movimentos (
  id uuid primary key default gen_random_uuid(),
  titular_id uuid not null default auth.uid() references public.fam_membros(user_id),
  conta_id uuid references public.pf_contas(id),
  quando timestamptz not null,
  tipo text not null check (tipo in ('entrada','saida')),
  valor numeric(14,2) not null check (valor > 0),
  descricao text, contraparte text, forma text, categoria_id uuid references public.pf_categorias(id),
  -- normal conta em receitas/despesas; as outras ficam fora dos totais de renda e gasto
  natureza text not null default 'normal'
    check (natureza in ('normal','transferencia_propria','transferencia_familia','reembolso_casa','ajuste_conciliado')),
  conta_destino_id uuid references public.pf_contas(id),
  id_banco text,                 -- identificador do banco (Pix E2E, NSU, FITID do OFX) quando existir
  chave_dedup text not null,     -- montada pelo app; ver regras de deduplicação
  parcela int, parcelas int, grupo_parcela uuid,
  pendente boolean not null default false, motivo_pendente text,
  cancelado boolean not null default false, cancelado_motivo text,
  explicacao text,               -- por que foi classificado assim
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(),
  unique (titular_id, chave_dedup)
);
create unique index pf_mov_id_banco on public.pf_movimentos (titular_id, conta_id, id_banco) where id_banco is not null;
create index pf_mov_quando on public.pf_movimentos (titular_id, quando);

-- Evidências (notificação, comprovante, extrato) apontando para UMA movimentação
create table public.pf_evidencias (
  id uuid primary key default gen_random_uuid(),
  titular_id uuid not null default auth.uid() references public.fam_membros(user_id),
  movimento_id uuid references public.pf_movimentos(id),
  origem text not null check (origem in ('notificacao','comprovante','extrato','manual')),
  ref text not null,             -- chave da notificação, hash do comprovante, linha do extrato
  importacao_id uuid references public.pf_importacoes(id),
  dados jsonb not null default '{}',
  situacao text not null default 'vinculada' check (situacao in ('vinculada','revisar','descartada_pelo_titular')),
  criado_em timestamptz not null default now(),
  unique (titular_id, origem, ref)
);

create table public.pf_regras (
  id uuid primary key default gen_random_uuid(),
  titular_id uuid not null default auth.uid() references public.fam_membros(user_id),
  padrao text not null, tipo text check (tipo in ('entrada','saida')),
  categoria_id uuid references public.pf_categorias(id), natureza text, valor_min numeric, valor_max numeric,
  criado_em timestamptz not null default now()
);

create table public.pf_contas_pagar (
  id uuid primary key default gen_random_uuid(),
  titular_id uuid not null default auth.uid() references public.fam_membros(user_id),
  descricao text not null, tipo text not null check (tipo in ('pagar','receber')),
  valor numeric(14,2) not null check (valor > 0), vencimento date not null,
  categoria_id uuid references public.pf_categorias(id), conta_id uuid references public.pf_contas(id),
  recorrencia text check (recorrencia in ('mensal','semanal','anual')), grupo uuid, parcela int, parcelas int,
  pago_em date, movimento_id uuid references public.pf_movimentos(id), cancelado boolean not null default false,
  criado_em timestamptz not null default now()
);

create table public.pf_metas (
  id uuid primary key default gen_random_uuid(),
  titular_id uuid not null default auth.uid() references public.fam_membros(user_id),
  nome text not null, alvo numeric(14,2) not null check (alvo > 0), prazo date, guardado numeric(14,2) not null default 0,
  criado_em timestamptz not null default now()
);

create table public.pf_orcamentos (
  titular_id uuid not null default auth.uid() references public.fam_membros(user_id),
  mes char(7) not null, categoria_id uuid not null references public.pf_categorias(id),
  limite numeric(14,2) not null check (limite >= 0), alerta_pct int not null default 80,
  primary key (titular_id, mes, categoria_id)
);

-- Dispositivo que captura notificações: ligado ao titular, com consentimento explícito
create table public.pf_dispositivos (
  id text not null, titular_id uuid not null default auth.uid() references public.fam_membros(user_id),
  consentiu_em timestamptz not null default now(), revogado_em timestamptz,
  primary key (id, titular_id)
);

do $$ declare t text; begin
  foreach t in array array['pf_contas','pf_categorias','pf_importacoes','pf_movimentos','pf_evidencias',
                           'pf_regras','pf_contas_pagar','pf_metas','pf_orcamentos','pf_dispositivos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.fam_pode_ler(titular_id))', t || '_ler', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (titular_id = (select auth.uid()) and public.fam_eu_membro())', t || '_criar', t);
    execute format('create policy %I on public.%I for update to authenticated using (titular_id = (select auth.uid())) with check (titular_id = (select auth.uid()))', t || '_mudar', t);
    execute format('create policy %I on public.%I for delete to authenticated using (titular_id = (select auth.uid()))', t || '_apagar', t);
  end loop;
end $$;
-- regras e dispositivos são privados mesmo com compartilhamento (aprendizado não vaza para o outro)
drop policy pf_regras_ler on public.pf_regras;
create policy pf_regras_ler on public.pf_regras for select to authenticated using (titular_id = (select auth.uid()));
drop policy pf_dispositivos_ler on public.pf_dispositivos;
create policy pf_dispositivos_ler on public.pf_dispositivos for select to authenticated using (titular_id = (select auth.uid()));

-- ======================= Nossa Casa =======================

create table public.casa_despesas (
  id uuid primary key default gen_random_uuid(),
  casa_id uuid not null references public.fam_casal(id),
  criado_por uuid not null default auth.uid() references public.fam_membros(user_id),
  pagador_id uuid not null references public.fam_membros(user_id),
  -- se veio de uma conta pessoal, aponta para o lançamento do pagador (não copia o gasto)
  movimento_id uuid references public.pf_movimentos(id),
  movimento_legado_id uuid,      -- lançamento pessoal do Bruno em fin_movimentos
  quando date not null, valor numeric(14,2) not null check (valor > 0), descricao text,
  categoria text not null check (categoria in ('moradia','agua','luz','internet','alimentacao','transporte','saude','lazer','outros')),
  divisao text not null default 'meio' check (divisao in ('meio','percentual','fixo','proporcional_renda')),
  -- parte de cada um: {"<user_id>": valor}. Para 'meio' e 'proporcional_renda' o app preenche ao salvar.
  partes jsonb not null,
  recorrente boolean not null default false, vencimento date, pago boolean not null default true,
  cancelado boolean not null default false,
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now()
);

-- Reembolsos e acertos entre o casal: NUNCA entram como receita ou despesa da casa
create table public.casa_acertos (
  id uuid primary key default gen_random_uuid(),
  casa_id uuid not null references public.fam_casal(id),
  criado_por uuid not null default auth.uid() references public.fam_membros(user_id),
  de_id uuid not null references public.fam_membros(user_id),
  para_id uuid not null references public.fam_membros(user_id),
  valor numeric(14,2) not null check (valor > 0), quando date not null,
  despesa_id uuid references public.casa_despesas(id), movimento_id uuid references public.pf_movimentos(id),
  descricao text, cancelado boolean not null default false,
  criado_em timestamptz not null default now(),
  check (de_id <> para_id)
);

create table public.casa_objetivos (
  id uuid primary key default gen_random_uuid(),
  casa_id uuid not null references public.fam_casal(id),
  criado_por uuid not null default auth.uid() references public.fam_membros(user_id),
  nome text not null, tipo text not null default 'outro' check (tipo in ('reserva','viagem','compra','outro')),
  alvo numeric(14,2) not null check (alvo > 0), prazo date, cancelado boolean not null default false,
  criado_em timestamptz not null default now()
);

create table public.casa_contribuicoes (
  id uuid primary key default gen_random_uuid(),
  casa_id uuid not null references public.fam_casal(id),
  objetivo_id uuid not null references public.casa_objetivos(id),
  criado_por uuid not null default auth.uid() references public.fam_membros(user_id),
  membro_id uuid not null references public.fam_membros(user_id),
  valor numeric(14,2) not null check (valor > 0), quando date not null, cancelado boolean not null default false
);

create table public.casa_orcamento (
  casa_id uuid not null references public.fam_casal(id), mes char(7) not null, categoria text not null,
  limite numeric(14,2) not null check (limite >= 0), atualizado_por uuid default auth.uid(),
  primary key (casa_id, mes, categoria)
);

do $$ declare t text; begin
  foreach t in array array['casa_despesas','casa_acertos','casa_objetivos','casa_contribuicoes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (casa_id = public.fam_casa_id())', t || '_ler', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (casa_id = public.fam_casa_id() and criado_por = (select auth.uid()))', t || '_criar', t);
    execute format('create policy %I on public.%I for update to authenticated using (casa_id = public.fam_casa_id() and criado_por = (select auth.uid())) with check (casa_id = public.fam_casa_id() and criado_por = (select auth.uid()))', t || '_mudar', t);
    -- sem DELETE: cancelar (cancelado = true) mantém o histórico
  end loop;
end $$;
alter table public.casa_orcamento enable row level security;
create policy casa_orcamento_tudo on public.casa_orcamento for all to authenticated
  using (casa_id = public.fam_casa_id()) with check (casa_id = public.fam_casa_id());

-- Pagador e partes precisam ser do casal; soma das partes = valor
create or replace function public.casa_despesa_valida() returns trigger
language plpgsql set search_path = '' as $$
declare c public.fam_casal; soma numeric;
begin
  select * into c from public.fam_casal where id = new.casa_id;
  if new.pagador_id not in (c.convidou, c.convidado) then raise exception 'Pagador fora do casal'; end if;
  if exists (select 1 from jsonb_object_keys(new.partes) k where k::uuid not in (c.convidou, c.convidado)) then
    raise exception 'Parte de alguém fora do casal'; end if;
  select coalesce(sum(v::numeric), 0) into soma from jsonb_each_text(new.partes) as x(k, v);
  if abs(soma - new.valor) > 0.01 then raise exception 'As partes (%) não somam o valor (%)', soma, new.valor; end if;
  if new.movimento_id is not null and not exists (
       select 1 from public.pf_movimentos m where m.id = new.movimento_id and m.titular_id = new.pagador_id) then
    raise exception 'O lançamento ligado não é do pagador'; end if;
  new.atualizado_em := now();
  return new;
end $$;
create trigger casa_despesas_valida before insert or update on public.casa_despesas
  for each row execute function public.casa_despesa_valida();

create or replace function public.casa_acerto_valido() returns trigger
language plpgsql set search_path = '' as $$
declare c public.fam_casal;
begin
  select * into c from public.fam_casal where id = new.casa_id;
  if new.de_id not in (c.convidou, c.convidado) or new.para_id not in (c.convidou, c.convidado) then
    raise exception 'Acerto fora do casal'; end if;
  return new;
end $$;
create trigger casa_acertos_valido before insert or update on public.casa_acertos
  for each row execute function public.casa_acerto_valido();

-- ======================= Histórico de alterações =======================

create table public.hist_alteracoes (
  id bigint generated always as identity primary key,
  tabela text not null, registro_id text not null, acao text not null,
  autor uuid default auth.uid(), em timestamptz not null default now(),
  motivo text, antes jsonb, depois jsonb,
  titular_id uuid, casa_id uuid
);
alter table public.hist_alteracoes enable row level security;
create policy hist_ver on public.hist_alteracoes for select to authenticated
  using ((titular_id is not null and public.fam_pode_ler(titular_id)) or (casa_id is not null and casa_id = public.fam_casa_id()));

create or replace function public.hist_registrar() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(coalesce(new, old));
begin
  insert into public.hist_alteracoes (tabela, registro_id, acao, motivo, antes, depois, titular_id, casa_id)
  values (tg_table_name, r->>'id', tg_op, nullif(current_setting('app.motivo', true), ''),
          case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end,
          (r->>'titular_id')::uuid, (r->>'casa_id')::uuid);
  return coalesce(new, old);
end $$;
do $$ declare t text; begin
  foreach t in array array['pf_contas','pf_movimentos','pf_contas_pagar','pf_metas','casa_despesas','casa_acertos',
                           'casa_objetivos','casa_contribuicoes'] loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.hist_registrar()', t || '_hist', t);
  end loop;
end $$;

-- ======================= Leitura segura do pessoal do Bruno (dados antigos) =======================
-- O parceiro NÃO ganha acesso a fin_movimentos. Esta função devolve só linhas pessoais,
-- sem carga, entrega, fornecedor, ajudante, observação nem categoria da empresa.

create or replace function public.fam_pessoal_legado(de date, ate date)
returns table (id uuid, quando timestamptz, tipo text, valor numeric, contraparte text, categoria text, banco text)
language plpgsql stable security definer set search_path = '' as $$
declare dono uuid;
begin
  select user_id into dono from public.fam_membros where legado_fin;
  if dono is null or not public.fam_pode_ler(dono) then return; end if;
  return query
    select m.id, m.quando, m.tipo, m.valor, m.contraparte, c.nome, m.banco
      from public.fin_movimentos m
      join public.fin_categorias c on c.id = m.categoria_id and c.escopo = 'pessoal'
     where m.escopo = 'pessoal' and not coalesce(m.ignorado, false) and not coalesce(m.pendente, false)
       and m.carga_id is null and m.fornecedor is null and m.pessoa_id is null
       and m.quando >= de::timestamptz and m.quando < (ate + 1)::timestamptz
     order by m.quando;
end $$;

-- ======================= Painel da casa =======================
-- Gasto da casa = soma das despesas (acertos ficam de fora). Saldo a acertar = pagou − parte − enviou + recebeu.
create or replace function public.casa_resumo(de date, ate date)
returns jsonb language sql stable security definer set search_path = '' as $$
  with casa as (select public.fam_casa_id() id),
  membros as (select unnest(array[c.convidou, c.convidado]) uid from public.fam_casal c, casa where c.id = casa.id),
  d as (select * from public.casa_despesas x, casa where x.casa_id = casa.id and not x.cancelado and x.quando between de and ate),
  a as (select * from public.casa_acertos x, casa where x.casa_id = casa.id and not x.cancelado and x.quando between de and ate)
  select case when (select id from casa) is null then null else jsonb_build_object(
    'gasto_casa', (select coalesce(sum(valor), 0) from d),
    'por_categoria', (select coalesce(jsonb_object_agg(categoria, t), '{}') from (select categoria, sum(valor) t from d group by 1) z),
    'membros', (select jsonb_object_agg(m.uid, jsonb_build_object(
        'pagou', (select coalesce(sum(valor), 0) from d where pagador_id = m.uid),
        'parte', (select coalesce(sum((partes->>m.uid::text)::numeric), 0) from d),
        'enviou', (select coalesce(sum(valor), 0) from a where de_id = m.uid),
        'recebeu', (select coalesce(sum(valor), 0) from a where para_id = m.uid),
        'saldo_a_acertar',
          (select coalesce(sum(valor), 0) from d where pagador_id = m.uid)
          - (select coalesce(sum((partes->>m.uid::text)::numeric), 0) from d)
          + (select coalesce(sum(valor), 0) from a where de_id = m.uid)
          - (select coalesce(sum(valor), 0) from a where para_id = m.uid)))
      from membros m)) end
$$;

-- ======================= Auditoria por conta =======================
-- saldo calculado = saldo inicial + entradas − saídas; compara com o saldo do último extrato.
-- Transferências entram no saldo da conta (dinheiro mexeu), mas não em renda/gasto.
create or replace function public.pf_auditoria_conta(p_conta uuid, ate date)
returns jsonb language sql stable security definer set search_path = '' as $$
  with c as (select * from public.pf_contas where id = p_conta and public.fam_pode_ler(titular_id)),
  m as (select x.* from public.pf_movimentos x, c where x.conta_id = c.id and not x.cancelado
          and x.quando::date > c.saldo_inicial_em and x.quando::date <= ate),
  ext as (select i.saldo_final_extrato, i.saldo_final_em from public.pf_importacoes i, c
          where i.conta_id = c.id and i.saldo_final_em <= ate and i.saldo_final_extrato is not null
          order by i.saldo_final_em desc, i.criado_em desc limit 1)
  select case when (select id from c) is null then null else jsonb_build_object(
    'saldo_inicial', (select saldo_inicial from c),
    'entradas', (select coalesce(sum(valor), 0) from m where tipo = 'entrada'),
    'saidas', (select coalesce(sum(valor), 0) from m where tipo = 'saida'),
    'saldo_calculado', (select saldo_inicial from c) + (select coalesce(sum(case when tipo = 'entrada' then valor else -valor end), 0) from m),
    'saldo_extrato', (select saldo_final_extrato from ext), 'extrato_em', (select saldo_final_em from ext),
    'diferenca', (select saldo_final_extrato from ext) - ((select saldo_inicial from c) + (select coalesce(sum(case when tipo = 'entrada' then valor else -valor end), 0) from m)),
    'pendentes', (select count(*) from m where pendente),
    'evidencias_para_revisar', (select count(*) from public.pf_evidencias e, c where e.titular_id = c.titular_id and e.situacao = 'revisar')) end
$$;

-- ======================= Cadastro de membro (sem senha aqui) =======================
-- A conta de login é criada pelo convite do próprio Supabase (o Josias define a senha dele).
-- Só entra na família: o administrador (Bruno) ou quem tem convite aberto para o e-mail do login.
-- Login da equipe da Tijolos (com linha em profiles e sem admin) nunca entra.
create table public.fam_convites (
  email text primary key check (email = lower(trim(email))),
  nome text not null, criado_por uuid not null default auth.uid(),
  criado_em timestamptz not null default now(), usado_em timestamptz, cancelado_em timestamptz
);
alter table public.fam_convites enable row level security;
create policy fam_convites_admin on public.fam_convites for all to authenticated
  using (public.is_admin()) with check (public.is_admin() and criado_por = (select auth.uid()));

create or replace function public.fam_entrar() returns void
language plpgsql security definer set search_path = '' as $$
declare em text; cv public.fam_convites;
begin
  if (select auth.uid()) is null then raise exception 'Precisa estar logado'; end if;
  if exists (select 1 from public.fam_membros where user_id = (select auth.uid())) then return; end if;
  if public.is_admin() then
    insert into public.fam_membros (user_id, nome, legado_fin)
    select (select auth.uid()), coalesce(nome, 'Bruno'), true from public.profiles where id = (select auth.uid());
    return;
  end if;
  if public.e_equipe() then raise exception 'Login da equipe não entra na família'; end if;
  select lower(email) into em from auth.users where id = (select auth.uid());
  select * into cv from public.fam_convites where email = em and usado_em is null and cancelado_em is null;
  if cv.email is null then raise exception 'Sem convite para este login'; end if;
  insert into public.fam_membros (user_id, nome, legado_fin) values ((select auth.uid()), cv.nome, false);
  update public.fam_convites set usado_em = now() where email = cv.email;
end $$;

-- ======================= Privilégios: negar por padrão =======================
do $$ declare f text; begin
  foreach f in array array['fam_eu_membro()','fam_casa_id()','fam_parceiro()','fam_pode_ler(uuid)','fam_aceitar_casal(uuid)',
    'fam_revogar_casal()','fam_pessoal_legado(date,date)','casa_resumo(date,date)','pf_auditoria_conta(uuid,date)','fam_entrar()',
    'casa_despesa_valida()','casa_acerto_valido()','hist_registrar()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
  end loop;
  foreach f in array array['fam_eu_membro()','fam_casa_id()','fam_parceiro()','fam_pode_ler(uuid)','fam_aceitar_casal(uuid)',
    'fam_revogar_casal()','fam_pessoal_legado(date,date)','casa_resumo(date,date)','pf_auditoria_conta(uuid,date)','fam_entrar()'] loop
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public'
            and (tablename like 'fam\_%' or tablename like 'pf\_%' or tablename like 'casa\_%' or tablename = 'hist_alteracoes') loop
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
revoke insert, update, delete on public.hist_alteracoes from authenticated;
revoke insert, delete on public.fam_membros from authenticated;

commit;
