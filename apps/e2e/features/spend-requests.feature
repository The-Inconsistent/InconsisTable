Feature: Answering a spend request
  A spend that a shared pool pays for reaches every seat that sees the pool. Only a seat that may answer it is offered
  the answer.

  Background:
    Given "Gwen" runs a room "Cinders" with the sample shared rules
    And "Ana" plays "Mira"
    And "Ben" plays "Orrin"
    And a session "The sealed door" is running
    And a fight is running between "Mira", "Orrin" and the hidden "Ember Wisp"
    And "Mira" is a finished character
    And the "Luck" pool gains 2
    And "Cole" is a co-GM who only runs the fights
    And "Dana" is a co-GM who runs the fights and the session
    And "Gwen" opens the table on her tablet
    And "Cole" opens the table on his tablet
    And "Dana" opens the table on her tablet

  Scenario: A co-GM who cannot answer reads who asks for what, with nothing to answer it
    When "Ana" asks for the "Rally" spend for "Mira"
    And "Cole" taps "See 1 spend request"
    Then "Cole" reads "Mira asks: Rally" with nothing to answer it
    When "Cole" opens the "Rules" tab at the top of the page
    Then "Cole" reads "Mira asks: Rally" with nothing to answer it

  Scenario: The GM, and a co-GM who runs the session, can answer it
    When "Ana" asks for the "Rally" spend for "Mira"
    And "Gwen" taps "See 1 spend request"
    Then "Gwen" can approve or deny "Mira: Rally"
    And "Dana" taps "See 1 spend request"
    And "Dana" can approve or deny "Mira: Rally"
    When "Dana" opens the "Rules" tab at the top of the page
    Then "Dana" can approve or deny "Mira: Rally"
    When "Dana" approves "Mira: Rally"
    Then "Dana" has no word of a spend request

  Scenario: Only a seat that may answer is offered a one-tap spend in a fight
    When "Gwen" picks "Mira" in the fight
    Then "Gwen" is offered the "Rally" spend for "Mira" in the fight
    When "Cole" picks "Mira" in the fight
    Then "Cole" is offered no "Rally" spend for "Mira" in the fight
    When "Dana" picks "Mira" in the fight
    And "Dana" taps the "Rally" spend for "Mira" in the fight
    Then the server has 1 in the "Luck" pool

  Scenario: A tap on a spend to read it asks for nothing
    Given "Ana" opens the table on her phone
    When "Ana" taps the name and the cost of "Rally"
    Then no spend was asked for
    When "Ana" taps "Ask the GM: Rally"
    Then "Gwen" hears "See 1 spend request" without scrolling
