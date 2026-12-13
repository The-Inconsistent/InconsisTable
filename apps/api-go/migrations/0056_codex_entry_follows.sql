-- A codex entry given to a character as a follower (house decision #229): one follow per entry, any number of
-- followers per character. Deleting the character leaves the entry following nobody.
ALTER TABLE codex_entry ADD COLUMN follows_actor_id uuid REFERENCES actor(id) ON DELETE SET NULL;
CREATE INDEX codex_entry_follows_actor_id_index ON codex_entry (follows_actor_id) WHERE follows_actor_id IS NOT NULL;
