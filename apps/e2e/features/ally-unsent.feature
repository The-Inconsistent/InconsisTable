Feature: An ally's dice that the phone cannot count
  A mob's members are kept from the player who runs it here, so the phone shows no number rather than too few dice.

  Background:
    Given "Gwen" runs a room "Cinderford" with the sample kept rules
    And "Ana" plays "Mira"
    And a session "The bridge" is running
    And the ally "Kind Rats" that "Mira" runs is acting in a fight

  Scenario: No dice with no foe shown, nor with one shown in full
    When "Ana" opens the ally's guide on her phone
    Then "Ana" reads no "Bite dice" to roll, and that the phone cannot count "Kind Rats"'s dice
    When a "full" foe "Grim Rats" joins the fight
    And "Ana" opens the ally's guide on her phone
    Then "Ana" reads no "Bite dice" to roll, and that the phone cannot count "Kind Rats"'s dice
    And "Ana" still reads the "Guard" of "Grim Rats"

  Scenario: The GM's tablet counts them all
    When a "full" foe "Grim Rats" joins the fight
    When "Gwen" opens the table on her tablet
    Then "Gwen" opens the guide of "Kind Rats" with 5 "Bite dice"
