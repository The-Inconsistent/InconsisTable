Feature: The GM's override of a worked-out number
  The GM may set a derived value by hand (house decision #96). Only a blank box or CLEAR takes the override away: a
  number typed wrong is told at the box, and the override stays as it was.

  Background:
    Given "Gwen" runs a room "Lamplight" with the sample ledger rules at tier 1
    And "Pat" plays "Wren"
    And the hero "Wren" is built, with the Guard set to 5 by the GM

  Scenario Outline: "<typed>" on the sheet is refused, and the override stays
    When "Gwen" opens the Guard of "Wren" from the Party tab on her tablet
    And "Gwen" types "<typed>" as the Guard and sets it
    Then "Gwen" is told at the Guard's box that it takes a whole number
    And the server holds the Guard of "Wren" set to 5

    Examples:
      | typed |
      | 5.5   |
      | abc   |

  Scenario Outline: "<typed>" on the build page is refused, and the override stays
    When "Gwen" opens the build page of "Wren" on her tablet
    And "Gwen" types "<typed>" as the Guard and sets it
    Then "Gwen" is told at the Guard's box that it takes a whole number
    And the server holds the Guard of "Wren" set to 5

    Examples:
      | typed |
      | 5.5   |
      | abc   |

  Scenario: A whole number typed after a refused one is set, and the message goes
    When "Gwen" opens the Guard of "Wren" from the Party tab on her tablet
    And "Gwen" types "5.5" as the Guard and sets it
    Then "Gwen" is told at the Guard's box that it takes a whole number
    When "Gwen" types "7" as the Guard and sets it
    Then the server holds the Guard of "Wren" set to 7
    And the Guard's box tells "Gwen" nothing is wrong

  Scenario Outline: A blank box brings the worked-out number back
    When "Gwen" opens the build page of "Wren" on her tablet
    And "Gwen" types "<typed>" as the Guard and sets it
    Then the server holds no override of the Guard of "Wren"
    And the Guard's box tells "Gwen" nothing is wrong

    Examples:
      | typed |
      |       |
      | \s\s  |

  Scenario: CLEAR after a refused number takes the override and the message away
    When "Gwen" opens the build page of "Wren" on her tablet
    And "Gwen" types "abc" as the Guard and sets it
    And "Gwen" clears the Guard's override
    Then the server holds no override of the Guard of "Wren"
    And the Guard's box tells "Gwen" nothing is wrong
