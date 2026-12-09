-- Who runs an ally (house decision #230): the character whose player runs it, null when the GM does. Only an ally has
-- one; deleting that character hands the ally back to the GM.
ALTER TABLE combatant ADD COLUMN controller_actor_id uuid NULL REFERENCES actor (id) ON DELETE SET NULL;
