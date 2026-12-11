Feature: Rooms
  A creator starts a room from the workspace, by the quick way or by the campaign wizard, finds it in the list of the
  tables she runs, and archives it when the campaign is over.

  Scenario: A creator starts a quick game and finds the room in her list
    Given "Gwen" keeps the sample d20 ruleset in her library
    When "Gwen" opens the workspace rooms on her tablet
    And "Gwen" starts a quick game "Ashfall" with the sample d20 game
    Then "Gwen" is at the GM table of "Ashfall"
    And the server lists "Ashfall" among the rooms "Gwen" runs
    When "Gwen" goes back to the workspace rooms
    Then "Gwen" sees "Ashfall" among her campaigns

  Scenario: The campaign wizard makes a room with the sample ruleset
    Given "Gwen" keeps the sample d20 ruleset in her library
    When "Gwen" opens the campaign wizard on her tablet
    And "Gwen" picks the sample d20 game in the wizard
    And "Gwen" walks the wizard to its name step
    And "Gwen" names the new campaign "Cinder Road" and creates it
    Then "Gwen" is at the start of "Cinder Road"
    And the server lists "Cinder Road" among the rooms "Gwen" runs
    And the server serves the room "Cinder Road" of "Gwen" the sample d20 ruleset

  Scenario: Archiving a room moves it to the archived ones
    Given "Gwen" runs a room "Old Embers"
    When "Gwen" opens the table on her tablet
    And "Gwen" archives the room from the party tab
    Then the server lists "Old Embers" among the archived rooms of "Gwen"
    When "Gwen" goes back to the workspace rooms
    Then "Gwen" sees "Old Embers" among her archived campaigns
