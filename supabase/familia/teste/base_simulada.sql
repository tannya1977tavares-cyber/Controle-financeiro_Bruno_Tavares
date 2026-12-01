-- Ambiente ISOLADO de testes: imita o Supabase (papéis anon/authenticated, auth.uid())
-- e as tabelas/funções atuais que importam para o isolamento. Só dados fictícios.
-- Nunca rodar no projeto real.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;

create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, email text unique);
create or replace function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('teste.uid', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
grant usage on schema public to anon, authenticated;

-- Cópia fiel (estrutura e políticas) do que existe hoje em produção
create table public.profiles (id uuid primary key references auth.users, nome text, admin boolean default false,
  aparencia jsonb, funcoes text[], pessoa_id uuid);
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = '' as
$$ select coalesce((select admin from public.profiles where id = (select auth.uid())), false) $$;
create or replace function public.e_equipe() returns boolean language sql stable security definer set search_path = '' as
$$ select exists(select 1 from public.profiles where id = (select auth.uid())) $$;
alter table public.profiles enable row level security;
create policy "perfis visiveis pra quem entrou" on public.profiles for select to authenticated using (public.e_equipe());

create table public.config (chave text primary key, dados jsonb);
alter table public.config enable row level security;
create policy "ler config" on public.config for select to authenticated using (public.e_equipe() and (chave <> 'custos' or public.is_admin()));
create policy "admin grava config" on public.config for insert to authenticated with check (public.is_admin());

create table public.cargas (id text primary key, data date, vendedor_id uuid, cliente text, preco numeric);
alter table public.cargas enable row level security;
create policy "ver cargas" on public.cargas for select to authenticated using (vendedor_id = (select auth.uid()) or public.is_admin());

create table public.fin_categorias (id uuid primary key default gen_random_uuid(), nome text, escopo text, tipo text, ativo boolean default true);
create table public.fin_movimentos (id uuid primary key default gen_random_uuid(), chave text unique, origem text,
  quando timestamptz, tipo text, valor numeric, contraparte text, texto text, categoria_id uuid references public.fin_categorias,
  escopo text, carga_id text, entrega_idx int, pessoa_id uuid, pendente boolean default false, ignorado boolean default false,
  criado_em timestamptz default now(), banco text, fornecedor text, obs text);
create table public.fin_contas (id uuid primary key default gen_random_uuid(), descricao text, valor numeric, escopo text, vencimento date);
do $$ declare t text; begin
  foreach t in array array['fin_categorias','fin_movimentos','fin_contas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "so administrador" on public.%I for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()))', t);
  end loop;
end $$;

-- Supabase dá esses privilégios de tabela; quem filtra é o RLS
grant select, insert, update, delete on all tables in schema public to anon, authenticated;

-- ---------- dados fictícios ----------
insert into auth.users values
  ('00000000-0000-0000-0000-00000000b001', 'bruno.teste@exemplo.invalid'),
  ('00000000-0000-0000-0000-00000000a002', 'josias.teste@exemplo.invalid'),
  ('00000000-0000-0000-0000-00000000c003', 'ajudante.teste@exemplo.invalid'),
  ('00000000-0000-0000-0000-00000000d004', 'estranho.teste@exemplo.invalid');
insert into public.profiles (id, nome, admin) values
  ('00000000-0000-0000-0000-00000000b001', 'Bruno Teste', true),
  ('00000000-0000-0000-0000-00000000c003', 'Ajudante Teste', false);
insert into public.config values ('cadastro', '{"fornecedores":[{"id":"x","nome":"Cerâmica Teste"}]}'), ('saldos', '{"nubank":{"saldo":1000}}'), ('custos', '{"x":1}');
insert into public.cargas values ('carga-teste-1', '2026-12-02', '00000000-0000-0000-0000-00000000b001', 'Cliente Teste', 5000);
insert into public.fin_categorias (id, nome, escopo, tipo) values
  ('00000000-0000-0000-0000-0000000ca701', 'Mercado', 'pessoal', 'saida'),
  ('00000000-0000-0000-0000-0000000ca702', 'Compra de tijolo', 'empresa', 'saida'),
  ('00000000-0000-0000-0000-0000000ca703', 'Entradas pessoais', 'pessoal', 'entrada');
insert into public.fin_movimentos (chave, origem, quando, tipo, valor, contraparte, categoria_id, escopo, carga_id, fornecedor, obs, banco) values
  ('t1', 'manual', '2026-12-03 12:00-03', 'saida', 200, 'Mercado Teste', '00000000-0000-0000-0000-0000000ca701', 'pessoal', null, null, 'obs privada', 'Nubank'),
  ('t2', 'manual', '2026-12-03 13:00-03', 'saida', 4000, 'Cerâmica Teste', '00000000-0000-0000-0000-0000000ca702', 'empresa', 'carga-teste-1', 'x', null, 'Nubank'),
  ('t3', 'manual', '2026-12-05 09:00-03', 'entrada', 1500, 'Cliente Pessoal', '00000000-0000-0000-0000-0000000ca703', 'pessoal', 'carga-teste-1', null, null, 'Nubank'),
  ('t4', 'manual', '2026-12-06 09:00-03', 'saida', 50, 'Ignorado', '00000000-0000-0000-0000-0000000ca701', 'pessoal', null, null, null, 'Nubank');
update public.fin_movimentos set ignorado = true where chave = 't4';
