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

  Scenario: Who is here waits behind one tap, and stays open while the party moves on
    Given a dozen people are always at "Mill"
    When "Gwen" goes to the place "Gate"
    Then "Gwen" finds HERE NOW closed, with 1 here
    When "Gwen" opens HERE NOW
    Then "Gwen" sees "Gruzbag" here
    And "Gwen" finds HERE NOW beside the page, over nothing of it
    When "Gwen" goes to the place "Mill"
    Then "Gwen" finds HERE NOW beside the page, over nothing of it
    When "Gwen" goes to the place "Gate"
    And "Gwen" closes HERE NOW with Escape
    Then "Gwen" finds HERE NOW closed, with 1 here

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

  Scenario: A new place gets a line of text, which the phones read once it is shown
    When "Gwen" writes "Rust, heat, a deck slick with fuel." as what they see
    Then the place "Mill" reads "Rust, heat, a deck slick with fuel."
    And "Ana" never sees "Rust, heat, a deck slick with fuel."
    When "Gwen" shows "Mill"
    And "Ana" opens her notebook
    And "Ana" looks at where the party is
    Then "Ana" sees "Rust, heat, a deck slick with fuel."

  Scenario: The fight takes the creatures of the place and of the scene played there
    Given a session "One" is running
    And the scene "Ambush on the steps" happens at "Mill"
    And an Ember Wisp waits in the scene "Ambush on the steps"
    When "Gwen" makes the creature "Old Ash" here with the stat block "Ember Wisp"
    And "Gwen" begins the scene "Ambush on the steps" from here
    Then "Gwen" plays "Ambush on the steps" on the page
    And "Gwen" sees "Also here, for Ambush on the steps:"
    When "Gwen" starts the fight of the scene
    Then "Gwen" sees the layer "Fight"
    And 2 creatures are in the fight, one of them "Old Ash"

  Scenario: A fight with somebody else starts where creatures are prepared
    Given a session "One" is running
    When "Gwen" makes the creature "Old Ash" here with the stat block "Ember Wisp"
    And "Gwen" starts a fight with nobody from here
    Then "Gwen" sees the layer "Fight"
    And the fight is empty
