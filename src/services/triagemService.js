// =====================================================================
// SERVICE: um "turno" da conversa de pre-triagem
//
// Recebe o historico da conversa e decide a proxima resposta:
//   1. se ha sinal de emergencia, encerra na hora (sem esperar a IA);
//   2. senao, tenta a IA (iaService.js);
//   3. se a IA estiver desligada ou falhar, usa o plano B
//      (triagemRegras.js).
//
// Em qualquer caminho, o resultado sai no mesmo formato e passa pelas
// mesmas verificacoes de seguranca. Nunca confiamos cegamente na IA:
//   - so aceitamos para AGENDAR especialidades que existem no banco; uma
//     especialidade fora do app so e mostrada se for medica e conhecida;
//   - o alerta final e o mais grave entre o da IA e o das regras;
//   - a conversa e encerrada depois de MAX_MENSAGENS_PACIENTE mensagens.
// =====================================================================
import { conversarComIa } from './iaService.js';
import {
    AVISO_PADRAO,
    MAX_MENSAGENS_PACIENTE,
    analisarEspecialidades,
    conduzirConversa,
    criarForaDoApp,
    fecharRecomendacoes,
    detectarAlerta,
    extrairDuracao,
    extrairIntensidade,
    maiorAlerta,
    mensagemDeAlerta,
    montarMensagemFinal,
    normalizar,
    resumirTriagem
} from './triagemRegras.js';

const ALERTAS = ['BAIXO', 'ATENCAO', 'URGENTE'];
const INTENSIDADES = ['LEVE', 'MODERADA', 'INTENSA'];

function textoOuNulo(valor, limite = 500) {
    return typeof valor === 'string' && valor.trim() ? valor.trim().slice(0, limite) : null;
}

function alertaValido(valor) {
    const v = String(valor ?? '').toUpperCase().replace('Ç', 'C').replace('Ã', 'A');
    return ALERTAS.includes(v) ? v : 'BAIXO';
}

function intensidadeValida(valor) {
    const v = String(valor ?? '').toUpperCase();
    return INTENSIDADES.includes(v) ? v : null;
}

// Aceita da IA somente especialidades que existem no banco.
export function mapearEspecialidadesDaIa(lista, especialidadesDoBanco) {
    if (!Array.isArray(lista)) return [];
    const porNome = new Map(especialidadesDoBanco.map((e) => [normalizar(e.nome), e]));
    const resultado = [];
    for (const item of lista) {
        const esp = porNome.get(normalizar(item?.nome));
        if (!esp || resultado.some((r) => r.idEspecialidade === esp.idEspecialidade)) continue;
        resultado.push({
            idEspecialidade: esp.idEspecialidade,
            nome: esp.nome,
            motivo: textoOuNulo(item.motivo, 300) ?? 'Indicada pela pré-triagem.'
        });
        if (resultado.length === 2) break;
    }
    return resultado;
}

// Separa o que a IA sugeriu em duas partes:
//   recomendacoes: especialidades que existem no app (podem ser agendadas);
//   foraDoApp: a especialidade ideal, quando ela NAO existe no app. So
//   vale se for a primeira da lista da IA e for uma especialidade
//   medica conhecida (ESPECIALIDADES_CONHECIDAS). Nesse caso a Clinica
//   Geral entra como primeira opcao.
export function separarEspecialidadesDaIa(lista, especialidadesDoBanco) {
    const noApp = mapearEspecialidadesDaIa(lista, especialidadesDoBanco);
    let foraDoApp = null;

    const primeira = Array.isArray(lista) ? lista[0] : null;
    if (primeira && typeof primeira.nome === 'string') {
        const existeNoApp = especialidadesDoBanco.some((e) => normalizar(e.nome) === normalizar(primeira.nome));
        if (!existeNoApp) foraDoApp = criarForaDoApp(primeira.nome, textoOuNulo(primeira.motivo, 300));
    }
    return fecharRecomendacoes(noApp, foraDoApp, especialidadesDoBanco);
}

