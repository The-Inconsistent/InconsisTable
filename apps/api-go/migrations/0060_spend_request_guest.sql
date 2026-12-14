-- A guest (a token seat) has no user: its spend requests carry none and are its seat's by the character it holds
-- (house decision #43).
ALTER TABLE spend_request ALTER COLUMN user_id DROP NOT NULL;
