Feature: Invite and join
  The GM shows a room invite as a QR code and a link. A player opens it on a phone, takes a character, and sits at the
  table. The GM sees the new seat at once.

  Scenario: A player takes a character the GM made
    Given "Gwen" runs a room "Ashfall"
    And the room has a character "Pip"
    When "Gwen" shows the player invite on her tablet
    And "Pat" opens the invite on a phone
    Then "Pat" is invited to a player seat in "Ashfall"
    When "Pat" chooses "Play Pip"
    Then "Pat" is at the table on the player app
    And "Gwen" sees "Pip" played by "Pat"
    And the server seats "Pat" holding "Pip"

  Scenario: A member is asked before leaving the table, and may stay
    Given "Gwen" runs a room "Ashfall"
    And "Ana" plays "Mira"
    And "Ana" opens the table on her phone
    When "Ana" chooses "Leave this table"
    Then "Ana" sees "Your character is retired and you lose your seat. Coming back takes a new invite."
    And "Ana" is still at the table
    And the server seats "Ana" holding "Mira"
    When "Ana" chooses "Cancel"
    Then "Ana" never sees "Coming back takes a new invite"
    And the server seats "Ana" holding "Mira"
    When "Ana" chooses "Leave this table"
    And "Ana" chooses "Leave this table: tap again"
    Then "Ana" is away from the table
    And "Gwen" finds "Mira" retired

  Scenario: A guest is told what leaving does, and may stay
    Given "Gwen" runs a room "Ashfall"
    And the room has a character "Pip"
    And "Gus" joins as a guest for "Pip"
    When "Gus" chooses "Leave this table"
    Then "Gus" sees "Your character is retired and every guest QR code for it stops working, on other phones too."
    And the server has "Pip" active
    When "Gus" chooses "Cancel"
    Then "Gus" is still at the table
    When "Gus" chooses "Leave this table"
    And "Gus" chooses "Leave this table: tap again"
    Then "Gus" is away from the table
    And "Gwen" finds "Pip" retired
