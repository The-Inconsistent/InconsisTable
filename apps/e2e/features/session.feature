Feature: The session
  The GM starts a session from the Party tab and ends it with a recap. The phones follow along, and the GM's own notes
  never reach them.

  Background:
    Given "Gwen" runs a room "Ashfall"
    And "Ana" plays "Mira"
    And "Gwen" opens the table on her tablet
    And "Ana" opens the table on her phone

  Scenario: The GM starts a session and the phone follows
    When "Gwen" starts a session titled "The sealed door" from the Party tab
    Then "Gwen" sees "Session 1 · live · The sealed door"
    And "Ana" sees "Session 1"
    And the server runs session 1 titled "The sealed door"

  Scenario: The recap of an ended session reaches a player's phone
    Given a session "The sealed door" is running
    When "Gwen" ends the session with the recap "We opened the sealed door"
    Then "Gwen" sees "Start a session"
    And "Ana" reads the recap "We opened the sealed door" in her notebook
    And the server has ended session 1 with the recap "We opened the sealed door"

  Scenario: The GM's notes on a session never reach a phone or the TV
    Given a session "The sealed door" is running
    And the notes of the session read "the twist: Orrin sold the key"
    And the TV joins the table
    When "Gwen" ends the session with the recap "We opened the sealed door"
    Then "Ana" reads the recap "We opened the sealed door" in her notebook
    And "the TV" sees "Ashfall"
    And "Ana" never sees "the twist: Orrin sold the key"
    And "the TV" never sees "the twist: Orrin sold the key"
