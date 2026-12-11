Feature: The table screen
  The TV joins by a screen token and shows the table to everyone in the room.

  Scenario: The TV joins and shows the party
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And "Ana" plays "Mira"
    And a session "The sealed door" is running
    When the TV joins the table
    Then "the TV" sees "Mira"
