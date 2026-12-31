Feature: The codex and what the table is shown
  The GM holds up an entry to the whole table, hands a private handout to one reader, and whispers a line to one player.
  Each seat gets only what was meant for it.

  Background:
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And "Ana" plays "Mira"
    And "Ben" plays "Orrin"
    And a session "The sealed door" is running
    And "Gwen" opens the table on her tablet
    And "Ana" opens the table on her phone
    And "Ben" opens the table on his phone
    And the TV joins the table

  Scenario: The GM shows an entry to the table
    Given the codex holds the NPC "Lamplighter", written up as "Keeps the quay lamps lit", with the GM note "secretly a spy"
    When "Gwen" shows "Lamplighter" to the table
    Then "Ana" sees "Keeps the quay lamps lit"
    And "Ben" sees "Keeps the quay lamps lit"
    And "the TV" sees "Keeps the quay lamps lit"
    And the server is showing an entry to everyone
    And "Ana" never sees "secretly a spy"
    And "the TV" never sees "secretly a spy"

  Scenario: A private handout reaches only its reader
    Given the codex holds a handout "Letter" reading "Meet at dawn", for "Mira" alone
    When "Ana" opens her notebook
    Then "Ana" sees "For your eyes only"
    And "Ana" sees "Letter"
    When "Ben" opens his notebook
    Then "Ben" sees "Nothing in your notebook yet."
    And "Ben" never sees "Letter"
    And "Ben" never sees "Meet at dawn"
    And "the TV" never sees "Letter"
    And "the TV" never sees "Meet at dawn"

  Scenario: A whisper reaches one player only
    When "Gwen" whispers "The cellar door is unlocked." to "Mira"
    Then "Ana" sees "The cellar door is unlocked."
    And the server holds the whisper "The cellar door is unlocked." for "Mira" alone
    And "Gwen" sees "To Mira"
    And "Ben" never sees "The cellar door is unlocked."
    And "the TV" never sees "The cellar door is unlocked."

  Scenario: The GM writes up someone new, then reads the page
    When "Gwen" makes the NPC "Ferryman" in the codex, written up as "Asks no names"
    Then "Gwen" sees "Asks no names"
    And "Gwen" sees "Who sees it: GM only"
    And "Ana" never sees "Asks no names"
    When "Gwen" reveals "Ferryman" from its page
    Then "Gwen" sees "Who sees it: Crew"
