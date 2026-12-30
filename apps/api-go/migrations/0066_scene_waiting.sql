-- A scene begun and left half played is waiting, not done (house decision #250).
ALTER TABLE codex_entry DROP CONSTRAINT codex_entry_status_check;
ALTER TABLE codex_entry ADD CONSTRAINT codex_entry_status_check CHECK (
	(kind = 'quest' AND status IN ('open', 'done', 'failed'))
	OR (kind = 'scene' AND status IN ('planned', 'active', 'waiting', 'done', 'skipped'))
	OR (kind NOT IN ('quest', 'scene') AND status IS NULL)
);
