-- ============================================================
-- Premis anuals: votació secreta
--
-- * Des de l'app ningú pot veure cap resultat, ni quan es tanca:
--   cadascú només veu les seves respostes.
-- * Els guanyadors es descobreixen a la presentació, que es genera
--   amb `npm run premis` sense ensenyar-los pel camí.
-- * Totes les preguntes són obligatòries. Només és opcional el
--   comentari de per què has votat algú, que surt sense el teu nom.
-- * La votació es tanca sola quan tots els jugadors amb compte han
--   enviat les respostes. Per tancar-la abans:
--     UPDATE premis_editions SET closed_at = NOW() WHERE year = 2026;
--
-- Es pot executar més d'un cop sense perdre vots.
-- ============================================================

CREATE TABLE IF NOT EXISTS premis_editions (
  year       INT PRIMARY KEY,
  closed_at  TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- kind: person = votar un jugador · text = una resposta ·
--       photo / video = fitxer i per què · list = tantes com vulguin
CREATE TABLE IF NOT EXISTS premis_questions (
  year     INT  NOT NULL REFERENCES premis_editions(year) ON DELETE CASCADE,
  id       TEXT NOT NULL,
  position INT  NOT NULL,
  section  TEXT NOT NULL CHECK (section IN ('any', 'historica', 'millor', 'futur')),
  kind     TEXT NOT NULL CHECK (kind IN ('person', 'text', 'photo', 'video', 'list')),
  title    TEXT NOT NULL,
  emoji    TEXT NOT NULL,
  PRIMARY KEY (year, id)
);

CREATE TABLE IF NOT EXISTS premis_ballots (
  year         INT  NOT NULL REFERENCES premis_editions(year) ON DELETE CASCADE,
  voter_id     UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  submitted_at TIMESTAMPTZ,
  PRIMARY KEY (year, voter_id)
);

CREATE TABLE IF NOT EXISTS premis_votes (
  year         INT  NOT NULL,
  question_id  TEXT NOT NULL,
  voter_id     UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  candidate_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  PRIMARY KEY (year, question_id, voter_id),
  FOREIGN KEY (year, question_id) REFERENCES premis_questions(year, id) ON DELETE CASCADE
);
-- La primera versió no deixava votar-se a un mateix; ara sí.
ALTER TABLE premis_votes DROP CONSTRAINT IF EXISTS premis_votes_check;

-- Per què l'has votat (opcional).
ALTER TABLE premis_votes ADD COLUMN IF NOT EXISTS comment TEXT NOT NULL DEFAULT ''
  CHECK (char_length(comment) <= 500);

CREATE TABLE IF NOT EXISTS premis_answers (
  year        INT  NOT NULL,
  question_id TEXT NOT NULL,
  voter_id    UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  position    INT  NOT NULL,
  body        TEXT NOT NULL DEFAULT '' CHECK (char_length(body) <= 500),
  media_path  TEXT,
  PRIMARY KEY (year, question_id, voter_id, position),
  FOREIGN KEY (year, question_id) REFERENCES premis_questions(year, id) ON DELETE CASCADE
);

-- El fitxer pesa massa per pujar-lo i s'envia al Martí per WhatsApp.
ALTER TABLE premis_answers ADD COLUMN IF NOT EXISTS by_whatsapp BOOLEAN NOT NULL DEFAULT FALSE;

-- Accés directe bloquejat, excepte llegir les preguntes.
ALTER TABLE premis_editions  ENABLE ROW LEVEL SECURITY;
ALTER TABLE premis_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE premis_ballots   ENABLE ROW LEVEL SECURITY;
ALTER TABLE premis_votes     ENABLE ROW LEVEL SECURITY;
ALTER TABLE premis_answers   ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON premis_editions, premis_questions, premis_ballots, premis_votes, premis_answers
  FROM anon, authenticated;
GRANT SELECT ON premis_questions TO authenticated;

DROP POLICY IF EXISTS "Authenticated users can read premis_questions" ON premis_questions;
CREATE POLICY "Authenticated users can read premis_questions"
  ON premis_questions FOR SELECT USING (auth.role() = 'authenticated');

-- ── Funcions ────────────────────────────────────────────────

-- Estat: tancada o no, i qui ha enviat els vots.
CREATE OR REPLACE FUNCTION premis_status(p_year INT)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'closed', e.closed_at IS NOT NULL,
    'voters', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', p.id, 'name', p.name,
               'submitted', b.submitted_at IS NOT NULL) ORDER BY p.name)
      FROM players p
      LEFT JOIN premis_ballots b ON b.voter_id = p.id AND b.year = p_year
      WHERE p.user_id IS NOT NULL), '[]'::jsonb))
  FROM premis_editions e
  WHERE e.year = p_year;
