-- A pack a room may edit (house decision #241): the GM writes its creatures at the table, so its entries need no cite.
-- It belongs to the version, as its name does.
ALTER TABLE pack_version ADD COLUMN own boolean NOT NULL DEFAULT false;
