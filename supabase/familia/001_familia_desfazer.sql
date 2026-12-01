-- Desfaz 001_familia.sql: remove SÓ os objetos novos do módulo Família.
-- Não toca em nenhuma tabela ou função que já existia (fin_*, cargas, config, profiles...).
-- Atenção: apaga os dados lançados no módulo Família. Exporte antes (ver PLANO-MIGRACAO.md).
begin;
drop function if exists public.fam_entrar(), public.casa_resumo(date, date), public.pf_auditoria_conta(uuid, date),
  public.fam_pessoal_legado(date, date), public.fam_aceitar_casal(uuid), public.fam_revogar_casal() cascade;
drop table if exists public.hist_alteracoes, public.casa_orcamento, public.casa_contribuicoes, public.casa_objetivos,
  public.casa_acertos, public.casa_despesas, public.pf_dispositivos, public.pf_orcamentos, public.pf_metas,
  public.pf_contas_pagar, public.pf_regras, public.pf_evidencias, public.pf_movimentos, public.pf_importacoes,
  public.pf_categorias, public.pf_contas, public.fam_compartilhamentos, public.fam_casal, public.fam_convites,
  public.fam_membros cascade;
drop function if exists public.hist_registrar(), public.casa_despesa_valida(), public.casa_acerto_valido(),
  public.fam_pode_ler(uuid), public.fam_parceiro(), public.fam_casa_id(), public.fam_eu_membro() cascade;
commit;
