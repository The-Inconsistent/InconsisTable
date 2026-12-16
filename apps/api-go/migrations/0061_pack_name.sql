-- A pack's display name (house decision #239): what screens show in place of its id. It belongs to the version, like
-- its sources. Null for a pack imported without one; ids stay the reference everywhere.
ALTER TABLE pack_version ADD COLUMN name text;
