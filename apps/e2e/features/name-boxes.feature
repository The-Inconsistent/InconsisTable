Feature: Name boxes
  A name box takes as many characters as the server accepts, and an emoji is one of them.

  Scenario: A name box counts an emoji as one character, as the server does
    Given "Gwen" keeps the sample d20 ruleset in her library
    When "Gwen" opens the workspace rooms on her tablet
    And "Gwen" types 41 dragons as her name
    Then the name box of "Gwen" holds 40 dragons
    And "Gwen" is told the name is saved
