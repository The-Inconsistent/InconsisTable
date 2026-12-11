Feature: Safety at the table
  A player can touch the X-Card from a phone. The GM and the TV are told, nobody is told who touched it, and the other
  players are not interrupted.

  Background:
    Given "Gwen" runs a room "Ashfall"
    And "Ana" plays "Mira"
    And "Ben" plays "Orrin"
    And "Gwen" opens the table on her tablet
    And "Ana" opens the table on her phone
    And "Ben" opens the table on his phone
    And the TV joins the table

  Scenario: A player touches the X-Card
    When "Ana" touches the X-Card
    Then "Ana" is told that the table has been told
    And "Gwen" is shown the X-Card
    And "the TV" is shown the X-Card
    And "Gwen" is not told who touched it
    And "Ben" is not shown the X-Card
    And "Ana" is not shown the X-Card

  Scenario: The GM puts the X-Card away
    When "Ana" touches the X-Card
    Then "Gwen" is shown the X-Card
    When "Gwen" puts the X-Card away
    Then "Gwen" is not shown the X-Card
    And "Ben" is not shown the X-Card
