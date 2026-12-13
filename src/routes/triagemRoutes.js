// =====================================================================
// ROUTES: pre-triagem com IA (chat)
// =====================================================================
import { Router } from 'express';
import * as controller from '../controllers/triagemController.js';
import { autenticar, exigePerfil } from '../middlewares/autenticacao.js';

const rotas = Router();

/**
 * @openapi
 * /triagens:
 *   post:
 *     tags: [Triagem]
 *     summary: Envia uma mensagem da conversa de pre-triagem
 *     description: |
 *       Perfil paciente. Cada chamada e uma volta da conversa.
 *
 *       **Primeira mensagem:** envie so `mensagem`. A API cria a triagem
 *       e devolve o `idTriagem` (HTTP 201).
 *
 *       **Mensagens seguintes:** envie `mensagem` e o `idTriagem` recebido
 *       (HTTP 200). A API responde com a proxima pergunta ou, quando ja
 *       tem as informacoes, com a recomendacao de especialidades
 *       (`finalizada: true`).
 *
 *       A conversa coleta sintomas, duracao, intensidade e informacoes
 *       complementares. Uma IA (Gemini ou Claude, conforme as variaveis
 *       `IA_PROVEDOR` e `IA_CHAVE`) interpreta o texto. Sem IA
 *       configurada, ou se ela falhar, a API usa regras simples, e o
 *       campo `origem` mostra qual caminho foi usado (`GEMINI`,
 *       `ANTHROPIC` ou `REGRAS`).
 *
 *       Sinais de emergencia (dor forte no peito, falta de ar, desmaio e
 *       outros) encerram a conversa na hora com `alerta: URGENTE` e
 *       orientacao para ligar 192.
 *
 *       **Isto e uma orientacao inicial, nunca um diagnostico.** O campo
 *       `aviso` vem em toda resposta.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [mensagem]
 *             properties:
 *               mensagem: { type: string, maxLength: 1000, example: "Estou com dor no joelho" }
 *               idTriagem: { type: integer, example: 7 }
 *     responses:
 *       200:
 *         description: Proxima pergunta ou recomendacao final
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 idTriagem: { type: integer }
 *                 status: { type: string, enum: [EM_ANDAMENTO, CONCLUIDA] }
 *                 resposta: { type: string }
 *                 finalizada: { type: boolean }
 *                 alerta: { type: string, enum: [BAIXO, ATENCAO, URGENTE] }
 *                 origem: { type: string, enum: [GEMINI, ANTHROPIC, REGRAS] }
 *                 dados:
 *                   nullable: true
 *                   type: object
 *                   properties:
 *                     sintomas: { type: string }
 *                     duracao: { type: string, nullable: true }
 *                     intensidade: { type: string, enum: [LEVE, MODERADA, INTENSA], nullable: true }
 *                     complementares: { type: string, nullable: true }
 *                 recomendacoes:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       idEspecialidade: { type: integer }
 *                       nome: { type: string }
 *                       ordem: { type: integer }
 *                       motivo: { type: string }
 *                 foraDoApp:
 *                   nullable: true
 *                   description: Preenchido quando a especialidade mais indicada ainda nao existe no app. A Clinica Geral vem como primeira recomendacao.
 *                   type: object
 *                   properties:
 *                     nome: { type: string, example: Neurologia }
 *                     motivo: { type: string }
 *                     disponivelNoApp: { type: boolean, example: false }
 *                     orientacao: { type: string }
 *                 aviso: { type: string }
 *       201:
 *         description: Triagem criada (primeira mensagem). Mesmo corpo da resposta 200.
 *       400:
 *         $ref: '#/components/responses/DadosInvalidos'
 *       404:
 *         $ref: '#/components/responses/NaoEncontrado'
 *       409:
 *         description: TRIAGEM_CONCLUIDA. Comece uma nova pre-triagem.
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Erro' }
 *   get:
 *     tags: [Triagem]
 *     summary: Historico de pre-triagens do paciente
 *     description: Perfil paciente. Da mais recente para a mais antiga, no maximo 50.
 *     responses:
 *       200:
 *         description: Lista de triagens
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   idTriagem: { type: integer }
 *                   status: { type: string, enum: [EM_ANDAMENTO, CONCLUIDA] }
 *                   resumo: { type: string, nullable: true }
 *                   nivelAlerta: { type: string, nullable: true }
 *                   criadoEm: { type: string, format: date-time }
 *                   especialidades:
 *                     type: array
 *                     items:
 *                       type: object
 *                       properties:
 *                         idEspecialidade: { type: integer }
 *                         nome: { type: string }
 */
rotas.post('/', autenticar, exigePerfil('PACIENTE'), controller.conversar);
rotas.get('/', autenticar, exigePerfil('PACIENTE'), controller.listar);

/**
 * @openapi
 * /triagens/{id}:
 *   get:
 *     tags: [Triagem]
 *     summary: Conversa completa e recomendacoes de uma pre-triagem
 *     description: Perfil paciente. Triagem de outra pessoa devolve 404.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       200:
 *         description: Detalhe da triagem, com mensagens e recomendacoes
 *       404:
 *         $ref: '#/components/responses/NaoEncontrado'
 */
rotas.get('/:id', autenticar, exigePerfil('PACIENTE'), controller.detalhar);

export default rotas;
