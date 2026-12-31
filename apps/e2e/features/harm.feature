Feature: The hit pad
  The GM counts what a hit did from the tablet, tapping as fast as the table calls it.

  Scenario: Two quick taps on +1 are two injuries
    Given "Gwen" runs a room "Cinderford" with the sample harm rules
    And a session "The bridge" is running
    And the hero "Squire" stands in a fight
    And "Gwen" opens the table on her tablet
    When "Gwen" picks "Squire" in the fight
    And "Gwen" taps +1 "Scars" on "Squire" twice before the table answers
    Then "Gwen" reads 2 "Scars" on the hit pad
    And the server has 2 scars on "Squire"

  Scenario: A co-GM who runs only the fight adds an injury and restores
    Given "Gwen" runs a room "Cinderford" with the sample harm rules
    And a session "The bridge" is running
    And the hero "Squire" stands in a fight
    And "Cole" is a co-GM who runs only the fight
    And "Cole" opens the table on his tablet
    When "Cole" picks "Squire" in the fight
    And "Cole" taps +1 "Scars" on "Squire"
    Then "Cole" reads 1 "Scars" on the hit pad
    When a hit destroys "Squire" outright
    And "Cole" taps RESTORE for "Gone" on "Squire"
    Then "Cole" is offered no RESTORE for "Gone" on "Squire"
    And the server has 1 scars on "Squire"

  Scenario: The pad and the row read what is left, and a long name stays whole
    Given "Gwen" runs a room "Cinderford" with the sample harm rules
    And a session "The bridge" is running
    And the hero "Marshwarden" stands in a fight
    And "Gwen" opens the table on her tablet
    When a hit does 2 "Wounds" to "Marshwarden"
    And "Gwen" picks "Marshwarden" in the fight
    Then "Gwen" reads "Wounds 3 / 5" on the hit pad and on the row of "Marshwarden"
    And "Gwen" reads "Strain 2 / 2" on the hit pad and on the row of "Marshwarden"
    And the name "Marshwarden" stays whole on "Gwen"'s tablet held 1024 wide
