-- Where the party has been, by place (area.enter, house decision #248): the latest row of a room is where it is now, and
-- `revealed` is what that arrival showed the table (sealed before it), which area.undoEnter seals again.
CREATE TABLE area_visit (
	id uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	campaign_id uuid NOT NULL REFERENCES campaign (id) ON DELETE CASCADE,
	location_id uuid NOT NULL REFERENCES codex_entry (id) ON DELETE CASCADE,
	revealed uuid[] NOT NULL DEFAULT '{}',
	created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX area_visit_latest ON area_visit (campaign_id, created_at DESC, id DESC);
CREATE INDEX area_visit_location ON area_visit (location_id);
