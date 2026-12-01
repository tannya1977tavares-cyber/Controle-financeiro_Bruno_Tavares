# Módulo Família (rascunho, não aplicado em produção)

- `001_familia.sql`: cria só objetos novos (`fam_*`, `pf_*`, `casa_*`, `hist_alteracoes`). Não altera nada que já existe.
- `001_familia_desfazer.sql`: remove só esses objetos novos.
- `teste/base_simulada.sql`: imita o Supabase e as tabelas atuais, com usuários e dados fictícios.
- `teste/testes_isolamento.sql`: testes de isolamento, compartilhamento, revogação, duplicidade, reembolso e auditoria.

Rodar os testes num Postgres local descartável:

```sh
PGHOST=/tmp PGPORT=5433 PGUSER=postgres scripts/testar-familia.sh
```

## Antes de aplicar em produção (só com aprovação do Bruno)

1. Exportar `fin_*`, `config`, `profiles` e guardar contagem de linhas e soma de `valor` por tabela.
2. Aplicar `001_familia.sql` numa transação.
3. Conferir que as contagens e somas da etapa 1 não mudaram e que o app da Tijolos abre normalmente.
4. Se algo der errado: `001_familia_desfazer.sql` (os dados antigos não são tocados).
5. Só depois: Bruno entra no app (vira membro), cria o convite do Josias, e o Josias define a própria senha pelo e-mail de convite do Supabase.
