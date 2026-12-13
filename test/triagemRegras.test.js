// Testes unitarios das regras de pre-triagem (src/services/triagemRegras.js).
// Sao funcoes puras: nao precisam de banco nem de internet.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
    conduzirConversa,
    detectarAlerta,
    extrairDuracao,
    extrairIntensidade,
    faixaEtaria,
    maiorAlerta,
    mensagemDeAlerta,
    montarMensagemFinal,
    normalizar,
    recomendarEspecialidades,
    resumirTriagem,
    temRiscoEmocional
} from '../src/services/triagemRegras.js';

const ESPECIALIDADES = [
    { idEspecialidade: 1, nome: 'Clinica Geral' },
    { idEspecialidade: 2, nome: 'Cardiologia' },
    { idEspecialidade: 3, nome: 'Ortopedia' },
    { idEspecialidade: 4, nome: 'Geriatria' },
    { idEspecialidade: 5, nome: 'Endocrinologia' }
];

describe('normalizar', () => {
    it('tira acento, pontuacao e maiusculas', () => {
        assert.equal(normalizar('Dor no PEITO!!'), 'dor no peito');
        assert.equal(normalizar('Coração, pressão'), 'coracao pressao');
    });
    it('aceita valores vazios', () => {
        assert.equal(normalizar(null), '');
        assert.equal(normalizar(undefined), '');
    });
});

describe('detectarAlerta', () => {
    it('reconhece sinais de emergencia', () => {
        assert.equal(detectarAlerta('Estou com dor forte no peito'), 'URGENTE');
        assert.equal(detectarAlerta('sinto falta de ar'), 'URGENTE');
        assert.equal(detectarAlerta('minha mae desmaiou'), 'URGENTE');
        assert.equal(detectarAlerta('minha boca torta e a fala enrolada'), 'URGENTE');
    });
    it('trata risco emocional como urgente', () => {
        assert.equal(detectarAlerta('quero morrer'), 'URGENTE');
        assert.equal(temRiscoEmocional('penso em me matar'), true);
        assert.equal(temRiscoEmocional('dor no joelho'), false);
    });
    it('devolve ATENCAO para queda, febre alta ou dor intensa', () => {
        assert.equal(detectarAlerta('eu cai ontem'), 'ATENCAO');
        assert.equal(detectarAlerta('febre alta'), 'ATENCAO');
        assert.equal(detectarAlerta('dor no joelho', 'INTENSA'), 'ATENCAO');
    });
    it('devolve BAIXO para queixas simples', () => {
        assert.equal(detectarAlerta('dor no joelho ao subir escada'), 'BAIXO');
    });
    it('nao confunde palavras parecidas', () => {
        assert.equal(detectarAlerta('comi uma caixa de bombons'), 'BAIXO');
    });
});

describe('maiorAlerta e mensagemDeAlerta', () => {
    it('fica com o mais grave', () => {
        assert.equal(maiorAlerta('BAIXO', 'URGENTE'), 'URGENTE');
        assert.equal(maiorAlerta('ATENCAO', 'BAIXO'), 'ATENCAO');
        assert.equal(maiorAlerta('BAIXO', 'BAIXO'), 'BAIXO');
    });
    it('ignora valores desconhecidos', () => {
        assert.equal(maiorAlerta('xyz', 'BAIXO'), 'BAIXO');
    });
    it('orienta o SAMU na emergencia e o CVV no risco emocional', () => {
        assert.match(mensagemDeAlerta('URGENTE', 'dor no peito'), /192/);
        assert.match(mensagemDeAlerta('URGENTE', 'quero morrer'), /188/);
        assert.match(mensagemDeAlerta('ATENCAO', 'queda'), /atenção/);
        assert.equal(mensagemDeAlerta('BAIXO', 'dor'), '');
    });
});

describe('extrairDuracao', () => {
    it('le "ha 3 dias" e variacoes', () => {
        assert.equal(extrairDuracao('Sinto isso há 3 dias'), 'ha 3 dias');
        assert.equal(extrairDuracao('faz duas semanas'), 'faz duas semanas');
        assert.equal(extrairDuracao('desde ontem'), 'desde ontem');
        assert.equal(extrairDuracao('2 semanas'), '2 semanas');
    });
    it('devolve null quando nao ha duracao', () => {
        assert.equal(extrairDuracao('dor no joelho'), null);
    });
});

describe('extrairIntensidade', () => {
    it('le palavras', () => {
        assert.equal(extrairIntensidade('é muito forte'), 'INTENSA');
        assert.equal(extrairIntensidade('moderada'), 'MODERADA');
        assert.equal(extrairIntensidade('uma dor leve'), 'LEVE');
    });
    it('le notas de 0 a 10', () => {
        assert.equal(extrairIntensidade('nota 2'), 'LEVE');
        assert.equal(extrairIntensidade('6'), 'MODERADA');
        assert.equal(extrairIntensidade('9 de 10'), 'INTENSA');
    });
    it('devolve null quando nao entende', () => {
        assert.equal(extrairIntensidade('sei la'), null);
    });
});

