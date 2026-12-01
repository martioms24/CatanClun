-- ============================================================
-- Amic invisible
-- El sorteig es fa dins la base de dades i ningú (ni des de l'app
-- ni amb la clau anon) pot llegir la taula directament: cadascú
-- només pot consultar a qui li ha tocat a ell mateix.
-- ============================================================

CREATE TABLE IF NOT EXISTS secret_santa (
  edition     TEXT        NOT NULL,
  giver_id    UUID        NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  receiver_id UUID        NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  revealed_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (edition, giver_id),
  UNIQUE (edition, receiver_id),
  CHECK (giver_id <> receiver_id)
);

-- RLS activat i sense cap política: accés directe bloquejat.
ALTER TABLE secret_santa ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON secret_santa FROM anon, authenticated;

-- Sorteig: barreja aleatòria de tots els jugadors amb compte i
-- cadascú regala al següent (cicle únic: ningú es regala a si mateix
-- i no hi ha parelles que es regalin mútuament). Només es fa un cop
-- per edició.
CREATE OR REPLACE FUNCTION secret_santa_draw(p_edition TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  ids UUID[];
  n   INT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('secret_santa:' || p_edition));

  IF EXISTS (SELECT 1 FROM secret_santa WHERE edition = p_edition) THEN
    RETURN;
  END IF;

  SELECT array_agg(id ORDER BY random()) INTO ids
  FROM players
  WHERE user_id IS NOT NULL;

  n := COALESCE(array_length(ids, 1), 0);
  IF n < 2 THEN
    RAISE EXCEPTION 'Calen almenys 2 participants';
  END IF;

  INSERT INTO secret_santa (edition, giver_id, receiver_id)
  SELECT p_edition, ids[i], ids[(i % n) + 1]
  FROM generate_series(1, n) AS i;
END;
$$;

-- Retorna només a qui li ha tocat a l'usuari connectat.
-- Si encara no s'ha fet el sorteig, el fa.
CREATE OR REPLACE FUNCTION secret_santa_mine(p_edition TEXT)
RETURNS TABLE (receiver_name TEXT, receiver_color TEXT, revealed_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  me UUID;
BEGIN
  SELECT p.id INTO me FROM players p WHERE p.user_id = auth.uid();
  IF me IS NULL THEN
    RETURN;
  END IF;

  PERFORM secret_santa_draw(p_edition);

  RETURN QUERY
  SELECT p.name, p.color, s.revealed_at
  FROM secret_santa s
  JOIN players p ON p.id = s.receiver_id
  WHERE s.edition = p_edition AND s.giver_id = me;
END;
$$;

-- Marca que l'usuari connectat ja ha descobert el seu amic invisible.
CREATE OR REPLACE FUNCTION secret_santa_mark_revealed(p_edition TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE secret_santa
  SET revealed_at = NOW()
  WHERE edition = p_edition
    AND revealed_at IS NULL
    AND giver_id = (SELECT id FROM players WHERE user_id = auth.uid());
END;
$$;

REVOKE ALL ON FUNCTION secret_santa_draw(TEXT)          FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION secret_santa_mine(TEXT)          FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION secret_santa_mark_revealed(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION secret_santa_mine(TEXT)          TO authenticated;
GRANT EXECUTE ON FUNCTION secret_santa_mark_revealed(TEXT) TO authenticated;
