Feature: Searching the rules
  The RULES tab searches the entries of the attached packs and shows them a page at a time. SHOW MORE continues the
  search on screen, whatever has been typed or has failed since.

  Background:
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And the room has a pack of 60 sword gear, 60 sword callings and 60 axe gear
    And "Ana" plays "Mira"

  Scenario: Text typed but not searched does not change what SHOW MORE adds
    When "Ana" opens the rules on her phone
    And "Ana" searches the rules for "sword"
    Then "Ana" reads 50 rules entries, all named "sword", with 70 left
    When "Ana" types "axe" in the rules search without searching
    And "Ana" asks for more rules
    Then "Ana" reads 100 rules entries, all named "sword", with 20 left
    When "Ana" searches the rules for "axe"
    Then "Ana" reads 50 rules entries, all named "axe", with 10 left

  Scenario: Picking a type searches for what is in the box, and SHOW MORE continues that
    When "Ana" opens the rules on her phone
    And "Ana" searches the rules for "sword"
    And "Ana" types "axe" in the rules search without searching
    And "Ana" picks the rules type "Gear"
    Then "Ana" reads 50 rules entries, all named "axe", with 10 left
    When "Ana" types "sword" in the rules search without searching
    And "Ana" asks for more rules
    Then "Ana" reads 60 rules entries, all named "axe", with 0 left

  Scenario: A search that fails leaves the one on screen, and SHOW MORE continues it
    When "Gwen" opens the rules on her tablet
    And "Gwen" searches the rules for "sword"
    Then "Gwen" reads 50 rules entries, all named "sword", with 70 left
    Given "Gwen" cannot reach the rules
    When "Gwen" searches the rules for "axe"
    Then "Gwen" is told the rules could not be read
    When "Gwen" picks the rules type "Calling"
    Then "Gwen" is told the rules could not be read
    And "Gwen" reads 50 rules entries, all named "sword", with 70 left
    Given "Gwen" can reach the rules again
    When "Gwen" asks for more rules
    Then "Gwen" reads 100 rules entries, all named "sword", with 20 left
    And "Gwen" is no longer told the rules could not be read

  Scenario: A page that arrives after a newer search is not added to it
    When "Ana" opens the rules on her phone
    And "Ana" searches the rules for "sword"
    Then "Ana" reads 50 rules entries, all named "sword", with 70 left
    Given the next page of rules is slow to reach "Ana"
    When "Ana" asks for more rules
    And "Ana" types "axe" in the rules search without searching
    And "Ana" picks the rules type "Gear"
    Then "Ana" reads 50 rules entries, all named "axe", with 10 left
    When the slow page of rules reaches "Ana"
    Then "Ana" reads 50 rules entries, all named "axe", with 10 left
