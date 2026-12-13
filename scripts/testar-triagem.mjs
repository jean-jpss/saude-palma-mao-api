/* global process, fetch, console */
// =====================================================================
// Teste de integracao da pre-triagem com IA (chat).
//
// Precisa de: API rodando, banco com o schema, o seed e o script
// banco/ia-triagem.sql aplicados.
//
// Uso:
//   node scripts/testar-triagem.mjs
//   API_URL=https://saude-palma-mao-api.onrender.com node scripts/testar-triagem.mjs
//
// Cria um paciente novo a cada execucao (CPF e e-mail aleatorios), entao
// pode ser repetido sem limpar o banco. Termina com codigo 1 se algum
// teste falhar. Com IA configurada na API (IA_PROVEDOR e IA_CHAVE) o
// campo "origem" aparece como GEMINI ou ANTHROPIC; sem IA, como REGRAS.
// =====================================================================
const BASE = (process.env.API_URL || 'http://localhost:3000').replace(/\/+$/, '');
const resultados = [];

async function chamar(metodo, rota, corpo, token) {
    const resposta = await fetch(BASE + rota, {
        method: metodo,
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: corpo ? JSON.stringify(corpo) : undefined
    });
    let json = null;
    try { json = await resposta.json(); } catch { /* resposta sem corpo */ }
    return { status: resposta.status, json };
}

function conferir(nome, condicao, detalhe = '') {
    resultados.push({ nome, ok: Boolean(condicao), detalhe });
    console.log(`${condicao ? 'OK    ' : 'FALHA '} ${nome}${detalhe ? `  |  ${detalhe}` : ''}`);
}

function cpfAleatorio() {
    const n = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
    const digito = (a) => {
        const resto = a.reduce((soma, v, i) => soma + v * (a.length + 1 - i), 0) % 11;
        return resto < 2 ? 0 : 11 - resto;
    };
    n.push(digito(n));
    n.push(digito(n));
    return n.join('');
}

async function novoPaciente(nome, nascimento) {
    const email = `teste${Date.now()}${Math.floor(Math.random() * 1000)}@exemplo.test`;
    const r = await chamar('POST', '/autenticacao/cadastro', {
        nome, email, cpf: cpfAleatorio(), dataNascimento: nascimento, telefone: '81999998888', senha: 'senhaSegura123'
    });
    if (r.status !== 201) throw new Error(`Cadastro falhou: ${r.status} ${JSON.stringify(r.json)}`);
    return r.json.token;
}


async function conversa(token, mensagens) {
    let r = null;
    let idTriagem;
    for (const mensagem of mensagens) {
        r = await chamar('POST', '/triagens', idTriagem ? { idTriagem, mensagem } : { mensagem }, token);
        idTriagem = r.json?.idTriagem ?? idTriagem;
        if (r.json?.finalizada) break;
    }
    return { r, idTriagem };
}

async function principal() {
    console.log(`Testando ${BASE}\n`);
    const saude = await chamar('GET', '/saude');
    conferir('API no ar e banco conectado', saude.status === 200 && saude.json?.banco === 'conectado');

    const token = await novoPaciente('Paciente Teste Triagem', '1975-03-02');

    conferir('Sem token devolve 401', (await chamar('POST', '/triagens', { mensagem: 'oi' })).status === 401);
    conferir('Mensagem vazia devolve 400', (await chamar('POST', '/triagens', { mensagem: '   ' }, token)).status === 400);

    // 1. Especialidade que existe no app
    const a = await conversa(token, ['Estou com dor no joelho ao subir escada', 'Há 2 semanas', 'Moderada', 'Não tenho outras doenças']);
    conferir('Chat: conversa termina e recomenda Ortopedia',
        a.r.json?.finalizada === true && a.r.json.recomendacoes?.[0]?.nome === 'Ortopedia' && a.r.json.foraDoApp === null,
        `origem=${a.r.json?.origem}`);
    conferir('Chat: resposta traz o aviso de orientacao inicial', /não substitui/.test(a.r.json?.resposta ?? ''));

    // 2. Especialidade que o app NAO tem
    const b = await conversa(token, ['Estou com zumbido no ouvido', 'Há 3 dias', 'Leve', 'Não']);
    conferir('Fora do app: indica a especialidade e avisa que o app nao tem',
        b.r.json?.finalizada === true && b.r.json.foraDoApp?.disponivelNoApp === false
        && /Procure um clínico geral/.test(b.r.json.resposta), `${b.r.json?.foraDoApp?.nome} | origem=${b.r.json?.origem}`);
    conferir('Fora do app: Clinica Geral vem como recomendacao agendavel', b.r.json?.recomendacoes?.[0]?.nome === 'Clinica Geral');

    // 3. Emergencia
    const c = await chamar('POST', '/triagens', { mensagem: 'Estou com dor forte no peito e falta de ar' }, token);
    conferir('Emergencia: encerra na hora e orienta o SAMU 192',
        c.status === 201 && c.json.finalizada === true && c.json.alerta === 'URGENTE' && /192/.test(c.json.resposta));

    // 4. Historico e detalhe
    const lista = await chamar('GET', '/triagens', undefined, token);
    conferir('Historico lista as 3 conversas', lista.status === 200 && lista.json.length === 3);
    const det = await chamar('GET', `/triagens/${b.idTriagem}`, undefined, token);
    conferir('Detalhe guarda a especialidade fora do app', det.status === 200 && Boolean(det.json.foraDoApp?.nome));

    // 5. Privacidade entre pacientes
    const outro = await novoPaciente('Outro Paciente', '1990-01-01');
    conferir('Triagem de outro paciente devolve 404', (await chamar('GET', `/triagens/${a.idTriagem}`, undefined, outro)).status === 404);
    conferir('Conversa ja concluida devolve 409',
        (await chamar('POST', '/triagens', { idTriagem: a.idTriagem, mensagem: 'mais uma' }, token)).status === 409);

    const falhas = resultados.filter((r) => !r.ok);
    console.log(`\n${resultados.length - falhas.length} de ${resultados.length} verificacoes passaram.`);
    if (falhas.length > 0) process.exit(1);
}

principal().catch((erro) => {
    console.error('Erro inesperado:', erro.message);
    process.exit(1);
});
