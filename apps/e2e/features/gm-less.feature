Feature: A room without a GM
  Nobody holds the GM seat. The players run the table from their phones, and each one undoes only their own steps.

  Scenario: Two players run the table and each undoes only their own step
    Given "Olga" runs a room "Hearth" without a GM
    And "Ana" plays "Lyra"
    And "Ben" plays "Bram"
    When "Ana" opens the table on her phone
    And "Ben" opens the table on his phone
    And "Ana" starts a session
    Then "Ben" sees "Session 1"
    Given the table has the clocks "Dread" and "Dawn"
    When "Ana" fills one segment of "Dread"
    And "Ben" fills one segment of "Dawn"
    Then the server has "Dread" at 1 and "Dawn" at 1
    When "Ana" presses Undo
    Then "Ana" sees "You can only undo your own steps."
    And the server has "Dread" at 1 and "Dawn" at 1
    When "Ben" presses Undo
    Then the server has "Dread" at 1 and "Dawn" at 0
    When "Ana" presses Undo
    Then the server has "Dread" at 0 and "Dawn" at 0

  Scenario: The owner makes a character and builds it at once
    Given "Olga" runs a room "Hearth" with the sample words rules
    And the sample words pack is attached to the room
    And the room goes on without a GM
    When "Olga" opens the table on her phone
    And "Olga" opens the Party tab of the running table
    And "Olga" adds the character "Wren"
    And "Olga" opens the builder from the sheet of "Wren"
    And "Olga" builds a "Reedfolk" "Wayfinder" with Might 12, Grace 9, Grit 15, named "Lyra" at level 3
    Then "Olga" is back at the table on the sheet of "Lyra"
    And the server holds "Olga" as "Lyra" with 16 Health at most
