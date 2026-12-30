-- A place holds prepared lines as a scene does (house decision #248).
ALTER TABLE codex_entry DROP CONSTRAINT codex_entry_prep_check;
ALTER TABLE codex_entry ADD CONSTRAINT codex_entry_prep_check CHECK (prep IS NULL OR kind IN ('scene', 'location'));
