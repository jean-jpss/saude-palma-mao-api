// =====================================================================
// SERVICE: regras da pre-triagem (sem IA)
//
// Este arquivo e o "plano B" da pre-triagem e tambem a rede de
// seguranca da IA. Ele so tem funcoes puras (recebem texto e devolvem
// resultado, sem banco e sem internet), entao e facil de testar e de
// explicar.
//
// Ele faz quatro coisas:
//   1. detecta sinais de alerta (emergencia) no texto do paciente;
//   2. extrai duracao e intensidade do que o paciente escreveu;
//   3. sugere especialidades por palavras-chave;
//   4. conduz uma conversa de 4 perguntas quando a IA nao esta disponivel.
//
// IMPORTANTE: isto NAO e diagnostico. Sao regras simples que apenas
// encaminham o paciente para a especialidade mais provavel.
// =====================================================================

export const AVISO_PADRAO =
    'Esta é uma orientação inicial e não substitui a avaliação de um profissional de saúde. ' +
    'Em caso de emergência, ligue 192 (SAMU).';

export const MAX_MENSAGENS_PACIENTE = 6;

const ORDEM_ALERTA = { BAIXO: 0, ATENCAO: 1, URGENTE: 2 };

// Tira acento, poe em minusculas e troca pontuacao por espaco, para
// comparar "Dor no peito!" com "dor no peito" sem se preocupar com a
// escrita do paciente.
export function normalizar(texto) {
    return String(texto ?? '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

// ---------------------------------------------------------------------
// 1. Sinais de alerta
// ---------------------------------------------------------------------
const SINAIS_URGENTES = [
    /\bdor (forte |intensa |no |o )?(no )?peito\b/,
    /\baperto no peito\b/,
    /\bfalta de ar\b/,
    /\bnao (consigo|estou conseguindo) respirar\b/,
    /\bdificuldade (para|de|em) respirar\b/,
    /\bdesmai(o|ei|ar|ou)\b/,
    /\bperd(i|eu) (a )?consciencia\b/,
    /\bfraqueza (de|em) um lado\b/,
    /\bboca torta\b/,
    /\bfala (enrolada|arrastada)\b/,
    /\bdificuldade (para|de|em) falar\b/,
    /\bconvuls(ao|oes)\b/,
    /\b(sangramento|hemorragia) (forte|intenso|grande)\b/,
    /\bsangrando muito\b/,
    /\b(vomit(o|ando)|tosse com|cuspindo) sangue\b/
];

// Risco emocional merece uma mensagem propria, com o CVV (188).
const SINAIS_RISCO_EMOCIONAL = [
    /\bquero morrer\b/,
    /\bme matar\b/,
    /\btirar (a )?minha vida\b/,
    /\bsuicid/,
    /\bacabar com tudo\b/
];

const SINAIS_ATENCAO = [
    /\bfebre (alta|ha|faz|ha mais)\b/,
    /\bsangue (nas fezes|na urina|no xixi)\b/,
    /\bperd(i|endo) peso sem\b/,
    /\btontura (forte|intensa)\b/,
    /\b(visao|vista) (turva|embacada) de repente\b/,
    /\bcai\b/,
    /\bcaiu\b/,
    /\bqueda\b/,
    /\binchaco\b/,
    /\bdor (muito )?(forte|intensa|insuportavel)\b/
];

function alguma(lista, texto) {
    return lista.some((regra) => regra.test(texto));
}

export function temRiscoEmocional(texto) {
    return alguma(SINAIS_RISCO_EMOCIONAL, normalizar(texto));
}

// Devolve BAIXO, ATENCAO ou URGENTE olhando todo o texto do paciente.
export function detectarAlerta(texto, intensidade = null) {
    const t = normalizar(texto);
    if (alguma(SINAIS_URGENTES, t) || alguma(SINAIS_RISCO_EMOCIONAL, t)) return 'URGENTE';
    if (intensidade === 'INTENSA' || alguma(SINAIS_ATENCAO, t)) return 'ATENCAO';
    return 'BAIXO';
}

// Fica com o mais grave dos dois alertas (por exemplo, o da IA e o das regras).
export function maiorAlerta(a, b) {
    const alerta = (ORDEM_ALERTA[a] ?? 0) >= (ORDEM_ALERTA[b] ?? 0) ? a : b;
    return alerta in ORDEM_ALERTA ? alerta : 'BAIXO';
}

export function mensagemDeAlerta(alerta, texto) {
    if (alerta === 'URGENTE') {
        if (temRiscoEmocional(texto)) {
            return 'Sinto muito que você esteja passando por isso. Você não precisa enfrentar isso sozinho(a). ' +
                'Ligue agora para o CVV, no 188 (24 horas, gratuito), ou para o SAMU, no 192. ' +
                'Se houver risco imediato, vá à emergência mais próxima.';
        }
        return 'Pelo que você descreveu, procure atendimento de emergência agora. ' +
            'Ligue 192 (SAMU) ou vá à emergência mais próxima. Não espere uma consulta marcada.';
    }
    if (alerta === 'ATENCAO') {
        return 'O que você descreveu merece atenção. Marque a consulta o quanto antes e, se piorar, procure uma emergência.';
    }
    return '';
}

// ---------------------------------------------------------------------
// 2. Duracao e intensidade
// ---------------------------------------------------------------------
const NUMEROS = 'um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|quinze|vinte|trinta|\\d+';
const REGRA_DURACAO = new RegExp(
    `\\b(ha|faz|fazem|desde ha|ja faz) (${NUMEROS}|varios|varias|alguns|algumas|muitos|muitas) (minutos?|horas?|dias?|semanas?|meses|mes|anos?)\\b`
);
const REGRA_DURACAO_DESDE = /\bdesde (ontem|hoje|anteontem|a semana passada|o mes passado|o ano passado|a noite|ontem a noite)\b/;
const REGRA_DURACAO_SOLTA = new RegExp(`^(${NUMEROS}) (minutos?|horas?|dias?|semanas?|meses|mes|anos?)$`);

// Devolve um texto curto como "ha 3 dias", ou null se nao achou.
export function extrairDuracao(texto) {
    const t = normalizar(texto);
    const achou = t.match(REGRA_DURACAO) || t.match(REGRA_DURACAO_DESDE) || t.match(REGRA_DURACAO_SOLTA);
    return achou ? achou[0] : null;
}

// Devolve LEVE, MODERADA, INTENSA ou null.
export function extrairIntensidade(texto) {
    const t = normalizar(texto);
    const nota = t.match(/\b(10|[0-9])\b(?: de 10| em 10)?/);
    if (nota && /\b(nota|de 10|em 10)\b|^\d+$/.test(t)) {
        const valor = Number(nota[1]);
        if (valor <= 3) return 'LEVE';
        if (valor <= 7) return 'MODERADA';
        return 'INTENSA';
    }
    if (/\b(insuportavel|muito forte|muito intensa?|fortissim[ao]|terrivel|pior dor|intensa?|forte)\b/.test(t)) return 'INTENSA';
    if (/\b(moderad[ao]|media|mais ou menos|suportavel|incomoda)\b/.test(t)) return 'MODERADA';
    if (/\b(leve|fraca|fraco|pouca|pouco|bem de leve|suave)\b/.test(t)) return 'LEVE';
    return null;
}

// ---------------------------------------------------------------------
// 3. Especialidades por palavras-chave
//
// A chave e o nome da especialidade sem acento, como esta no banco.
// ---------------------------------------------------------------------
const PALAVRAS_POR_ESPECIALIDADE = {
    cardiologia: [
        'coracao', 'peito', 'palpitacao', 'palpitacoes', 'batedeira', 'taquicardia', 'pressao alta',
        'hipertensao', 'pressao', 'arritmia', 'infarto', 'inchaco nas pernas'
    ],
    ortopedia: [
        'joelho', 'ombro', 'coluna', 'costas', 'lombar', 'quadril', 'tornozelo', 'osso', 'ossos',
        'fratura', 'tendao', 'articulacao', 'junta', 'juntas', 'cotovelo', 'punho', 'torci', 'entorse',
        'artrose', 'pescoco', 'cervical', 'musculo', 'perna', 'braco', 'ciatico'
    ],
    dermatologia: [
        'pele', 'mancha', 'manchas', 'coceira', 'coçando', 'acne', 'unha', 'unhas', 'cabelo',
        'queda de cabelo', 'ferida', 'pinta', 'verruga', 'micose', 'descamando', 'vermelhidao', 'alergia na pele'
    ],
    oftalmologia: [
        'olho', 'olhos', 'vista', 'visao', 'enxergar', 'catarata', 'oculos', 'colirio', 'lacrimejando'
    ],
    endocrinologia: [
        'diabetes', 'acucar', 'glicose', 'tireoide', 'hormonio', 'hormonios', 'colesterol', 'obesidade',
        'ganho de peso', 'perda de peso', 'emagrecendo', 'engordando'
    ],
    ginecologia: [
        'menstruacao', 'menstrual', 'menopausa', 'preventivo', 'utero', 'ovario', 'corrimento', 'mama',
        'seio', 'gravidez', 'gestante', 'gravida', 'colica menstrual'
    ],
    geriatria: [
        'memoria', 'esquecimento', 'esquecendo', 'equilibrio', 'muitos remedios', 'caindo', 'demencia', 'alzheimer'
    ],
    // Especialidades que o aplicativo pode ainda nao ter. Se nao existirem
    // no banco, a triagem avisa o paciente e indica o clinico geral.
    neurologia: [
        'formigamento', 'dormencia', 'enxaqueca', 'tremor', 'tremores', 'convulsao', 'derrame', 'avc'
    ],
    otorrinolaringologia: [
        'ouvido', 'ouvidos', 'zumbido', 'sinusite', 'nariz', 'rinite', 'surdez', 'labirintite', 'rouquidao', 'amigdala'
    ],
    urologia: [
        'urinar', 'urina', 'bexiga', 'prostata', 'xixi', 'ardencia ao urinar'
    ],
    gastroenterologia: [
        'estomago', 'azia', 'refluxo', 'gastrite', 'intestino', 'prisao de ventre', 'constipacao', 'figado', 'queimacao'
    ],
    psiquiatria: [
        'ansiedade', 'depressao', 'insonia', 'tristeza', 'panico', 'nervoso', 'angustia'
    ],
    pneumologia: [
        'asma', 'bronquite', 'pulmao', 'chiado', 'tosse com catarro', 'tosse ha semanas'
    ],
    'clinica geral': [
        'febre', 'gripe', 'tosse', 'dor de cabeca', 'cansaco', 'mal estar', 'dor de barriga', 'garganta',
        'diarreia', 'vomito', 'enjoo', 'nausea', 'resfriado', 'fraqueza', 'tontura', 'dor no corpo'
    ]
};

const NOME_BONITO = {
    cardiologia: 'Cardiologia',
    ortopedia: 'Ortopedia',
    dermatologia: 'Dermatologia',
    oftalmologia: 'Oftalmologia',
    endocrinologia: 'Endocrinologia',
    ginecologia: 'Ginecologia',
    geriatria: 'Geriatria',
    neurologia: 'Neurologia',
    otorrinolaringologia: 'Otorrinolaringologia',
    urologia: 'Urologia',
    gastroenterologia: 'Gastroenterologia',
    psiquiatria: 'Psiquiatria',
    pneumologia: 'Pneumologia',
    'clinica geral': 'Clínica Geral'
};

// Lista de especialidades medicas que aceitamos como "fora do app".
// Serve de trava: se a IA devolver qualquer outro texto (erro, invencao
// ou tentativa de injetar frase), ele nao e mostrado ao paciente.
export const ESPECIALIDADES_CONHECIDAS = new Map([
    ...Object.values(NOME_BONITO).map((n) => [normalizar(n), n]),
    ...[
        'Nefrologia', 'Reumatologia', 'Oncologia', 'Hematologia', 'Infectologia', 'Proctologia',
        'Angiologia', 'Cirurgia Vascular', 'Cirurgia Geral', 'Neurocirurgia', 'Pediatria', 'Mastologia',
        'Nutrologia', 'Fisiatria', 'Alergologia', 'Imunologia', 'Medicina do Esporte', 'Cirurgia Plástica',
        'Medicina do Sono', 'Psicogeriatria', 'Ortopedia', 'Oftalmologia'
    ].map((n) => [normalizar(n), n])
]);

function contem(textoNormalizado, palavra) {
    const p = normalizar(palavra);
    return new RegExp(`(^| )${p}( |$)`).test(textoNormalizado);
}

// Recebe o texto do paciente e as especialidades que existem no banco
// ([{ idEspecialidade, nome }]). Devolve ate 2 recomendacoes, so com
// especialidades que realmente existem e estao ativas.
//
// textoPrincipal: o que o paciente sente (sintomas). Decide a ordem.
// textoSecundario: informacoes complementares (doencas que ja tem,
//   remedios). So entra se os sintomas nao indicarem nenhuma
//   especialidade, para que "tenho pressao alta" nao ganhe de "dor no
//   joelho".
export function recomendarEspecialidades(textoPrincipal, especialidadesDoBanco, faixaEtaria = null, textoSecundario = '') {
    return analisarEspecialidades(textoPrincipal, especialidadesDoBanco, faixaEtaria, textoSecundario).recomendacoes;
}

// Procura a Clinica Geral no banco (ou a primeira especialidade, se nao houver).
export function acharClinicaGeral(especialidadesDoBanco) {
    return especialidadesDoBanco.find((e) => normalizar(e.nome) === 'clinica geral') ?? especialidadesDoBanco[0] ?? null;
}

// Monta o aviso "fora do app". Devolve null se o nome nao for uma
// especialidade conhecida (ver ESPECIALIDADES_CONHECIDAS).
export function criarForaDoApp(nome, motivo) {
    const bonito = ESPECIALIDADES_CONHECIDAS.get(normalizar(nome));
    if (!bonito) return null;
    return {
        nome: bonito,
        motivo: (typeof motivo === 'string' && motivo.trim() ? motivo.trim() : `Pelo que você contou, ${bonito} costuma ser a especialidade indicada.`).slice(0, 300)
    };
}

// Igual a recomendarEspecialidades, mas tambem devolve "foraDoApp" quando a
// especialidade que mais combina com o relato nao existe no aplicativo.
// Nesse caso a Clinica Geral entra como primeira opcao.
export function analisarEspecialidades(textoPrincipal, especialidadesDoBanco, faixaEtaria = null, textoSecundario = '') {
    let pontos = pontuar(normalizar(textoPrincipal));
    if (pontos.length === 0) pontos = pontuar(normalizar(textoSecundario));

    // Idoso com queixa de queda, memoria ou equilibrio: geriatria ganha um ponto.
    if (faixaEtaria === 'IDOSO') {
        const g = pontos.find((p) => p.chave === 'geriatria');
        if (g) g.achadas.push('idade');
    }

    // Quem tem mais palavras encontradas vem primeiro. A Clinica Geral
    // so fica na frente se for a unica.
    pontos.sort((a, b) => {
        if (a.chave === 'clinica geral') return 1;
        if (b.chave === 'clinica geral') return -1;
        return b.achadas.length - a.achadas.length;
    });

    const porNome = new Map(especialidadesDoBanco.map((e) => [normalizar(e.nome), e]));
    const resultado = [];
    let foraDoApp = null;

    for (const [posicao, ponto] of pontos.entries()) {
        const termos = ponto.achadas.filter((p) => p !== 'idade').slice(0, 2).map((p) => `"${p}"`).join(' e ');
        const esp = porNome.get(ponto.chave);

        // A melhor combinacao nao existe no app: avisamos e seguimos.
        if (!esp) {
            if (posicao === 0) {
                foraDoApp = criarForaDoApp(
                    NOME_BONITO[ponto.chave],
                    termos ? `Você mencionou ${termos}, que costuma ser avaliado por ${NOME_BONITO[ponto.chave]}.` : null
                );
            }
            continue;
        }
        if (resultado.length >= 2) continue;
        resultado.push({
            idEspecialidade: esp.idEspecialidade,
            nome: esp.nome,
            motivo: termos
                ? `Você mencionou ${termos}, que costuma ser avaliado por ${NOME_BONITO[ponto.chave] ?? esp.nome}.`
                : `Pela sua idade e pelo que você contou, ${NOME_BONITO[ponto.chave] ?? esp.nome} pode ajudar.`
        });
    }

    return fecharRecomendacoes(resultado, foraDoApp, especialidadesDoBanco);
}

// Garante que sempre haja pelo menos uma recomendacao (Clinica Geral) e
// que, com especialidade fora do app, a Clinica Geral venha primeiro.
export function fecharRecomendacoes(recomendacoes, foraDoApp, especialidadesDoBanco) {
    const geral = acharClinicaGeral(especialidadesDoBanco);
    let lista = [...recomendacoes];

    if (foraDoApp && geral) {
        const jaTem = lista.find((r) => r.idEspecialidade === geral.idEspecialidade);
        const entrada = {
            idEspecialidade: geral.idEspecialidade,
            nome: geral.nome,
            motivo: `Enquanto não temos ${foraDoApp.nome} no aplicativo, o clínico geral faz a primeira avaliação e encaminha se for preciso.`
        };
        lista = [jaTem ? { ...jaTem, motivo: entrada.motivo } : entrada, ...lista.filter((r) => r !== jaTem)].slice(0, 2);
    }

    if (lista.length === 0 && geral) {
        lista.push({
            idEspecialidade: geral.idEspecialidade,
            nome: geral.nome,
            motivo: 'Não identifiquei uma especialidade específica. O clínico geral faz a primeira avaliação e encaminha se for preciso.'
        });
    }
    return { recomendacoes: lista, foraDoApp };
}

// Para cada especialidade, quais palavras-chave aparecem no texto.
function pontuar(textoNormalizado) {
    const pontos = [];
    for (const [chave, palavras] of Object.entries(PALAVRAS_POR_ESPECIALIDADE)) {
        const achadas = palavras.filter((p) => contem(textoNormalizado, p));
        if (achadas.length > 0) pontos.push({ chave, achadas });
    }
    return pontos;
}

// ---------------------------------------------------------------------
// 4. Conversa guiada (plano B)
//
// Recebe so as mensagens do paciente, em ordem. Como as perguntas do
// assistente dependem apenas dessas mensagens, basta refazer a conta a
// cada vez, sem guardar estado.
//
//   mensagem 1  sintomas
//   pergunta -> duracao       (pulada se o paciente ja disse)
//   pergunta -> intensidade   (pulada se o paciente ja disse)
//   pergunta -> complementares
// ---------------------------------------------------------------------
const PERGUNTAS = {
    duracao: 'Entendi. Há quanto tempo você sente isso? Por exemplo: 3 dias, 2 semanas, 1 mês.',
    intensidade: 'E qual a intensidade? Responda leve, moderada ou forte. Se preferir, dê uma nota de 0 a 10.',
    complementares:
        'Quer me contar mais alguma coisa? Por exemplo: remédios que usa, doenças que já tem ou se isso já aconteceu antes. ' +
        'Se não houver nada, escreva "não".'
};

function eNada(texto) {
    return /^(nao|nada|nenhum[a]?|nao tenho|sem nada|so isso)$/.test(normalizar(texto));
}

export function conduzirConversa(mensagensPaciente) {
    const textos = mensagensPaciente.map((m) => String(m).trim()).filter(Boolean);
    const dados = {
        sintomas: textos[0] ?? '',
        duracao: extrairDuracao(textos[0] ?? ''),
        intensidade: extrairIntensidade(textos[0] ?? ''),
        complementares: null
    };

    let indice = 1;
    for (const campo of ['duracao', 'intensidade', 'complementares']) {
        const jaTem = campo !== 'complementares' && dados[campo];
        if (jaTem) continue;

        if (indice >= textos.length) {
            return { finalizada: false, pergunta: PERGUNTAS[campo], dados };
        }
        const resposta = textos[indice];
        indice += 1;

        if (campo === 'duracao') dados.duracao = extrairDuracao(resposta) ?? resposta.slice(0, 120);
        if (campo === 'intensidade') dados.intensidade = extrairIntensidade(resposta);
        if (campo === 'complementares') dados.complementares = eNada(resposta) ? null : resposta;
    }

    // Mensagens que sobraram (alem das 4 perguntas) entram como complemento.
    if (indice < textos.length) {
        dados.complementares = [dados.complementares, ...textos.slice(indice)].filter(Boolean).join(' ');
    }
    return { finalizada: true, pergunta: null, dados };
}

// Texto final mostrado ao paciente quando a conversa termina.
// Texto fixo, para o paciente sempre receber a mesma orientacao clara.
export function mensagemForaDoApp(foraDoApp) {
    return `Pelo que você descreveu, a especialidade mais indicada seria ${foraDoApp.nome}. ` +
        'No momento o aplicativo ainda não tem essa especialidade. ' +
        'Procure um clínico geral, que faz a primeira avaliação e encaminha você ao especialista, se for preciso.';
}

export function montarMensagemFinal(recomendacoes, alerta, textoPaciente, foraDoApp = null) {
    const partes = [];
    const alertaTexto = mensagemDeAlerta(alerta, textoPaciente);
    if (alertaTexto) partes.push(alertaTexto);

    if (foraDoApp) {
        partes.push(mensagemForaDoApp(foraDoApp));
    } else if (recomendacoes.length > 0) {
        const nomes = recomendacoes.map((r) => r.nome).join(' ou ');
        partes.push(
            alerta === 'URGENTE'
                ? `Depois do atendimento de urgência, ${nomes} pode acompanhar você.`
                : `Obrigado por contar. Pelo que você descreveu, ${nomes} pode ajudar.`
        );
    }
    partes.push(AVISO_PADRAO);
    return partes.join('\n\n');
}

// Idade -> faixa usada na triagem. Nao enviamos a data de nascimento
// para a IA, so a faixa.
export function faixaEtaria(dataNascimento, hoje = new Date()) {
    const nasc = new Date(dataNascimento);
    if (Number.isNaN(nasc.getTime())) return null;
    let idade = hoje.getUTCFullYear() - nasc.getUTCFullYear();
    const fezAniversario =
        hoje.getUTCMonth() > nasc.getUTCMonth() ||
        (hoje.getUTCMonth() === nasc.getUTCMonth() && hoje.getUTCDate() >= nasc.getUTCDate());
    if (!fezAniversario) idade -= 1;
    if (idade >= 60) return 'IDOSO';
    if (idade >= 18) return 'ADULTO';
    return 'MENOR_DE_IDADE';
}

export function resumirTriagem(dados, recomendacoes, foraDoApp = null) {
    const partes = [dados.sintomas];
    if (dados.duracao) partes.push(`Duração: ${dados.duracao}`);
    if (dados.intensidade) partes.push(`Intensidade: ${dados.intensidade.toLowerCase()}`);
    const principal = foraDoApp ? `${foraDoApp.nome} (ainda não disponível no app), via Clínica Geral` : recomendacoes[0]?.nome;
    const texto = partes.join('. ');
    return (principal ? `${texto}. Sugestão: ${principal}.` : texto).slice(0, 500);
}
