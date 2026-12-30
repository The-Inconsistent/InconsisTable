-- Going somewhere leaves the scene being played waiting, and beginning a scene takes the party to its place in the same
-- step (house decision #250). What taking either back needs: the scene an arrival left waiting, and the arrival a begin
-- made. Rows written before have neither.
ALTER TABLE area_visit ADD COLUMN left_id uuid REFERENCES codex_entry (id) ON DELETE SET NULL;
CREATE INDEX area_visit_left ON area_visit (left_id) WHERE left_id IS NOT NULL;
ALTER TABLE scene_begin ADD COLUMN visit_id uuid REFERENCES area_visit (id) ON DELETE SET NULL;
CREATE INDEX scene_begin_visit ON scene_begin (visit_id) WHERE visit_id IS NOT NULL;