$$;

-- El que ha respost l'usuari connectat.
CREATE OR REPLACE FUNCTION premis_my_ballot(p_year INT)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'votes', COALESCE((
      SELECT jsonb_object_agg(v.question_id, v.candidate_id)
      FROM premis_votes v WHERE v.year = p_year AND v.voter_id = p.id), '{}'::jsonb),
    'comments', COALESCE((
      SELECT jsonb_object_agg(v.question_id, v.comment)
      FROM premis_votes v
      WHERE v.year = p_year AND v.voter_id = p.id AND v.comment <> ''), '{}'::jsonb),
    'answers', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'question_id', a.question_id, 'body', a.body, 'media_path', a.media_path,
               'by_whatsapp', a.by_whatsapp)
             ORDER BY a.question_id, a.position)
      FROM premis_answers a WHERE a.year = p_year AND a.voter_id = p.id), '[]'::jsonb))
  FROM players p
  WHERE p.user_id = auth.uid();
$$;

-- Comprova que es pot votar i retorna el jugador connectat.
-- El bloqueig evita que entri un vot mentre s'està tancant.
CREATE OR REPLACE FUNCTION premis_begin_write(p_year INT)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  me     UUID;
  closed TIMESTAMPTZ;
BEGIN
  SELECT id INTO me FROM players WHERE user_id = auth.uid();
  IF me IS NULL THEN
    RAISE EXCEPTION 'No ets un jugador del Clun';
  END IF;

  SELECT closed_at INTO closed FROM premis_editions WHERE year = p_year FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aquesta votació no existeix';
  END IF;
  IF closed IS NOT NULL THEN
    RAISE EXCEPTION 'La votació ja està tancada';
  END IF;

  INSERT INTO premis_ballots (year, voter_id) VALUES (p_year, me)
  ON CONFLICT DO NOTHING;
  RETURN me;
END;
$$;

CREATE OR REPLACE FUNCTION premis_save_vote(p_year INT, p_question TEXT, p_candidate UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  me UUID := premis_begin_write(p_year);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM premis_questions
                 WHERE year = p_year AND id = p_question AND kind = 'person') THEN
    RAISE EXCEPTION 'Pregunta no vàlida';
  END IF;

  INSERT INTO premis_votes (year, question_id, voter_id, candidate_id)
  VALUES (p_year, p_question, me, p_candidate)
  ON CONFLICT (year, question_id, voter_id) DO UPDATE SET candidate_id = EXCLUDED.candidate_id;
END;
$$;

