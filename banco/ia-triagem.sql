-- =====================================================================
-- Projeto Integrador: Saude na Palma da Mao
-- Pre-triagem com IA (chat): tabelas novas
--
-- Este script SO ACRESCENTA objetos. Nao altera nem remove nada do
-- schema existente, entao pode ser aplicado sobre o banco que ja
-- existe, inclusive o publicado no Neon. Pode ser executado mais de uma
-- vez sem erro.
--
-- Como aplicar (uma vez):
--   psql "$DATABASE_URL" -f banco/ia-triagem.sql
-- (ou cole o conteudo no SQL Editor do Neon)
--
-- Precisa da funcao fn_set_atualizado_em() do schema original.
--
-- Modelo:
--   pre_triagem            uma conversa de pre-triagem de um paciente
--   mensagem_triagem       cada mensagem da conversa (paciente e assistente)
--   triagem_especialidade  especialidades recomendadas que EXISTEM no app
--
-- Quando a especialidade mais indicada NAO existe no app (ex.:
-- Neurologia), ela fica em pre_triagem.especialidade_fora_app, porque a
-- tabela triagem_especialidade so aceita especialidades cadastradas.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tipos enumerados
-- ---------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'status_triagem') THEN
        CREATE TYPE status_triagem AS ENUM ('EM_ANDAMENTO', 'CONCLUIDA');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'nivel_alerta') THEN
        CREATE TYPE nivel_alerta AS ENUM ('BAIXO', 'ATENCAO', 'URGENTE');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'papel_mensagem') THEN
        CREATE TYPE papel_mensagem AS ENUM ('PACIENTE', 'ASSISTENTE');
    END IF;
END
$$;

-- ---------------------------------------------------------------------
-- 2. PRE_TRIAGEM
-- Os campos sintomas, duracao, intensidade e informacoes_complementares
-- ficam vazios enquanto a conversa esta EM_ANDAMENTO e sao preenchidos
-- quando ela termina (CONCLUIDA).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pre_triagem (
    id_pre_triagem             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_paciente                BIGINT         NOT NULL,
    status                     status_triagem NOT NULL DEFAULT 'EM_ANDAMENTO',
    sintomas                   TEXT,
    duracao                    VARCHAR(120),
    intensidade                VARCHAR(10),
    informacoes_complementares TEXT,
    faixa_etaria               VARCHAR(20),
    nivel_alerta               nivel_alerta,
    resumo                     TEXT,
    origem                     VARCHAR(20),
    especialidade_fora_app     VARCHAR(80),
    motivo_fora_app            VARCHAR(300),
    criado_em                  TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    atualizado_em              TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_triagem_paciente FOREIGN KEY (id_paciente) REFERENCES paciente (id_paciente),
    CONSTRAINT ck_triagem_intensidade CHECK (intensidade IS NULL OR intensidade IN ('LEVE', 'MODERADA', 'INTENSA'))
);

ALTER TABLE pre_triagem ADD COLUMN IF NOT EXISTS especialidade_fora_app VARCHAR(80);
ALTER TABLE pre_triagem ADD COLUMN IF NOT EXISTS motivo_fora_app VARCHAR(300);

COMMENT ON COLUMN pre_triagem.origem IS
    'Quem interpretou a conversa: GEMINI, ANTHROPIC ou REGRAS (plano B sem IA).';
COMMENT ON COLUMN pre_triagem.especialidade_fora_app IS
    'Especialidade indicada que ainda nao esta cadastrada no app. O paciente e orientado a procurar um clinico geral.';

DROP TRIGGER IF EXISTS tg_triagem_atualizado_em ON pre_triagem;
CREATE TRIGGER tg_triagem_atualizado_em
    BEFORE UPDATE ON pre_triagem
    FOR EACH ROW EXECUTE FUNCTION fn_set_atualizado_em();

CREATE INDEX IF NOT EXISTS ix_triagem_paciente ON pre_triagem (id_paciente, criado_em DESC);

-- ---------------------------------------------------------------------
-- 3. MENSAGEM_TRIAGEM
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mensagem_triagem (
    id_mensagem     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_pre_triagem  BIGINT         NOT NULL,
    papel           papel_mensagem NOT NULL,
    texto           TEXT           NOT NULL,
    criado_em       TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_mensagem_triagem FOREIGN KEY (id_pre_triagem) REFERENCES pre_triagem (id_pre_triagem)
);

CREATE INDEX IF NOT EXISTS ix_mensagem_triagem ON mensagem_triagem (id_pre_triagem, id_mensagem);

-- ---------------------------------------------------------------------
-- 4. TRIAGEM_ESPECIALIDADE
-- ordem 1 e a recomendacao principal.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS triagem_especialidade (
    id_pre_triagem    BIGINT   NOT NULL,
    id_especialidade  BIGINT   NOT NULL,
    ordem             SMALLINT NOT NULL,
    motivo            TEXT,
    CONSTRAINT pk_triagem_especialidade PRIMARY KEY (id_pre_triagem, id_especialidade),
    CONSTRAINT fk_triagem_esp_triagem FOREIGN KEY (id_pre_triagem) REFERENCES pre_triagem (id_pre_triagem),
    CONSTRAINT fk_triagem_esp_especialidade FOREIGN KEY (id_especialidade) REFERENCES especialidade (id_especialidade)
);

-- ---------------------------------------------------------------------
-- 5. Verificacao rapida
-- ---------------------------------------------------------------------
-- SELECT table_name FROM information_schema.tables
--  WHERE table_schema = 'public' ORDER BY table_name;
-- Esperado: as tabelas que ja existiam mais mensagem_triagem,
-- pre_triagem e triagem_especialidade.