// historico: [{ papel: 'PACIENTE' | 'ASSISTENTE', texto }]
export async function processarTurno({ historico, especialidades, faixaEtaria }) {
    const mensagensPaciente = historico.filter((m) => m.papel === 'PACIENTE').map((m) => m.texto);
    const textoTodo = mensagensPaciente.join(' ');
    const alertaRegras = detectarAlerta(textoTodo);
    const encerrarJa = alertaRegras === 'URGENTE' || mensagensPaciente.length >= MAX_MENSAGENS_PACIENTE;

    // A IA so e chamada quando nao ha emergencia: nesse caso a resposta
    // precisa ser imediata e previsivel.
    const ia = alertaRegras === 'URGENTE'
        ? null
        : await conversarComIa({ historico, especialidades, faixaEtaria });

    if (ia) {
        const b = ia.bruto;
        const finalizada = b.finalizada === true || encerrarJa;
        const dados = {
            sintomas: textoOuNulo(b.dados?.sintomas) ?? mensagensPaciente[0],
            duracao: textoOuNulo(b.dados?.duracao, 120) ?? extrairDuracao(textoTodo),
            intensidade: intensidadeValida(b.dados?.intensidade) ?? extrairIntensidade(textoTodo),
            complementares: textoOuNulo(b.dados?.complementares)
        };
        const alerta = maiorAlerta(alertaValido(b.alerta), detectarAlerta(textoTodo, dados.intensidade));

        if (!finalizada) {
            return { origem: ia.origem, resposta: b.resposta.trim(), finalizada: false, alerta, dados, recomendacoes: [], foraDoApp: null, resumo: null };
        }

        let { recomendacoes, foraDoApp } = separarEspecialidadesDaIa(b.especialidades, especialidades);
        // A IA nao trouxe nada util (lista vazia ou so nomes invalidos): usa as regras.
        const iaFoiUtil = foraDoApp || mapearEspecialidadesDaIa(b.especialidades, especialidades).length > 0;
        if (!iaFoiUtil) {
            ({ recomendacoes, foraDoApp } = analisarEspecialidades(dados.sintomas, especialidades, faixaEtaria, dados.complementares ?? ''));
        }

        // Se a IA terminou por conta propria, usamos o texto dela, com o
        // aviso de seguranca garantido. Se fomos nos que encerramos
        // (limite de mensagens), usamos o texto padrao.
        // Com especialidade fora do app, o texto e sempre o nosso (fixo):
        // assim o paciente recebe a orientacao "procure um clinico geral".
        let resposta;
        if (foraDoApp) {
            resposta = montarMensagemFinal(recomendacoes, alerta, textoTodo, foraDoApp);
        } else if (b.finalizada === true) {
            const aviso = mensagemDeAlerta(alerta, textoTodo);
            resposta = [aviso, b.resposta.trim()].filter(Boolean).join('\n\n');
            if (!/n[aã]o substitui/i.test(resposta)) resposta += `\n\n${AVISO_PADRAO}`;
        } else {
            resposta = montarMensagemFinal(recomendacoes, alerta, textoTodo);
        }
        return {
            origem: ia.origem, resposta, finalizada: true, alerta, dados, recomendacoes, foraDoApp,
            resumo: resumirTriagem(dados, recomendacoes, foraDoApp)
        };
    }

    // ---- Plano B: regras --------------------------------------------
    const conversa = conduzirConversa(mensagensPaciente);
    const finalizada = conversa.finalizada || encerrarJa;
    const alerta = maiorAlerta(alertaRegras, detectarAlerta(textoTodo, conversa.dados.intensidade));

    if (!finalizada) {
        return { origem: 'REGRAS', resposta: conversa.pergunta, finalizada: false, alerta, dados: conversa.dados, recomendacoes: [], foraDoApp: null, resumo: null };
    }

    const { recomendacoes, foraDoApp } = analisarEspecialidades(
        conversa.dados.sintomas, especialidades, faixaEtaria, conversa.dados.complementares ?? ''
    );
    return {
        origem: 'REGRAS',
        resposta: montarMensagemFinal(recomendacoes, alerta, textoTodo, foraDoApp),
        finalizada: true,
        alerta,
        dados: conversa.dados,
        recomendacoes,
        foraDoApp,
        resumo: resumirTriagem(conversa.dados, recomendacoes, foraDoApp)
    };
}
