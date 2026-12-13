// =====================================================================
// CONTROLLER: pre-triagem com IA
//
// Rotas (todas do perfil PACIENTE):
//   POST /triagens                      uma mensagem da conversa
//   GET  /triagens                      historico de triagens do paciente
//   GET  /triagens/:id                  conversa completa e recomendacoes
//
// A pre-triagem e sempre uma ORIENTACAO INICIAL. Ela nunca substitui a
// avaliacao de um profissional de saude, e a resposta sempre traz o
// campo "aviso" com essa mensagem.
// =====================================================================
import * as model from '../models/triagemModel.js';
import { ErroApi, erroConflito, erroDadosInvalidos, erroNaoEncontrado } from '../erros.js';
import { idValido } from '../utilitarios.js';
import { processarTurno } from '../services/triagemService.js';
import { AVISO_PADRAO, faixaEtaria } from '../services/triagemRegras.js';

const TAMANHO_MAXIMO_MENSAGEM = 1000;

// Quando a especialidade mais indicada ainda nao existe no app, a
// resposta traz este bloco. O app usa "disponivelNoApp: false" para
// mostrar o aviso e nao oferecer agendamento dela.
function apresentarForaDoApp(nome, motivo) {
    if (!nome) return null;
    return {
        nome,
        motivo,
        disponivelNoApp: false,
        orientacao: 'No momento o aplicativo ainda não tem essa especialidade. Procure um clínico geral, que faz a primeira avaliação e encaminha você ao especialista, se for preciso.'
    };
}

function apresentarRecomendacao(linha) {
    return {
        idEspecialidade: Number(linha.id_especialidade),
        nome: linha.nome,
        ordem: linha.ordem,
        motivo: linha.motivo
    };
}

async function montarDetalhe(triagem) {
    const [mensagens, especialidades] = await Promise.all([
        model.listarMensagens(triagem.id_pre_triagem),
        model.listarEspecialidadesDaTriagem(triagem.id_pre_triagem)
    ]);
    return {
        idTriagem: Number(triagem.id_pre_triagem),
        status: triagem.status,
        sintomas: triagem.sintomas,
        duracao: triagem.duracao,
        intensidade: triagem.intensidade,
        informacoesComplementares: triagem.informacoes_complementares,
        faixaEtaria: triagem.faixa_etaria,
        nivelAlerta: triagem.nivel_alerta,
        resumo: triagem.resumo,
        origem: triagem.origem,
        criadoEm: triagem.criado_em,
        mensagens: mensagens.map((m) => ({ papel: m.papel, texto: m.texto, criadoEm: m.criado_em })),
        recomendacoes: especialidades.map(apresentarRecomendacao),
        foraDoApp: apresentarForaDoApp(triagem.especialidade_fora_app, triagem.motivo_fora_app),
        aviso: AVISO_PADRAO
    };
}

async function carregarDoPaciente(requisicao) {
    const id = idValido(requisicao.params.id);
    if (!id) throw erroDadosInvalidos('Identificador invalido.');
    const triagem = await model.buscarDoPaciente(id, requisicao.usuario.idPaciente);
    if (!triagem) throw erroNaoEncontrado('TRIAGEM_NAO_ENCONTRADA', 'Pré-triagem não encontrada.');
    return triagem;
}

// Uma volta da conversa: o paciente escreve, o sistema responde.
export async function conversar(requisicao, resposta, proximo) {
    try {
        const { mensagem, idTriagem } = requisicao.body ?? {};
        const idPaciente = requisicao.usuario.idPaciente;

        if (typeof mensagem !== 'string' || !mensagem.trim()) {
            throw erroDadosInvalidos('Escreva o que você está sentindo.');
        }
        if (mensagem.trim().length > TAMANHO_MAXIMO_MENSAGEM) {
            throw erroDadosInvalidos(`A mensagem pode ter no máximo ${TAMANHO_MAXIMO_MENSAGEM} caracteres.`);
        }

        let id;
        let nova = false;
        const dataNascimento = await model.dataNascimentoDoPaciente(idPaciente);
        const faixa = dataNascimento ? faixaEtaria(dataNascimento) : null;

        if (idTriagem === undefined || idTriagem === null) {
            id = await model.criar(idPaciente, faixa);
            nova = true;
        } else {
            id = idValido(idTriagem);
            if (!id) throw erroDadosInvalidos('Identificador da triagem invalido.');
            const existente = await model.buscarDoPaciente(id, idPaciente);
            if (!existente) throw erroNaoEncontrado('TRIAGEM_NAO_ENCONTRADA', 'Pré-triagem não encontrada.');
            if (existente.status === 'CONCLUIDA') {
                throw erroConflito('TRIAGEM_CONCLUIDA', 'Esta conversa já foi concluída. Comece uma nova pré-triagem.');
            }
        }

        await model.adicionarMensagem(id, 'PACIENTE', mensagem.trim());

        const [historico, especialidades] = await Promise.all([
            model.listarMensagens(id),
            model.listarEspecialidadesAtivas()
        ]);
        if (especialidades.length === 0) {
            throw new ErroApi(503, 'SEM_ESPECIALIDADES', 'Não há especialidades cadastradas no momento.');
        }

        const turno = await processarTurno({
            historico: historico.map((m) => ({ papel: m.papel, texto: m.texto })),
            especialidades,
            faixaEtaria: faixa
        });

        if (turno.finalizada) {
            await model.concluir(id, {
                dados: turno.dados,
                alerta: turno.alerta,
                resumo: turno.resumo,
                origem: turno.origem,
                recomendacoes: turno.recomendacoes,
                foraDoApp: turno.foraDoApp,
                mensagemFinal: turno.resposta
            });
        } else {
            await model.adicionarMensagem(id, 'ASSISTENTE', turno.resposta);
        }

        return resposta.status(nova ? 201 : 200).json({
            idTriagem: Number(id),
            status: turno.finalizada ? 'CONCLUIDA' : 'EM_ANDAMENTO',
            resposta: turno.resposta,
            finalizada: turno.finalizada,
            alerta: turno.alerta,
            origem: turno.origem,
            dados: turno.finalizada ? turno.dados : null,
            recomendacoes: turno.recomendacoes.map((r, i) => ({ ...r, ordem: i + 1 })),
            foraDoApp: apresentarForaDoApp(turno.foraDoApp?.nome, turno.foraDoApp?.motivo),
            aviso: AVISO_PADRAO
        });
    } catch (erro) {
        return proximo(erro);
    }
}

export async function listar(requisicao, resposta, proximo) {
    try {
        const linhas = await model.listarDoPaciente(requisicao.usuario.idPaciente);
        return resposta.json(linhas.map((l) => ({
            idTriagem: Number(l.id_pre_triagem),
            status: l.status,
            resumo: l.resumo,
            nivelAlerta: l.nivel_alerta,
            criadoEm: l.criado_em,
            especialidades: l.especialidades
        })));
    } catch (erro) {
        return proximo(erro);
    }
}

export async function detalhar(requisicao, resposta, proximo) {
    try {
        const triagem = await carregarDoPaciente(requisicao);
        return resposta.json(await montarDetalhe(triagem));
    } catch (erro) {
        return proximo(erro);
    }
}
