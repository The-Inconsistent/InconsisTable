Feature: What is in the place being played
  The players walk up to someone the GM never prepared. One field in HERE NOW finds or makes anyone and anything and puts
  it in the place, and nothing of it reaches a phone until the GM shows it.

  Background:
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And the sample bestiary is attached to the room
    And "Ana" plays "Mira"
    And the codex holds the places "Coast", "Mill" in "Coast" and "Gate" in "Coast"
    And the NPC "Gruzbag" is always at "Gate"
    And the party is taken to "Mill"
    And "Gwen" opens the table on her tablet
    And "Ana" opens the table on her phone

  Scenario: Someone from another place turns up, and leaves
    When "Gwen" adds "Gruzbag" here by typing "gruz"
    Then "Gwen" sees "Also in Gate"
    When "Gwen" takes "Gruzbag" out of "Mill"
    Then "Gruzbag" is not at "Mill"
    And "Gruzbag" is at "Gate"

  Scenario: Somebody nobody prepared is made, sealed, and still there when the party comes back
    When "Gwen" makes the "NPC" "Overseer Hask" here
    And "Gwen" makes the "Handout" "Shift roster" here
    Then "Overseer Hask" is at "Mill"
    And "Shift roster" is at "Mill"
    And the party cannot read "Overseer Hask"
    When "Gwen" goes to the place "Gate"
    And "Gwen" goes to the place "Mill"
    Then "Gwen" sees "Overseer Hask" here
    And "Ana" never sees "Overseer Hask"
    When "Gwen" shows "Overseer Hask"
    Then the party can read "Overseer Hask"

  Scenario: A creature asks for its stat block, then waits for the fight
    When "Gwen" adds "Ember Wisp" here by typing "wisp"
    And "Gwen" adds "Ember Wisp" here by typing "wisp"
    Then "Gwen" sees the creature "Ember Wisp ×2" here
    When "Gwen" makes the creature "Old Ash" here with the stat block "Ember Wisp"
    Then "Gwen" sees the creature "Old Ash ×1" here
    When "Gwen" takes the creature "Old Ash" out of "Mill"
    Then "Gwen" no longer sees "Old Ash ×1"
    And "Gwen" sees the creature "Ember Wisp ×2" here

  Scenario: A co-GM who only runs the fights reads the place and adds nothing
    Given "Cole" is a co-GM who only runs the fights
    When "Gwen" shows "Mill"
    And "Cole" opens the table on his tablet
    Then "Cole" sees "Mill" here
    And "Cole" is offered nothing to add here
