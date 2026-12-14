-- XP given to one character (house decision #233, issue #326): one row per award, with the GM's optional reason, dated
-- to the open session, else the last one (as purchases are, #64). A session's sum of them is worked out, never stored
-- (#120). An award outlives a deleted session (its session goes null) and goes with its character.
CREATE TABLE xp_award (
	id uuid PRIMARY KEY DEFAULT uuidv7(),
	campaign_id uuid NOT NULL REFERENCES campaign (id) ON DELETE CASCADE,
	actor_id uuid NOT NULL REFERENCES actor (id) ON DELETE CASCADE,
	amount int NOT NULL CHECK (amount > 0),
	reason text,
	session_id uuid REFERENCES session (id) ON DELETE SET NULL,
	created_at timestamp with time zone NOT NULL DEFAULT now()
);
CREATE INDEX xp_award_campaign_actor_index ON xp_award (campaign_id, actor_id);
CREATE INDEX xp_award_session_index ON xp_award (session_id) WHERE session_id IS NOT NULL;
