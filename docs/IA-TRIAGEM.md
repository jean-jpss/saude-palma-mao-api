# Pre-triagem com IA (chat)

O paciente escreve o que sente, a API conversa com ele e, no fim, indica a especialidade mais adequada. A resposta e sempre uma **orientacao inicial**, nunca um diagnostico.

## Especialidade que o app ainda nao tem

A IA indica a melhor especialidade para o relato, mesmo que ela nao esteja cadastrada. Nesse caso a resposta traz:

- `foraDoApp`: `{ nome, motivo, disponivelNoApp: false, orientacao }`;
- o texto: "No momento o aplicativo ainda nao tem essa especialidade. Procure um clinico geral, que faz a primeira avaliacao e encaminha voce ao especialista, se for preciso.";
- a Clinica Geral como primeira recomendacao (essa pode ser agendada).

O nome so e aceito se estiver em `ESPECIALIDADES_CONHECIDAS` (`src/services/triagemRegras.js`). Qualquer outro texto devolvido pela IA e ignorado.

## Rotas (perfil PACIENTE)

| Rota | O que faz |
|---|---|
| `POST /triagens` | Uma volta da conversa. Corpo `{ "mensagem": "...", "idTriagem": 1 }` (`idTriagem` so a partir da 2a mensagem). 201 na primeira, 200 nas demais |
| `GET /triagens` | Historico do paciente |
| `GET /triagens/:id` | Conversa completa e recomendacoes |

Campos principais da resposta do `POST`: `resposta`, `finalizada`, `alerta` (`BAIXO`, `ATENCAO`, `URGENTE`), `origem` (`GEMINI`, `ANTHROPIC` ou `REGRAS`), `recomendacoes[]`, `foraDoApp` e `aviso`.

## Como funciona

1. A cada mensagem, regras fixas procuram sinais de emergencia (dor no peito, falta de ar, desmaio, risco emocional). Se houver, a conversa termina na hora com orientacao (SAMU 192, CVV 188) e a IA nem e chamada.
2. Sem emergencia, se houver IA configurada ela conduz a conversa e devolve um JSON. A API valida o JSON. Qualquer erro, demora (20 s) ou formato estranho faz a API usar o plano B por regras (`origem = REGRAS`).
3. No maximo 6 mensagens do paciente; depois a conversa e concluida.
4. Nenhum dado pessoal vai para a IA: so o texto da conversa e a faixa etaria.

## Arquivos

| Arquivo | Papel |
|---|---|
| `banco/ia-triagem.sql` | tabelas `pre_triagem`, `mensagem_triagem`, `triagem_especialidade` |
| `src/routes/triagemRoutes.js` | rotas e Swagger |
| `src/controllers/triagemController.js` | valida e responde |
| `src/models/triagemModel.js` | SQL |
| `src/services/triagemRegras.js` | emergencia, palavras-chave, especialidades conhecidas |
| `src/services/iaService.js` | chamada ao Gemini ou ao Anthropic |
| `src/services/triagemService.js` | decide cada turno (regras ou IA) |
| `test/triagemRegras.test.js`, `test/triagemService.test.js` | testes automaticos (IA simulada) |
| `scripts/testar-triagem.mjs` | teste de integracao contra a API rodando |

Unico arquivo existente alterado: `src/servidor.js` (1 `import` e 1 `app.use`). Tambem foram acrescentadas 3 linhas ao `.env.example`.

## Configurar a IA

No `.env` (nunca no Git): `IA_PROVEDOR=gemini` (ou `anthropic`), `IA_CHAVE=...`, `IA_MODELO=` (opcional; padroes `gemini-3.5-flash-lite` e `claude-haiku-4-5-20251001`; esses nomes mudam com o tempo, confira no painel do provedor). Sem isso, funciona so por regras. No Render, crie as mesmas variaveis em Environment.

## Testar

```
npm test
node scripts/testar-triagem.mjs        # com a API rodando
```