-- Desa o esborra el comentari d'un vot ja fet.
CREATE OR REPLACE FUNCTION premis_save_comment(p_year INT, p_question TEXT, p_comment TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  me UUID := premis_begin_write(p_year);
BEGIN
  UPDATE premis_votes SET comment = btrim(COALESCE(p_comment, ''))
  WHERE year = p_year AND question_id = p_question AND voter_id = me;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Primer has de votar algú';
  END IF;
END;
$$;

-- Ha contestat del tot aquesta pregunta? Foto i vídeo volen perquè i
-- fitxer (pujat, o enviat al Martí per WhatsApp si pesa massa).
CREATE OR REPLACE FUNCTION premis_answered(p_year INT, p_question TEXT, p_kind TEXT, p_voter UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE WHEN p_kind = 'person' THEN
    EXISTS (SELECT 1 FROM premis_votes
            WHERE year = p_year AND question_id = p_question AND voter_id = p_voter)
  ELSE
    EXISTS (SELECT 1 FROM premis_answers
            WHERE year = p_year AND question_id = p_question AND voter_id = p_voter
              AND body <> '' AND (p_kind NOT IN ('photo', 'video') OR media_path IS NOT NULL OR by_whatsapp))
  END;
$$;

-- Substitueix totes les respostes d'una pregunta oberta.
-- p_items: [{"body": "...", "media_path": "2026/<uid>/fitxer.jpg"}]
CREATE OR REPLACE FUNCTION premis_save_answers(p_year INT, p_question TEXT, p_items JSONB)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  me     UUID := premis_begin_write(p_year);
  q_kind TEXT;
BEGIN
  SELECT kind INTO q_kind FROM premis_questions WHERE year = p_year AND id = p_question;
  IF q_kind IS NULL OR q_kind = 'person' THEN
    RAISE EXCEPTION 'Pregunta no vàlida';
  END IF;
  IF jsonb_array_length(p_items) > (CASE WHEN q_kind = 'list' THEN 50 ELSE 1 END) THEN
    RAISE EXCEPTION 'Massa respostes';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_items) i
    WHERE i->>'media_path' IS NOT NULL
      AND (q_kind NOT IN ('photo', 'video')
           OR NOT starts_with(i->>'media_path', p_year || '/' || auth.uid() || '/'))
  ) THEN
    RAISE EXCEPTION 'Fitxer no vàlid';
  END IF;

  DELETE FROM premis_answers
  WHERE year = p_year AND question_id = p_question AND voter_id = me;

  INSERT INTO premis_answers (year, question_id, voter_id, position, body, media_path, by_whatsapp)
  SELECT p_year, p_question, me, i.ord, btrim(COALESCE(i.item->>'body', '')), i.item->>'media_path',
         q_kind IN ('photo', 'video') AND i.item->>'media_path' IS NULL
           AND COALESCE((i.item->>'by_whatsapp')::BOOLEAN, FALSE)
  FROM jsonb_array_elements(p_items) WITH ORDINALITY AS i(item, ord)
  WHERE btrim(COALESCE(i.item->>'body', '')) <> '' OR i.item->>'media_path' IS NOT NULL
     OR COALESCE((i.item->>'by_whatsapp')::BOOLEAN, FALSE);

  IF NOT premis_answered(p_year, p_question, q_kind, me)
     AND EXISTS (SELECT 1 FROM premis_ballots
                 WHERE year = p_year AND voter_id = me AND submitted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Ja has enviat els vots: aquesta resposta no pot quedar a mitges';
  END IF;
END;
$$;

-- Envia els vots. Si és l'últim que faltava, tanca la votació.
CREATE OR REPLACE FUNCTION premis_submit(p_year INT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  me UUID := premis_begin_write(p_year);
BEGIN
  IF EXISTS (
    SELECT 1 FROM premis_questions q
    WHERE q.year = p_year AND NOT premis_answered(p_year, q.id, q.kind, me)
  ) THEN
    RAISE EXCEPTION 'Encara et falten preguntes per contestar';
  END IF;

  UPDATE premis_ballots SET submitted_at = NOW()
  WHERE year = p_year AND voter_id = me AND submitted_at IS NULL;

  IF NOT EXISTS (
    SELECT 1 FROM players p
    WHERE p.user_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM premis_ballots b
                      WHERE b.year = p_year AND b.voter_id = p.id AND b.submitted_at IS NOT NULL)
  ) THEN
    UPDATE premis_editions SET closed_at = NOW() WHERE year = p_year;
  END IF;
END;
$$;

-- Resultats per generar la presentació. L'app no hi té accés: només
-- la clau de servei. NULL mentre la votació és oberta. Només compten
-- els vots enviats (si es tanca a mà, els esborranys queden fora).
CREATE OR REPLACE FUNCTION premis_results(p_year INT)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'voters', (SELECT COUNT(*) FROM premis_ballots
               WHERE year = p_year AND submitted_at IS NOT NULL),
    'questions', (SELECT jsonb_agg(jsonb_build_object(
                    'id', q.id, 'section', q.section, 'kind', q.kind,
                    'title', q.title, 'emoji', q.emoji) ORDER BY q.position)
                  FROM premis_questions q WHERE q.year = p_year),
    'votes', COALESCE((
      SELECT jsonb_agg(t) FROM (
        SELECT v.question_id, p.name, COUNT(*)::INT AS votes
        FROM premis_votes v
        JOIN premis_ballots b ON b.year = v.year AND b.voter_id = v.voter_id
                             AND b.submitted_at IS NOT NULL
        JOIN players p ON p.id = v.candidate_id
        WHERE v.year = p_year
        GROUP BY v.question_id, p.name
        ORDER BY v.question_id, COUNT(*) DESC, p.name
      ) t), '[]'::jsonb),
    -- Sense votant i en ordre aleatori: no es pot saber qui ho ha escrit.
    'comments', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'question_id', v.question_id, 'name', p.name, 'body', v.comment)
             ORDER BY random())
      FROM premis_votes v
      JOIN premis_ballots b ON b.year = v.year AND b.voter_id = v.voter_id
                           AND b.submitted_at IS NOT NULL
      JOIN players p ON p.id = v.candidate_id
      WHERE v.year = p_year AND v.comment <> ''), '[]'::jsonb),
    'answers', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'question_id', a.question_id, 'author', p.name,
               'body', a.body, 'media_path', a.media_path,
               'by_whatsapp', a.by_whatsapp)
             ORDER BY a.question_id, p.name, a.position)
      FROM premis_answers a
      JOIN premis_ballots b ON b.year = a.year AND b.voter_id = a.voter_id
                           AND b.submitted_at IS NOT NULL
      JOIN players p ON p.id = a.voter_id
      WHERE a.year = p_year), '[]'::jsonb))
  FROM premis_editions e
  WHERE e.year = p_year AND e.closed_at IS NOT NULL;
