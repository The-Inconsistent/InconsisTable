Feature: The character library
  A user builds characters outside any room, in her own library. Every change is kept as she makes it, a finished
  character can be brought into a room she sits in, and nobody else can open it.

  Scenario: A new library character keeps its name as it is typed
    Given "Gwen" keeps the sample ledger ruleset in her library
    When "Gwen" opens the workspace rooms on her tablet
    And "Gwen" starts a library character named "Wren"
    Then the server keeps a library character "Wren" for "Gwen"
    When "Gwen" reloads the page
    Then "Gwen" finds the name "Wren" kept on the library character
    When "Gwen" goes back to the workspace rooms
    Then "Gwen" sees "Wren" among her library characters

  Scenario: A finished library character comes into the room as the seat's draft
    Given "Pat" keeps the sample ledger ruleset in her library
    And "Pat" has a finished library character "Wren"
    And "Gwen" runs a room "Lamplight" with the sample ledger rules at tier 1
    And "Pat" plays "Pip"
    When "Pat" opens the builder of "Pip" on her phone
    And "Pat" brings "Wren" in from her library
    Then the server holds the build of "Wren" as the draft of "Pip"
    And the library still holds "Wren" for "Pat"

  Scenario: A library character that cannot be read is counted beside the list
    Given "Pat" keeps the sample ledger ruleset in her library
    And "Pat" has a finished library character "Wren"
    And "Pat" has a finished library character "Tam"
    And "Gwen" runs a room "Lamplight" with the sample ledger rules at tier 1
    And "Pat" plays "Pip"
    When "Pat" opens the builder of "Pip" on her phone
    And the library character "Tam" cannot be read by "Pat"
    And "Pat" opens the library import
    Then "Pat" is told "1 character couldn't be loaded, so it isn't listed. Close this and open it again to retry."
    And the import lists "Wren" for "Pat"
    When the library can be read again by "Pat"
    And "Pat" closes and opens the library import
    Then the import lists "Tam" for "Pat"
    And "Pat" is told of no unread character

  Scenario: A library whose every read fails does not look empty
    Given "Pat" keeps the sample ledger ruleset in her library
    And "Pat" has a finished library character "Wren"
    And "Gwen" runs a room "Lamplight" with the sample ledger rules at tier 1
    And "Pat" plays "Pip"
    When "Pat" opens the builder of "Pip" on her phone
    And the library character "Wren" cannot be read by "Pat"
    And "Pat" opens the library import
    Then "Pat" is told "None of your characters could be loaded. Close this and open it again to retry."
    And "Pat" is not told the library is empty
    When the library list cannot be read by "Pat"
    And "Pat" closes and opens the library import
    Then "Pat" is told "Couldn't reach your library. Try again."
    And "Pat" is not told the library is empty

  Scenario: A slow read from an import closed since does not overwrite the new one
    Given "Pat" keeps the sample ledger ruleset in her library
    And "Pat" has a finished library character "Wren"
    And "Gwen" runs a room "Lamplight" with the sample ledger rules at tier 1
    And "Pat" plays "Pip"
    When "Pat" opens the builder of "Pip" on her phone
    And the first read of a library character by "Pat" is held
    And "Pat" opens the library import
    Then the first read of "Pat" is being held
    When "Pat" closes and opens the library import
    Then the import lists "Wren" for "Pat"
    When the held read of "Pat" fails
    Then "Pat" is told of no unread character
    And the import lists "Wren" for "Pat"

  Scenario: Another user cannot open a library character
    Given "Pat" keeps the sample ledger ruleset in her library
    And "Pat" has a finished library character "Wren"
    And "Vic" has no library characters
    When "Vic" opens the library character of "Pat" on a phone
    Then "Vic" sees "Character not found."
