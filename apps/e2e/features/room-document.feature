Feature: Room documents
  The owner of a room keeps a copy of it as a file, and imports that file as a new room she owns. The characters
  come back with it.

  Scenario: An exported room is imported again as a new room with the same characters
    Given "Gwen" runs a room "Harbour Watch" with the sample d20 rules
    And the room has the characters "Mara" and "Bram"
    When "Gwen" opens the table on her tablet
    And "Gwen" exports the room from the rules tab
    And "Gwen" goes back to the workspace rooms
    And "Gwen" imports the exported room as a new room
    Then "Gwen" is at the GM table of the imported room
    And the server lists two rooms "Harbour Watch" for "Gwen"
    And the imported room has the characters "Mara" and "Bram"
