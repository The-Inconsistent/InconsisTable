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
