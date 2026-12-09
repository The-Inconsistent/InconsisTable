-- The codex entry a creature was fielded from (house decision #231). Deleting the entry leaves the creature, from
-- nothing.
ALTER TABLE actor ADD COLUMN codex_entry_id uuid REFERENCES codex_entry(id) ON DELETE SET NULL;
CREATE INDEX actor_codex_entry_id_index ON actor (codex_entry_id) WHERE codex_entry_id IS NOT NULL;