describe('recomendarEspecialidades', () => {
    it('recomenda pela palavra-chave dos sintomas', () => {
        const r = recomendarEspecialidades('dor no joelho', ESPECIALIDADES);
        assert.equal(r[0].nome, 'Ortopedia');
        assert.match(r[0].motivo, /joelho/);
    });
    it('doenca ja existente nao ganha da queixa principal', () => {
        const r = recomendarEspecialidades('dor no joelho', ESPECIALIDADES, null, 'tenho pressao alta e diabetes');
        assert.equal(r[0].nome, 'Ortopedia');
        assert.equal(r.length, 1);
    });
    it('usa o texto secundario so quando os sintomas nao indicam nada', () => {
        const r = recomendarEspecialidades('nao me sinto bem', ESPECIALIDADES, null, 'tenho diabetes');
        assert.equal(r[0].nome, 'Endocrinologia');
    });
    it('cai na Clinica Geral quando nada combina', () => {
        const r = recomendarEspecialidades('algo estranho', ESPECIALIDADES);
        assert.equal(r[0].nome, 'Clinica Geral');
    });
    it('so recomenda especialidades que existem no banco', () => {
        const r = recomendarEspecialidades('dor no joelho e coracao acelerado', [{ idEspecialidade: 1, nome: 'Clinica Geral' }]);
        assert.deepEqual(r.map((x) => x.nome), ['Clinica Geral']);
    });
    it('devolve no maximo 2 e coloca a Clinica Geral por ultimo', () => {
        const r = recomendarEspecialidades('febre, dor no joelho e palpitacao', ESPECIALIDADES);
        assert.equal(r.length, 2);
        assert.ok(!r.some((x, i) => x.nome === 'Clinica Geral' && i === 0));
    });
    it('para idoso com memoria fraca sugere Geriatria', () => {
        const r = recomendarEspecialidades('problema de memoria', ESPECIALIDADES, 'IDOSO');
        assert.equal(r[0].nome, 'Geriatria');
    });
});

describe('conduzirConversa (plano B)', () => {
    it('pergunta a duracao depois dos sintomas', () => {
        const c = conduzirConversa(['dor no joelho']);
        assert.equal(c.finalizada, false);
        assert.match(c.pergunta, /tempo/);
    });
    it('pula perguntas que o paciente ja respondeu', () => {
        const c = conduzirConversa(['dor forte no joelho ha 3 dias']);
        assert.equal(c.finalizada, false);
        assert.match(c.pergunta, /mais alguma coisa/);
        assert.equal(c.dados.intensidade, 'INTENSA');
    });
    it('conduz as 4 mensagens e finaliza', () => {
        const c = conduzirConversa(['dor no joelho', 'há 2 semanas', 'moderada', 'nao']);
        assert.equal(c.finalizada, true);
        assert.equal(c.dados.duracao, 'ha 2 semanas');
        assert.equal(c.dados.intensidade, 'MODERADA');
        assert.equal(c.dados.complementares, null);
    });
    it('guarda a resposta livre quando nao ha duracao reconhecivel', () => {
        const c = conduzirConversa(['dor no joelho', 'bastante tempo', 'forte', 'tomo remedio de pressao']);
        assert.equal(c.dados.duracao, 'bastante tempo');
        assert.equal(c.dados.complementares, 'tomo remedio de pressao');
    });
    it('mensagens extras viram complemento', () => {
        const c = conduzirConversa(['dor', '3 dias', 'leve', 'nada', 'e piora a noite']);
        assert.equal(c.dados.complementares, 'e piora a noite');
    });
});

describe('textos finais e utilitarios', () => {
    it('a mensagem final sempre traz o aviso de seguranca', () => {
        const texto = montarMensagemFinal([{ nome: 'Ortopedia' }], 'BAIXO', 'dor no joelho');
        assert.match(texto, /Ortopedia/);
        assert.match(texto, /não substitui/);
    });
    it('na emergencia, a orientacao de urgencia vem primeiro', () => {
        const texto = montarMensagemFinal([{ nome: 'Cardiologia' }], 'URGENTE', 'dor no peito');
        assert.ok(texto.indexOf('192') < texto.indexOf('Cardiologia'));
    });
    it('calcula a faixa etaria', () => {
        const hoje = new Date('2026-12-07T12:00:00Z');
        assert.equal(faixaEtaria('1955-03-14', hoje), 'IDOSO');
        assert.equal(faixaEtaria('1990-06-20', hoje), 'ADULTO');
        assert.equal(faixaEtaria('2015-01-01', hoje), 'MENOR_DE_IDADE');
        assert.equal(faixaEtaria('1966-12-31', hoje), 'ADULTO');
        assert.equal(faixaEtaria('lixo', hoje), null);
    });
    it('resume a triagem em uma frase', () => {
        const r = resumirTriagem({ sintomas: 'Dor no joelho', duracao: 'ha 2 semanas', intensidade: 'MODERADA' }, [{ nome: 'Ortopedia' }]);
        assert.equal(r, 'Dor no joelho. Duração: ha 2 semanas. Intensidade: moderada. Sugestão: Ortopedia.');
    });
});
