Feature: Called Tests
  The GM calls a Test for a character. The player rolls real dice and reports what came up on the phone. The number to
  beat stays the GM's when the GM hides it.

  Background:
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And "Ana" holds the built character "Mira"
    And a session "The sealed door" is running
    And "Gwen" opens the table on her tablet
    And "Ana" opens the table on her phone
    And the TV joins the table

  Scenario: A Test planned in PREP opens the call on it, over the page being read
    Given the scene "The sealed door" plans a gambit
    When "Gwen" calls the planned gambit of "The sealed door" from PREP
    Then "Gwen" is asked who rolls the gambit
    When "Gwen" puts the call away
    Then "Gwen" still reads "The sealed door" in PREP

  Scenario: The Tests page holds the calls alone
    When "Gwen" opens the Tests page
    Then "Gwen" sees "No Test called this session."
    When "Gwen" calls the gambit for "Mira"
    Then "Gwen" sees "0 of 1 rolled"

  Scenario: A Test with a hidden target, reported from the phone
    When "Gwen" calls an Ability check on "Mira" for "Strength" against a DC of 17
    Then "Ana" sees "Roll 1d20 for Mira"
    And "the TV" sees "Test in progress"
    And "Gwen" sees "vs 17"
    And the server holds an open check Test with the target 17
    When "Ana" reports a roll of 12
    Then "Gwen" sees "1 of 1 rolled"
    And the server has a roll of 12 reported for "Mira"
    And "the TV" sees "1 of 1 have rolled"
    And "Ana" never sees "vs 17"
    And "Ana" never sees "DC 17"
    And "the TV" never sees "vs 17"
    And "the TV" never sees "DC 17"

  Scenario: A Test the GM closes and shows
    When "Gwen" calls an Ability check on "Mira" for "Strength" against a DC of 17
    And "Ana" reports a roll of 15
    Then "Gwen" sees "1 of 1 rolled"
    When "Gwen" closes the Test and shows the results
    Then "Ana" sees "Last Test closed"
    And the server holds no open Test
    And "the TV" never sees "DC 17"

  Scenario: A Test the table reports by what came up
    When "Gwen" calls the gambit for "Mira"
    Then "Ana" sees "What came up for Mira?"
    When "Ana" picks the result "Costly"
    Then "Gwen" sees "Result: Costly"
    And the server has the outcome "costly" reported for "Mira"
