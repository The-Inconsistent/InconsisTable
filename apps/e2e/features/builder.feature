Feature: The character builder
  A player builds the character they hold: the table runs the creation and writes the values. A seat that does not hold
  the character may look at the form, but the table refuses what it sends.

  Scenario: A player builds their character
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And the room has the sample pack
    And "Ana" plays "Mira"
    When "Ana" opens the builder for her character
    And "Ana" builds a "Reedfolk" "Wayfinder" with Might 12, Grace 9, Grit 15, named "Lyra" at level 3
    Then "Ana" is back at the table on the sheet of "Lyra"
    And the server holds "Ana" as "Lyra" with 16 Health at most

  Scenario: Another player cannot build it
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And the room has the sample pack
    And "Ana" plays "Mira"
    And "Ben" plays "Bram"
    When "Ben" opens the builder for the character of "Ana"
    And "Ben" builds a "Reedfolk" "Wayfinder" with Might 12, Grace 9, Grit 15, named "Lyra" at level 3
    Then "Ben" is refused with "Not your character"
    And the server still holds "Ana" as "Mira"
