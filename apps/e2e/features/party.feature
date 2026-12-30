Feature: The party
  The Party tab shows each character as a card. Whoever runs the table reads who still carries a Condition without
  opening one. In the sample words rules only the GM side sees "marked"; it is written in Vietnamese alone.

  Scenario: The GM reads a character's Conditions on its card, and the other seats see nothing new
    Given "Gwen" runs a room "Ashfall" with the sample words rules
    And "Ana" plays "Mira"
    And "Ben" plays "Orrin"
    And the sample words pack is attached to the room
    And "Mira" is a finished character
    And "Mira" carries the Condition "staggered"
    And "Gwen" opens the table on her tablet
    And "Ana" opens the table on her phone
    And the TV joins the table
    When "Gwen" opens the Party tab
    Then "Gwen" reads "Staggered" on the card of "Mira"
    And "Gwen" reads no Condition on the card of "Orrin"
    Given "Mira" carries the Condition "marked"
    When "Gwen" reads the Party tab in "vi"
    Then "Gwen" reads "Bị đánh dấu, Staggered" on the card of "Mira"
    And "Ana" sees "Staggered"
    And "Ana" never sees "đánh dấu"
    And "the TV" never sees "Staggered"
    And "the TV" never sees "đánh dấu"
    Given "Mira" no longer carries the Condition "staggered"
    Then "Gwen" reads "Bị đánh dấu" on the card of "Mira"

  Scenario: Without a GM, a player who runs the table reads on a card what its drawer lists
    Given "Olga" runs a room "Hearth" with the sample words rules
    And "Ana" plays "Mira"
    And the sample words pack is attached to the room
    And "Mira" is a finished character
    And "Mira" carries the Condition "staggered"
    And "Mira" carries the Condition "marked"
    And the room goes on without a GM
    And "Olga" opens the table on her phone
    When "Olga" opens the Party tab of the running table
    Then "Olga" reads "Staggered" on the card of "Mira"
    When "Olga" opens the card of "Mira"
    Then "Olga" reads "Staggered" in the drawer of "Mira"
    And "Olga" never sees "đánh dấu"