$$;

-- Per a les polítiques dels fitxers: està tancada l'edició del fitxer?
CREATE OR REPLACE FUNCTION premis_file_closed(p_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM premis_editions
                 WHERE year::TEXT = split_part(p_name, '/', 1) AND closed_at IS NOT NULL);
$$;

REVOKE ALL ON FUNCTION premis_begin_write(INT)               FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION premis_status(INT)                    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION premis_my_ballot(INT)                 FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION premis_save_vote(INT, TEXT, UUID)     FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION premis_save_comment(INT, TEXT, TEXT)  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION premis_save_answers(INT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION premis_submit(INT)                    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION premis_answered(INT, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION premis_results(INT)                   FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION premis_file_closed(TEXT)              FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION premis_status(INT)                    TO authenticated;
GRANT EXECUTE ON FUNCTION premis_my_ballot(INT)                 TO authenticated;
GRANT EXECUTE ON FUNCTION premis_save_vote(INT, TEXT, UUID)     TO authenticated;
GRANT EXECUTE ON FUNCTION premis_save_comment(INT, TEXT, TEXT)  TO authenticated;
GRANT EXECUTE ON FUNCTION premis_save_answers(INT, TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION premis_submit(INT)                    TO authenticated;
GRANT EXECUTE ON FUNCTION premis_results(INT)                   TO service_role;
GRANT EXECUTE ON FUNCTION premis_file_closed(TEXT)              TO authenticated;

-- ── Fotos i vídeos (màxim 50 MB per fitxer) ─────────────────
-- Ruta: <any>/<id d'usuari>/<fitxer>

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('premis', 'premis', FALSE, 52428800, ARRAY['image/*', 'video/*'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "premis: llegir" ON storage.objects;
CREATE POLICY "premis: llegir" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'premis' AND split_part(name, '/', 2) = auth.uid()::TEXT);

DROP POLICY IF EXISTS "premis: pujar" ON storage.objects;
CREATE POLICY "premis: pujar" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'premis'
              AND split_part(name, '/', 2) = auth.uid()::TEXT AND NOT premis_file_closed(name));

DROP POLICY IF EXISTS "premis: esborrar" ON storage.objects;
CREATE POLICY "premis: esborrar" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'premis'
         AND split_part(name, '/', 2) = auth.uid()::TEXT AND NOT premis_file_closed(name));

-- ── Edició 2026 ─────────────────────────────────────────────
-- L'any que ve: copia aquest bloc, canvia l'any i les 5 històriques.

INSERT INTO premis_editions (year) VALUES (2026) ON CONFLICT DO NOTHING;

-- Pregunta retirada amb la votació ja oberta.
DELETE FROM premis_questions WHERE year = 2026 AND id = 'pla';

INSERT INTO premis_questions (year, position, id, section, kind, emoji, title) VALUES
  (2026,  1, 'correa',       'any',       'person', '🐕', 'Qui ha sigut el més correa de l''any?'),
  (2026,  2, 'pajero',       'any',       'person', '🫣', 'Qui ha sigut el més pajero de l''any?'),
  (2026,  3, 'autista',      'any',       'person', '🧩', 'Qui ha sigut el més autista de l''any?'),
  (2026,  4, 'guarro',       'any',       'person', '🐷', 'Qui ha sigut el més guarro de l''any?'),
  (2026,  5, 'borratxo',     'any',       'person', '🍺', 'Qui ha sigut el més borratxo de l''any?'),
  (2026,  6, 'real',         'any',       'person', '💯', 'Qui ha sigut el més real de l''any?'),
  (2026,  7, 'gay',          'any',       'person', '🏳️‍🌈', 'Qui ha sigut el més gay de l''any?'),
  (2026,  8, 'impuntual',    'any',       'person', '⏰', 'Qui ha sigut el més impuntual de l''any?'),
  (2026,  9, 'gracios',      'any',       'person', '😂', 'Qui ha sigut el més graciós de l''any?'),
  (2026, 10, 'epic',         'any',       'person', '🎬', 'Qui ha sigut el més èpic de l''any?'),
  (2026, 11, 'canviat',      'any',       'person', '🔄', 'Qui ha sigut el que més ha canviat de l''any?'),
  (2026, 12, 'resta',        'any',       'person', '🤝', 'Qui ha sigut el que més ha fet per la resta de l''any?'),
  (2026, 13, 'pupes',        'any',       'person', '🤕', 'Qui ha sigut el més pupes de l''any?'),
  (2026, 14, 'jocs',         'any',       'person', '🎲', 'Qui ha sigut el millor jugador de jocs de taula de l''any?'),
  (2026, 15, 'mmcc',         'any',       'person', '👑', 'Qui ha sigut el MMCC (Millor Membre de Catán Clun) de l''any?'),
  (2026, 16, 'musica',       'historica', 'person', '🎧', 'Qui té el pitjor gust musical?'),
  (2026, 17, 'rata',         'historica', 'person', '🐀', 'Qui és el més rata?'),
  (2026, 18, 'enfada',       'historica', 'person', '😡', 'Qui s''enfada més quan perd?'),
  (2026, 19, 'casarse',      'historica', 'person', '💍', 'Qui serà el primer a casar-se?'),
  (2026, 20, 'zombi',        'historica', 'person', '🧟', 'Qui seria el primer a morir en un apocalipsi zombi?'),
  (2026, 21, 'foto',         'millor',    'photo',  '📸', 'Quina és la millor foto de l''any i per què?'),
  (2026, 22, 'video',        'millor',    'video',  '🎥', 'Quin és el millor vídeo de l''any i per què?'),
  (2026, 23, 'broma',        'millor',    'text',   '🤡', 'Quina ha sigut la millor broma de l''any?'),
  (2026, 24, 'cagada',       'millor',    'text',   '💩', 'Quina ha sigut la cagada de l''any?'),
  (2026, 25, 'excusa',       'millor',    'text',   '🙄', 'Quina ha sigut la pitjor excusa de l''any?'),
  (2026, 26, 'prediccions',  'futur',     'list',   '🔮', 'Quines són les teves prediccions per al grup el 2027?'),
  (2026, 27, 'viatges',      'futur',     'list',   '✈️', 'Quin vols que sigui el destí del viatge Catán Clun 2027?'),
  (2026, 28, 'plans',        'futur',     'list',   '📋', 'Quins plans hem de fer el 2027?')
ON CONFLICT (year, id) DO UPDATE
  SET position = EXCLUDED.position, section = EXCLUDED.section, kind = EXCLUDED.kind,
      emoji = EXCLUDED.emoji, title = EXCLUDED.title;
