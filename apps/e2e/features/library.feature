Feature: Rulesets, packs and game modules
  A creator brings her own games to the table by importing their files in the library. The page says what it kept,
  names the path of what it refuses, and a game module opens a room with all its parts.

  Scenario: A ruleset file and then a pack file are listed with their versions
    Given "Gwen" has an empty library
    When "Gwen" opens her library on a tablet
    And "Gwen" imports the sample d20 ruleset file
    Then "Gwen" is told the sample d20 ruleset was saved
    And "Gwen" lists the sample d20 ruleset with its version
    And the server keeps the sample d20 ruleset once for "Gwen"
    When "Gwen" imports the sample bestiary pack file
    Then "Gwen" is told the sample bestiary pack was saved
    And "Gwen" lists the sample bestiary pack with its version

  Scenario: Importing the same ruleset file again changes nothing
    Given "Gwen" keeps the sample d20 ruleset in her library
    When "Gwen" opens her library on a tablet
    And "Gwen" imports the sample d20 ruleset file
    Then "Gwen" is told the sample d20 ruleset was already imported
    And the server keeps the sample d20 ruleset once for "Gwen"

  Scenario: A ruleset file without a page cite is refused with its path
    Given "Gwen" has an empty library
    When "Gwen" opens her library on a tablet
    And "Gwen" imports a ruleset file whose first resource has no cite
    Then "Gwen" is told to fix "resources[0].cite"
    And the server keeps no ruleset for "Gwen"

  Scenario: A file the form cannot open is explained
    Given "Gwen" has an empty library
    When "Gwen" opens her library on a tablet
    And "Gwen" opens the JSON of a new ruleset
    And "Gwen" opens the sample d20 ruleset file in the form
    And "Gwen" opens a file over 5 MB in the form
    Then "Gwen" is told the file is over 5 MB
    And "Gwen" can still save the sample d20 ruleset
    When "Gwen" opens a file that cannot be read in the form
    Then "Gwen" is told the file could not be read
    And "Gwen" can still save the sample d20 ruleset
    When "Gwen" opens the sample d20 ruleset file in the form
    Then "Gwen" is told nothing about the file

  Scenario: A game module file opens a room with all its parts
    Given "Gwen" has an empty library
    When "Gwen" opens her library on a tablet
    And "Gwen" imports the sample game module file
    Then "Gwen" is told the sample game module was saved
    When "Gwen" opens the workspace rooms on her tablet
    And "Gwen" starts a quick game "Tidewater night" with the sample game module
    Then "Gwen" is at the GM table of "Tidewater night"
    And the server serves "Tidewater night" of "Gwen" the sample d20 ruleset, its bestiary pack and the Tidewater World

  Scenario: A pack delete the server refuses says why
    Given "Gwen" keeps the sample d20 ruleset in her library
    And "Gwen" keeps the sample bestiary pack in her library
    When "Gwen" opens her library on a tablet
    And the sample bestiary pack of "Gwen" is deleted from another device
    And "Gwen" deletes the sample bestiary pack
    Then "Gwen" is told why: "Pack not found"

  Scenario: A World delete the server refuses says why
    Given "Gwen" keeps the sample World in her library
    When "Gwen" opens her library on a tablet
    And the sample World of "Gwen" is deleted from another device
    And "Gwen" deletes the sample World
    Then "Gwen" is told why: "World not found"
