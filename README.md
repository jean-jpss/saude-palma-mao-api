[README-API.md](https://github.com/user-attachments/files/36297636/README-API.md)
# Saúde na Palma da Mão: API

API REST do Projeto Integrador "Saúde na Palma da Mão" (Senac PE, 2026.2): pré-triagem com IA e agendamento de consultas no polo médico do Recife. Atende o front web e o aplicativo móvel.

- API publicada: https://saude-palma-mao-api.onrender.com
- Documentação interativa (Swagger): https://saude-palma-mao-api.onrender.com/docs
- Especificação OpenAPI: `/openapi.json`
- Verificação de saúde: `/saude` (confirma API e banco)

> No plano gratuito do Render o serviço hiberna após 15 minutos sem uso, e a primeira requisição demora cerca de um minuto. Abra `/saude` alguns minutos antes de qualquer demonstração.

## Repositórios do projeto

| Repositório | Conteúdo |
| --- | --- |
| `saude-palma-mao-api` (este) | Back-end Node.js, incluindo a pré-triagem com IA |
| `saude-facil-front` | Front-end web (PWA), publicado na Vercel |
| `saude-facil-mobile` | Aplicativo móvel (React Native com Expo) |
| Repositório do banco | Scripts SQL (esquema, semente e verificação) |

## Pilha

- Node.js 24 e Express 5
- PostgreSQL (driver `pg`, SQL parametrizado, sem ORM)
- Autenticação com JWT (`jsonwebtoken`) e senhas com `bcryptjs`
- Documentação com `swagger-jsdoc` e `swagger-ui-express`
- IA de pré-triagem: Gemini (padrão) ou Anthropic, com plano B por regras
- Hospedagem: Render (API), Neon (banco) e Vercel (front)

## Arquitetura em camadas

```
src/
  servidor.js          ponto de entrada: middlewares globais, rotas e tratamento de erro
  swagger.js           configuração e esquemas da documentação
  banco.js             pool de conexões e helper de transação
  erros.js             ErroApi e atalhos de erro
  validacao.js         validações de entrada (CPF, e-mail, datas, senha)
  validacaoCnpj.js     validação de CNPJ
  utilitarios.js       funções compartilhadas pelos controladores
  apresentadores.js    converte linhas do banco (snake_case) em JSON (camelCase)
  middlewares/         autenticar e exigirPerfil
  rotas/               caminho HTTP e middlewares de acesso, sem regra e sem SQL
  controllers/         validação, regras de negócio e códigos de status
  models/              única camada com SQL
  services/            serviços externos (iaService.js: provedor de IA)
```

## Como rodar localmente

Requisitos: Node.js 24 e um PostgreSQL 15 ou superior com o esquema aplicado.

1. Crie o banco e rode, nesta ordem, `01-schema.sql` e `02-seed.sql` (repositório do banco). Para a pré-triagem, rode também `banco/ia-triagem.sql`, que só acrescenta objetos e pode ser executado mais de uma vez.
2. `npm install`
3. Crie um arquivo `.env` na raiz (nunca versione este arquivo), a partir de `.env.example`:

```
DATABASE_URL=postgresql://usuario:senha@host:5432/banco
JWT_SEGREDO=uma-string-longa-e-aleatoria
JWT_EXPIRACAO=2h
ORIGENS_PERMITIDAS=http://localhost:5173
AMBIENTE=desenvolvimento
PORTA=3000
IA_PROVEDOR=
IA_CHAVE=
IA_MODELO=
```

4. `npm run dev`
5. Abra http://localhost:3000/docs ou http://localhost:3000/saude.

| Variável | Para que serve |
| --- | --- |
| `DATABASE_URL` | String de conexão do PostgreSQL |
| `JWT_SEGREDO` | Segredo que assina os tokens (obrigatório) |
| `JWT_EXPIRACAO` | Validade do token, padrão `2h` |
| `ORIGENS_PERMITIDAS` | Origens liberadas no CORS, separadas por vírgula (inclua os domínios do front e, para testar a web do app móvel, `http://localhost:8081`) |
| `AMBIENTE` | Rótulo exibido no `/saude`. Use `producao` no Render |
| `PORTA` / `PORT` | Porta do servidor. O Render define `PORT` sozinho |
| `IA_PROVEDOR` | `gemini` ou `anthropic`. Vazio desliga a IA e usa só as regras |
| `IA_CHAVE` | Chave da API da IA. É segredo: só no `.env` local e no Environment do Render |
| `IA_MODELO` | Nome do modelo (em uso: `gemini-3.5-flash-lite`). Vazio usa o padrão do código |

Origem fora de `ORIGENS_PERMITIDAS` recebe erro 500 (`ERRO_INTERNO`) já na requisição de verificação do navegador, o que aparece como erro de CORS.

Gere um segredo de JWT com:

```
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

## Implantar no Render

- Tipo: Web Service
- Comando de build: `npm install`
- Comando de início: `npm start`
- Caminho de verificação de saúde: `/saude`
- Variáveis de ambiente: as mesmas do `.env`, exceto `PORTA`

## Perfis e autenticação

O login (`POST /autenticacao/login`) aceita e-mail ou CPF e devolve um token. Envie-o nas demais rotas no cabeçalho `Authorization: Bearer <token>`. Existem três perfis: `PACIENTE`, `PROFISSIONAL` e `ADMINISTRADOR`.

O paciente se cadastra sozinho em `POST /autenticacao/cadastro`. Profissionais e clínicas são cadastrados pelo administrador.

## Rotas

| Método e rota | Perfil | Função |
| --- | --- | --- |
| `POST /autenticacao/cadastro` | público | Cadastro de paciente |
| `POST /autenticacao/login` | público | Login por e-mail ou CPF |
| `GET /autenticacao/eu` | login | Dados do usuário logado |
| `GET /pacientes/eu` | paciente | Dados completos do paciente |
| `PATCH /pacientes/eu` | paciente | Atualizar os próprios dados (CPF não muda) |
| `GET /pacientes?cpf=&nome=` | administrador | Consulta de pacientes |
| `GET /especialidades` | login | Lista de especialidades |
| `POST /especialidades`, `PATCH` e `DELETE /especialidades/:id` | administrador | Manutenção |
| `GET /clinicas`, `GET /clinicas/:id` | login | Consulta de clínicas |
| `POST /clinicas`, `PATCH` e `DELETE /clinicas/:id`, `PUT /clinicas/:id/especialidades` | administrador | Manutenção |
| `GET /profissionais-clinicas?idEspecialidade=&idClinica=&nome=` | login | Busca de profissionais, devolve o `idProfissionalClinica` |
| `GET`, `POST /profissionais`, `GET`, `PATCH`, `DELETE /profissionais/:id` | administrador | Manutenção de profissionais |
| `PUT /profissionais/:id/especialidades`, `POST /profissionais/:id/clinicas`, `DELETE /profissionais/:id/clinicas/:idClinica` | administrador | Especialidades e vínculos |
| `GET /disponibilidades?idProfissionalClinica=&data=` | login | Horários livres de 30 minutos |
| `GET /disponibilidades/janelas`, `POST /disponibilidades`, `DELETE /disponibilidades/:id` | profissional ou administrador | Janelas de atendimento |
| `POST /agendamentos` | paciente | Marca consulta |
| `GET /agendamentos` | paciente | Lista dos próprios agendamentos |
| `GET /agendamentos/:id` | login | Detalhe (404 se for de outra pessoa) |
| `PATCH /agendamentos/:id/cancelamento` | paciente ou administrador | Cancelar |
| `PATCH /agendamentos/:id/confirmacao` | profissional ou administrador | Confirmar |
| `PATCH /agendamentos/:id/realizacao` | profissional ou administrador | Marcar como realizada |
| `GET /agenda` | profissional ou administrador | Agenda do profissional |
| `POST /triagens` | paciente | Uma volta da conversa de pré-triagem com IA |
| `GET /triagens` | paciente | Histórico de pré-triagens do paciente |
| `GET /triagens/:id` | paciente | Conversa completa e recomendações |

A lista completa, com parâmetros e exemplos de resposta, está no Swagger.

## Pré-triagem com IA

Rota `POST /triagens` (perfil paciente). A primeira mensagem envia só `mensagem` e retorna 201 com o `idTriagem`. As seguintes enviam `mensagem` e `idTriagem` e retornam 200. A conversa coleta sintomas, duração, intensidade e informações complementares, e depois devolve as especialidades recomendadas.

Campos da resposta: `idTriagem`, `status`, `resposta`, `finalizada`, `alerta` (`BAIXO`, `ATENCAO` ou `URGENTE`), `origem` (`GEMINI`, `ANTHROPIC` ou `REGRAS`), `recomendacoes` (lista com `idEspecialidade`, `nome`, `ordem` e `motivo`), `foraDoApp` e `aviso`.

Regras:

- Limites: 1000 caracteres por mensagem e 6 mensagens do paciente por conversa. Saudações sem sintoma também contam.
- **Emergência por regras, sem IA.** Sinais como dor forte no peito e falta de ar encerram a conversa na hora com `alerta: URGENTE` e orientam ligar 192 (SAMU). Sofrimento emocional grave indica o CVV (188).
- **Especialidade que o app não tem.** A resposta traz o bloco `foraDoApp` (`disponivelNoApp: false`) com orientação, e a Clínica Geral vem como recomendação agendável.
- **Plano B.** A IA é opcional. Sem chave, ou se a IA falhar ou estourar o limite, a API responde por regras, e o campo `origem` mostra qual caminho foi usado.
- **Orientação inicial, não diagnóstico.** Toda resposta traz o campo `aviso`.
- **Privacidade.** A IA recebe apenas o texto da conversa e a faixa etária. Nome, CPF, e-mail e data de nascimento não saem do servidor.
- O prompt da assistente está em `src/services/iaService.js`, função `montarInstrucoes`.

Observação sobre o plano gratuito do Gemini: os limites são pequenos e não garantidos, e o Google pode usar os prompts para melhorar produtos. Use apenas dados fictícios nos testes.

## Regras de negócio principais

- A agenda pertence ao vínculo entre profissional e clínica (`idProfissionalClinica`), e não ao profissional. O mesmo médico em duas clínicas tem duas agendas.
- Horários de 30 minutos, calculados a partir das janelas de disponibilidade.
- Antecedência mínima de 24 horas para marcar, e busca de horários em até 60 dias.
- Cancelamento pelo paciente com pelo menos 8 horas de antecedência.
- No máximo 5 agendamentos futuros ativos por paciente.
- Não há remarcação: cancela e marca de novo.
- Dois índices parciais no banco impedem conflito mesmo com requisições simultâneas: um por horário do profissional e outro por horário do paciente, considerando só os status `AGENDADO` e `CONFIRMADO`.
- Exclusão lógica (campo `ativo`). Não é possível desativar clínica, profissional ou vínculo com consultas futuras ativas.
- Acessar o registro de outra pessoa retorna 404, e não 403.
- Os dados trafegam em UTC e as janelas de atendimento são interpretadas no fuso America/Recife.
- Status do agendamento: `AGENDADO`, `CONFIRMADO`, `CANCELADO`, `REALIZADO`.

## Padrão de erro

```json
{ "erro": { "codigo": "HORARIO_INDISPONIVEL", "mensagem": "..." } }
```

## Convenções

- Banco em `snake_case`, JSON da API em `camelCase`
- Identificadores, rotas e colunas sem acento e sem cedilha
- Rotas no plural
- Texto exibido ao usuário com acentuação normal

## Contas de demonstração

O `02-seed.sql` cria contas fictícias apenas para testes e demonstração: um administrador e profissionais com e-mail `@exemplo.teste`, com a senha padrão do seed (descrita no próprio seed e no Swagger). Antes de qualquer uso real, troque ou remova essas contas. As conversas de pré-triagem de teste ficam ligadas às contas de teste.

## Testes

- Integração contínua no GitHub: lint, testes unitários e teste de fumaça.
- Roteiro de testes manuais em PowerShell: [TESTES.md](https://github.com/jean-jpss/saude-palma-mao-api/blob/main/TESTES.md). Cobre hoje a autenticação. Os demais fluxos podem ser exercitados pelo Swagger em `/docs`.
- A pré-triagem foi exercitada com a IA real (conversa comum, especialidade fora do app, saudação, pergunta fora do tema), pelas regras (dor no joelho, formigamento, urgência) e pelo front web.

## Equipe

Arthur Andrey, Ibson Gomes, Gabriel Roberto, Jean Phillip, João Santino e Laiza Maria.
