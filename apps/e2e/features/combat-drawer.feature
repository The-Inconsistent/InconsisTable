Feature: Spend requests beside a table's drawer
  A table opened during a fight stays readable while the GM answers a request.

  Scenario: Opening the spend requests covers nothing of an open drawer
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And "Ana" plays "Mira"
    And "Ben" plays "Orrin"
    And a session "The sealed door" is running
    And a fight is running between "Mira", "Orrin" and the hidden "Ember Wisp"
    And "Mira" is a finished character
    And "Gwen" opens the table on her tablet
    And "Gwen" reads the table in "en" on a screen 1024 by 768
    When "Ana" asks from afar to spend a Spare Vigour of "Mira"
    And "Gwen" opens the "Hazards" table from the fight
    And "Gwen" taps "See 1 spend request" by place
    Then the head of the "Hazards" drawer of "Gwen" is not covered
    When "Gwen" taps "Approve Mira spending 1 Spare Vigour" by place
    Then "Gwen" has no word of a spend request
