Feature: Book pages
  The GM's PDF stays on the GM's tablet. When a player taps a page cite, the tablet draws that one page and the table
  relays it to the phone without keeping it.

  Scenario: A player asks for a page of the GM's book
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And "Ana" plays "Mira"
    When "Gwen" serves the "Sample d20 Rules" book from a PDF on her tablet
    And "Ana" opens the table on her phone
    And "Ana" goes to the player tab "Rules"
    And "Ana" taps the cite "Sample p.8"
    Then "Ana" sees the picture of the page "Sample p.8"
    And "Gwen" sees that 1 page was sent
