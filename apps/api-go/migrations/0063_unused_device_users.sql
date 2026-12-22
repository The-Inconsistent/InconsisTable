-- The device users nobody ever used (#163): until #162 every visit made one, crawlers' too. Unused means no trace
-- anywhere. Many of these columns have no foreign key, so each NOT EXISTS is the only guard on what it names.
DELETE FROM app_user u
WHERE u.name = 'Player'
	AND EXISTS (SELECT 1 FROM device x WHERE x.user_id = u.id)
	-- signed in
	AND NOT EXISTS (SELECT 1 FROM identity_link x WHERE x.user_id = u.id)
	AND NOT EXISTS (SELECT 1 FROM api_session x WHERE x.user_id = u.id)
	AND NOT EXISTS (SELECT 1 FROM oidc_tx x WHERE x.device_user_id = u.id)
	-- sits in a room, or is offered one
	AND NOT EXISTS (SELECT 1 FROM membership x WHERE x.user_id = u.id)
	AND NOT EXISTS (SELECT 1 FROM spend_request x WHERE x.user_id = u.id)
	AND NOT EXISTS (SELECT 1 FROM ownership_transfer x WHERE x.to_user_id = u.id)
	-- owns something
	AND NOT EXISTS (SELECT 1 FROM campaign x WHERE x.owner_user_id = u.id)
	AND NOT EXISTS (SELECT 1 FROM actor x WHERE x.owner_user_id = u.id)
	AND NOT EXISTS (SELECT 1 FROM ruleset x WHERE x.owner_user_id = u.id)
	AND NOT EXISTS (SELECT 1 FROM pack x WHERE x.owner_user_id = u.id)
	AND NOT EXISTS (SELECT 1 FROM world x WHERE x.owner_user_id = u.id)
	AND NOT EXISTS (SELECT 1 FROM game_module x WHERE x.owner_user_id = u.id)
	AND NOT EXISTS (SELECT 1 FROM library_character x WHERE x.owner_user_id = u.id)
	-- did something in a room they may have left since
	AND NOT EXISTS (SELECT 1 FROM builder_draft x WHERE x.user_id = u.id)
	AND NOT EXISTS (SELECT 1 FROM image x WHERE x.created_by = u.id)
	AND NOT EXISTS (SELECT 1 FROM session_event x WHERE x.seat_user_id = u.id)
	AND NOT EXISTS (SELECT 1 FROM test_call x WHERE x.created_by_user_id = u.id)
	AND NOT EXISTS (SELECT 1 FROM test_report x WHERE x.reported_by_user_id = u.id)
	AND NOT EXISTS (SELECT 1 FROM admin_event x WHERE x.target_user_id = u.id);
