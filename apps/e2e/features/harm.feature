Feature: The hit pad
  The GM counts what a hit did from the tablet, tapping as fast as the table calls it.

  Scenario: Two quick taps on +1 are two injuries
    Given "Gwen" runs a room "Cinderford" with the sample harm rules
    And a session "The bridge" is running
    And the hero "Squire" stands in a fight
    And "Gwen" opens the table on her tablet
    When "Gwen" taps the "Wounds" of "Squire"
    And "Gwen" taps +1 "Scars" on "Squire" twice before the table answers
    Then "Gwen" reads 2 "Scars" on the hit pad
    And the server has 2 scars on "Squire"
