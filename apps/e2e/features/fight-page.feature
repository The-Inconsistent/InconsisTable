Feature: The GM's fight page
  Every number and word the GM taps in a fight answers, whatever turn order the game has.

  Scenario: The GM reads what a condition does
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And "Ana" plays "Mira"
    And "Ben" plays "Orrin"
    And a session "The sealed door" is running
    And a fight is running between "Mira", "Orrin" and the hidden "Ember Wisp"
    And "Ember Wisp" is "dazed"
    And "Gwen" opens the table on her tablet
    When "Gwen" taps what "Dazed" means in the fight
    Then "Gwen" sees "Your footing is gone for a moment: Grace counts 2 lower until the round ends."

  Scenario: The GM looks back at what happened in the fight
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And "Ana" plays "Mira"
    And "Ben" plays "Orrin"
    And a session "The sealed door" is running
    And a fight is running between "Mira", "Orrin" and the hidden "Ember Wisp"
    And "Ember Wisp" is "dazed"
    And "Gwen" opens the table on her tablet
    When "Gwen" opens the log of the fight
    Then the log "Gwen" reads tells of "Dazed"
    When "Gwen" closes the log of the fight
    Then "Gwen" can move the fight on

  Scenario: A fighter ready to act shows the button of its turn
    Given "Gwen" runs a room "Ashfall" with the sample skirmish rules
    And "Ana" plays "Mira"
    And a session "The ford" is running
    And everyone is in a fight on the side "wardens"
    And "Gwen" opens the table on her tablet
    Then the turn button of "Mira" says "ready" to "Gwen"

  Scenario: The scores of an ended game can still be corrected while the session runs
    Given "Gwen" runs a room "Ashfall" with the sample harvest rules
    And the game has the seats "Ash" and "Rowan"
    And a session "Game night" is running
    And everyone is in a fight on the side "party"
    And the game has ended
    When "Gwen" opens the table on her tablet
    And "Gwen" turns to the fight layer
    Then "Gwen" can correct the score of "Ash"

  Scenario: A game without a turn order still brings creatures to the table
    Given "Gwen" runs a room "Ashfall" with the sample orderless rules
    And a session "The long road" is running
    And "Gwen" opens the table on her tablet
    When "Gwen" starts a fight without a scene
    Then "Gwen" can search the creatures

  Scenario: The GM puts a second stack of a condition on
    Given "Gwen" runs a room "Ashfall" with the sample harm rules
    And a session "The bridge" is running
    And the hero "Squire" stands in a fight
    And "Squire" is "dazed"
    And "Gwen" opens the table on her tablet
    When "Gwen" puts one more "Dazed" on "Squire"
    Then "Squire" has 2 stacks of "dazed"
