# motoboy_time_tracking: verificação de registro_time (2026-12-01, só leitura)

Feita pelo SQL Editor do projeto CaixaTorresFarma, somente com SELECT. Nada foi alterado.

## Estrutura
- `registro_time` e `created_at` são timestamptz NOT NULL; `observacoes` é text, aceita nulo e não tem limite de tamanho.
- CHECK de `tipo_registro`: ENTRADA, SAIDA, FOLGA, FERIAS, ATESTADO, FALTA, TROCA_DE_ESCALA, FOLGA_FERIADO.
- FKs: motoboy_id → motoboys, registered_by → users, store_id → stores.
- Índices: só a PK (id). Não há índice sobre registro_time, store_id ou motoboy_id.
- A tabela não tem triggers nem updated_at.

## Dados (832 linhas, de 2026-08 a 2026-12)
- Tipos: ENTRADA 380, SAIDA 378, ATESTADO 70, FOLGA_FERIADO 4.
- Linhas sem registro_time: 0. O NOT NULL impede que existam.
- Linhas com dia do ponto diferente do dia de criação (no fuso de SP): SAIDA 78, ATESTADO 69, ENTRADA 7, FOLGA_FERIADO 4.
- Linhas com mês do ponto diferente do mês de criação: 39.
- Ponto de 2026-11 criado em 2026-12: 3 SAIDA e 2 ATESTADO.
- Saídas ajustadas: todas têm o tipo SAIDA. Há horários suspeitos (SAIDA às 04h; ENTRADA às 21h e 22h), possíveis restos do bug antigo do "Editar" em UTC. Não confirmado.
- Nenhuma observação tem o token [FERIADO]; todas as observações estão nulas.

## Simulação da busca mensal (filtro de getTimeTracking)
- Caso: o motoboy da SAIDA retroativa mais recente, mês 2026-11.
- Resultado: 10 linhas (5 ENTRADA e 5 SAIDA). A SAIDA ajustada aparece.
- A busca antiga, por created_at, traria 9 linhas no mesmo caso.

## Limites
- Sem updated_at nem auditoria, não há como detectar edições feitas com UPDATE sobre a própria linha.
- O ramo `registro_time IS NULL` da busca nunca é usado, porque a coluna é NOT NULL.
