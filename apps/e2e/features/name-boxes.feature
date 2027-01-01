Feature: Name boxes
  A name box takes as many characters as the server accepts, and an emoji is one of them.

  Scenario: A name box counts an emoji as one character, as the server does
    Given "Gwen" keeps the sample d20 ruleset in her library
    When "Gwen" opens the workspace rooms on her tablet
    And "Gwen" types 41 dragons as her name
    Then the name box of "Gwen" holds 40 dragons
    And "Gwen" is told the name is saved

  Scenario: Text dropped into a full box changes nothing
    Given "Gwen" keeps the sample d20 ruleset in her library
    When "Gwen" opens the workspace rooms on her tablet
    And "Gwen" fills her name box to its 40 characters
    And "Gwen" drops "QQQQQ" after the 4th letter of her name
    Then "Gwen" still has the name she filled in

  Scenario: A paste that is cut can be undone
    Given "Gwen" keeps the sample d20 ruleset in her library
    When "Gwen" opens the workspace rooms on her tablet
    And "Gwen" types "Gwen the Bold" as her name and selects "Bold"
    And "Gwen" pastes 41 dragons
    Then the name box of "Gwen" reads "Gwen the " and 31 dragons
    When "Gwen" presses undo
    Then the name box of "Gwen" reads "Gwen the Bold" and 0 dragons

  Scenario: The box that renames a room counts an emoji as one character
    Given "Gwen" runs a room "Ashfall"
    When "Gwen" opens the table on her tablet
    And "Gwen" types 101 dragons as the new name of the room
    Then the rename box of "Gwen" holds 100 dragons
