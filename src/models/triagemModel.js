// =====================================================================
// MODEL: pre-triagem
//
// Unico lugar com SQL das tabelas pre_triagem, mensagem_triagem e
// triagem_especialidade (criadas pelo script banco/ia-triagem.sql).
// =====================================================================
import { consultar, transacao } from '../banco.js';

export async function criar(idPaciente, faixaEtaria) {
    const { rows } = await consultar(
        `INSERT INTO pre_triagem (id_paciente, faixa_etaria)
         VALUES ($1, $2)
         RETURNING id_pre_triagem`,
        [idPaciente, faixaEtaria]
    );
    return rows[0].id_pre_triagem;
}

// So devolve a triagem se ela for do paciente informado. Triagem de
// outra pessoa vira "nao encontrada", como nas demais rotas da API.
export async function buscarDoPaciente(idTriagem, idPaciente) {
    const { rows } = await consultar(
        `SELECT t.id_pre_triagem, t.id_paciente, t.status, t.sintomas, t.duracao, t.intensidade,
                t.informacoes_complementares, t.faixa_etaria, t.nivel_alerta, t.resumo, t.origem,
                t.criado_em, t.atualizado_em,
                t.especialidade_fora_app, t.motivo_fora_app
           FROM pre_triagem t
          WHERE t.id_pre_triagem = $1 AND t.id_paciente = $2`,
        [idTriagem, idPaciente]
    );
    return rows[0] ?? null;
}

export async function adicionarMensagem(idTriagem, papel, texto) {
    await consultar(
        `INSERT INTO mensagem_triagem (id_pre_triagem, papel, texto) VALUES ($1, $2, $3)`,
        [idTriagem, papel, texto]
    );
}

export async function listarMensagens(idTriagem) {
    const { rows } = await consultar(
        `SELECT id_mensagem, papel, texto, criado_em
           FROM mensagem_triagem
          WHERE id_pre_triagem = $1
          ORDER BY id_mensagem`,
        [idTriagem]
    );
    return rows;
}

export async function listarEspecialidadesAtivas() {
    const { rows } = await consultar(
        `SELECT id_especialidade, nome FROM especialidade WHERE ativo = TRUE ORDER BY nome`
    );
    return rows.map((r) => ({ idEspecialidade: Number(r.id_especialidade), nome: r.nome }));
}

// Fecha a triagem: grava os dados coletados e as especialidades
// recomendadas. Tudo em uma transacao, para nunca ficar uma triagem
// CONCLUIDA sem recomendacoes.
export async function concluir(idTriagem, { dados, alerta, resumo, origem, recomendacoes, foraDoApp, mensagemFinal }) {
    await transacao(async (cliente) => {
        await cliente.query(
            `UPDATE pre_triagem
                SET status = 'CONCLUIDA', sintomas = $2, duracao = $3, intensidade = $4,
                    informacoes_complementares = $5, nivel_alerta = $6, resumo = $7, origem = $8,
                    especialidade_fora_app = $9, motivo_fora_app = $10
              WHERE id_pre_triagem = $1`,
            [idTriagem, dados.sintomas, dados.duracao, dados.intensidade,
                dados.complementares, alerta, resumo, origem,
                foraDoApp?.nome ?? null, foraDoApp?.motivo ?? null]
        );
        for (let i = 0; i < recomendacoes.length; i += 1) {
            await cliente.query(
                `INSERT INTO triagem_especialidade (id_pre_triagem, id_especialidade, ordem, motivo)
                 VALUES ($1, $2, $3, $4)
                 ON CONFLICT DO NOTHING`,
                [idTriagem, recomendacoes[i].idEspecialidade, i + 1, recomendacoes[i].motivo]
            );
        }
        await cliente.query(
            `INSERT INTO mensagem_triagem (id_pre_triagem, papel, texto) VALUES ($1, 'ASSISTENTE', $2)`,
            [idTriagem, mensagemFinal]
        );
    });
}

export async function listarEspecialidadesDaTriagem(idTriagem) {
    const { rows } = await consultar(
        `SELECT te.id_especialidade, e.nome, te.ordem, te.motivo
           FROM triagem_especialidade te
           JOIN especialidade e ON e.id_especialidade = te.id_especialidade
          WHERE te.id_pre_triagem = $1
          ORDER BY te.ordem`,
        [idTriagem]
    );
    return rows;
}

// Historico do paciente, da mais recente para a mais antiga. As
// especialidades vem agrupadas em um array para evitar uma consulta por
// triagem.
export async function listarDoPaciente(idPaciente) {
    const { rows } = await consultar(
        `SELECT t.id_pre_triagem, t.status, t.resumo, t.nivel_alerta, t.criado_em,
                COALESCE(
                    (SELECT json_agg(json_build_object('idEspecialidade', e.id_especialidade, 'nome', e.nome)
                                     ORDER BY te.ordem)
                       FROM triagem_especialidade te
                       JOIN especialidade e ON e.id_especialidade = te.id_especialidade
                      WHERE te.id_pre_triagem = t.id_pre_triagem),
                    '[]'::json
                ) AS especialidades
           FROM pre_triagem t
          WHERE t.id_paciente = $1
          ORDER BY t.criado_em DESC
          LIMIT 50`,
        [idPaciente]
    );
    return rows;
}

export async function dataNascimentoDoPaciente(idPaciente) {
    const { rows } = await consultar(
        `SELECT TO_CHAR(data_nascimento, 'YYYY-MM-DD') AS data_nascimento
           FROM paciente WHERE id_paciente = $1`,
        [idPaciente]
    );
    return rows[0]?.data_nascimento ?? null;
}
