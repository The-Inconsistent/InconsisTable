Feature: The table screen
  The TV joins by a screen token and shows the table to everyone in the room.

  Scenario: The TV joins and shows the party
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And "Ana" plays "Mira"
    And a session "The sealed door" is running
    When the TV joins the table
    Then "the TV" sees "Mira"

  Scenario: The TV only shows, it has nothing to press or type in
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And "Ana" plays "Mira"
    And a session "The sealed door" is running
    When the TV joins the table
    Then "the TV" sees "Mira"
    And the TV has no control to press or type in

  Scenario: Revoking the screens signs the TV out
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And "Ana" plays "Mira"
    And a session "The sealed door" is running
    When the TV joins the table
    Then "the TV" sees "Mira"
    When "Gwen" revokes the table screens on her tablet
    Then the TV is dropped from the table
    And "the TV" never sees "Mira"
    And the server counts no table screens
