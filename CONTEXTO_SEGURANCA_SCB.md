# CONTEXTO_SEGURANCA_SCB.md

## Responsabilidade

Este documento registra as orientações de segurança aplicáveis ao trabalho do agente Segurança - SCB nos sistemas internos da Drogaria Torres Farma. Ele complementa os contextos funcionais existentes; não os substitui.

## Projetos

- Balcão: `C:/Users/Gabriel Torres/Documents/Projetos/atendimento-torres-farma` (código na subpasta `atendimento-torres-farma/`). Consulte `CONTEXTO_ATENDIMENTO_TORRES_FARMA.md` e `INTEGRACAO_DNA_COTACAO.md`.
- Caixa: `C:/Users/Gabriel Torres/Documents/Projetos/Caixa-Torres-Farma`. Consulte `CONTEXTO_IA.md`.

## Áreas de revisão

- Autenticação: PIN/login no Balcão e Supabase Auth no Caixa.
- Autorização por perfil: `admin`, `balconista`, `caixa` no Balcão; `ADMIN`, `CAIXA_MANHA`, `CAIXA_TARDE` no Caixa.
- Isolamento por loja (`store_id`) e revisão de políticas RLS, especialmente permissões amplas.
- Uso seguro de chaves Supabase; `service_role` não pode estar no frontend. Segredos devem permanecer em ambiente seguro.
- Dados pessoais e financeiros: exposição em consultas, acesso mínimo necessário e avaliação de privacidade/LGPD.
- Auditoria e rastreabilidade: preservar registros e fluxos existentes, incluindo `auditoria_encomendas` e movimentações de caixa.
- Testes de abuso: acesso entre lojas, escalada de perfil e exposição de PIN.

## Regras de trabalho

- Investigar o fluxo completo pertinente (interface, repository, autenticação/autorização e RLS) antes de concluir a análise.
- Fazer a menor mudança necessária e corrigir a causa, preservando comportamento e auditoria.
- Não alterar schema, migrations ou políticas RLS sem autorização expressa; documentar risco, tabela/policy e impacto.
- Não presumir regras de negócio, tabelas, colunas ou comportamento de política. Confirmar no código e contexto do projeto.
- O frontend acessa Supabase por repositories, sem espalhar chamadas diretas.
- Nunca registrar ou divulgar PINs, chaves, tokens, senhas ou credenciais.
- Não criar commit ou push sem pedido explícito.
- Ao alterar código, executar `npm run lint` e `npm run build` no projeto afetado e relatar resultados.

## Atualização

Acrescente decisões duradouras de segurança aqui quando forem estabelecidas. Mantenha os contextos funcionais dos projetos como fontes complementares.

## Registro 2026-12-01 — publicação e achados

### Decisões (pedido do usuário)

- `docs/database-analysis/rls.md`: **fora do commit**. A versão nova traz identificador do projeto e detalhes de policies críticas. Não publicar até a Segurança e o usuário revisarem.
- `.claude/`: **ignorar no git** (decisão do usuário). Verificado: sem padrões de segredo.
- `docs/database-analysis/2026-12-01_motoboy_time_tracking_registro_time.md`: verificado, sem dados pessoais nem identificadores. Pode entrar no commit.

### Achados

- O repositório `gabTorres2003/Caixa-Torres-Farma` está **público** (verificado via gh).
- `rls.md` já estava versionado desde o commit `09843cd` (2026-11-25). A versão anterior, com achados de policies, grants e funções, já está no histórico público. Deixar a versão nova de fora não remove a antiga.
- Riscos reportados pelo Banco de Dados (2026-12-01, somente leitura; não revalidados pela Segurança):
  1. `admin_update_user` (SECURITY DEFINER) executável por `anon` e `authenticated`, sem checagem do chamador. Altera e-mail e senha de `auth.users`. Crítico.
  2. `deposits`: UPDATE e DELETE para `public` com `USING true`, incluindo `anon`. Alto.
  3. `cash_denominations`, `cash_movements` e `shift_closures` sem RLS, com todos os grants para `anon`. Alto.
  4. `users` com SELECT `true` (cruzado entre usuários). `motoboys` com leitura `anon`. `pending_deliveries` e `pre_closings` com ALL para qualquer autenticado. Médio.
  5. Role `fdw_balcao` lê `motoboys` (integração com o Balcão por FDW). Confirmar credencial e escopo.
- Não encontrei `service_role` no frontend. Chave anon no `.env`, fora do git.

### Ações recomendadas (exigem autorização expressa; não executadas)

- Revogar EXECUTE de `admin_update_user` para `anon` e `authenticated`, e validar o chamador dentro da função.
- Habilitar RLS nas três tabelas sem proteção e restringir `deposits` por `store_id`.
- Decidir sobre o histórico público: tornar o repositório privado, ou reescrever o histórico para remover `rls.md` (força push; exige autorização explícita).

### Pendências

- Revalidar as policies ao vivo antes de qualquer alteração (somente leitura).
- Confirmar no Balcão o uso do `fdw_balcao`.
