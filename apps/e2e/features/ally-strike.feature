Feature: An ally's attack guide without a foe's numbers
  The player who runs an ally reads how many dice to roll whatever the GM shows of the foes, and the phone never tells
  whether a hidden one is there.

  Background:
    Given "Gwen" runs a room "Cinderford" with the sample allied rules
    And "Ana" plays "Mira"
    And a session "The bridge" is running
    And the ally "Kind Rats" that "Mira" runs is acting in a fight

  Scenario: The dice are the same with no foe, a hidden one and one shown as a bar
    When "Ana" opens the ally's guide on her phone
    Then "Ana" reads 5 "Bite dice" to roll, and nothing of a target
    And "Ana" keeps what the guide says
    When a "hidden" foe "Grim Rats" joins the fight
    And "Ana" opens the ally's guide on her phone
    Then the guide of "Ana" says the same as before
    And "Ana" never sees "Grim Rats"
    When the foe "Grim Rats" is shown as "bar"
    And "Ana" opens the ally's guide on her phone
    And "Ana" sees "Grim Rats"
    Then the guide of "Ana" says the same as before
    When "Ana" strikes with the "Sling"
    Then "Ana" reads 4 "Bite dice" to roll, and nothing of a target

  Scenario: Dice that depend on the target wait for one
    When a "bar" foe "Grim Rats" joins the fight
    And "Ana" opens the ally's guide on her phone
    And "Ana" picks the "Mobbing" strike
    Then "Ana" reads no dice to roll

  Scenario: Without a GM nothing is hidden, so the guide says nobody is there
    When the GM ends the running session
    And the room goes on without a GM
    And a session "After dark" is running
    And "Ana" opens the ally's guide on her phone
    Then "Ana" reads 5 "Bite dice" to roll, and that there is no one to strike

  Scenario: A foe hidden before the room went on without a GM can be struck there
    When a "hidden" foe "Grim Rats" joins the fight
    And the GM ends the running session
    And the room goes on without a GM
    And a session "After dark" is running
    And "Ana" opens the ally's guide on her phone
    Then "Ana" reads 5 "Bite dice" against the "Guard" of "Grim Rats"

  Scenario: A foe shown in full gives the whole guide, as before
    When a "full" foe "Grim Rats" joins the fight
    And "Ana" opens the ally's guide on her phone
    Then "Ana" reads 5 "Bite dice" against the "Guard" of "Grim Rats"

  Scenario: The GM's own guide shows no dice while there is no one to strike
    When "Gwen" opens the table on her tablet
    Then "Gwen" opens the guide of "Kind Rats" with no dice to roll
