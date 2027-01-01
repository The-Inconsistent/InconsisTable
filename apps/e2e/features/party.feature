Feature: The party
  The Party tab shows each character as a card. Whoever runs the table reads who still carries a Condition without
  opening one. In the sample words rules only the GM side sees "marked"; it is written in Vietnamese alone.

  Scenario: The GM reads a character's Conditions on its card, and the other seats see nothing new
    Given "Gwen" runs a room "Ashfall" with the sample words rules
    And "Ana" plays "Mira"
    And "Ben" plays "Orrin"
    And the sample words pack is attached to the room
    And "Mira" is a finished character
    And "Mira" carries the Condition "staggered"
    And "Gwen" opens the table on her tablet
    And "Ana" opens the table on her phone
    And the TV joins the table
    When "Gwen" opens the Party tab
    Then "Gwen" reads "Staggered" on the card of "Mira"
    And "Gwen" reads no Condition on the card of "Orrin"
    Given "Mira" carries the Condition "marked"
    When "Gwen" reads the Party tab in "vi"
    Then "Gwen" reads "Bị đánh dấu, Staggered" on the card of "Mira"
    And "Ana" sees "Staggered"
    And "Ana" never sees "đánh dấu"
    And "the TV" never sees "Staggered"
    And "the TV" never sees "đánh dấu"
    Given "Mira" no longer carries the Condition "staggered"
    Then "Gwen" reads "Bị đánh dấu" on the card of "Mira"

  Scenario: Without a GM, a player who runs the table reads on a card what its drawer lists
    Given "Olga" runs a room "Hearth" with the sample words rules
    And "Ana" plays "Mira"
    And the sample words pack is attached to the room
    And "Mira" is a finished character
    And "Mira" carries the Condition "staggered"
    And "Mira" carries the Condition "marked"
    And the room goes on without a GM
    And "Olga" opens the table on her phone
    When "Olga" opens the Party tab of the running table
    Then "Olga" reads "Staggered" on the card of "Mira"
    When "Olga" opens the card of "Mira"
    Then "Olga" reads "Staggered" in the drawer of "Mira"
    And "Olga" never sees "đánh dấu"

  Scenario: The GM finds in Gear every item a character holds, though the layout draws some kinds as cards
    Given "Gwen" runs a room "Lamplight" with ledger rules that draw weapons and Kit as cards
    And "Ana" plays "Mira"
    And "Mira" is built with the ledger builder
    And "Mira" holds one item of each kind, and a charm fitted to the build's "Lantern Staff"
    And "Gwen" opens the table on her tablet
    When "Gwen" opens the Party tab of the ledger table
    And "Gwen" opens the card of "Mira"
    And "Gwen" reads the "Gear" tab of "Mira"
    Then "Gwen" finds "Rope" once in the drawer of "Mira"
    And "Gwen" finds "Hunting Bow" once in the drawer of "Mira"
    And "Gwen" finds "Pellets" once in the drawer of "Mira"
    And "Gwen" finds "Bone Charm" once in the drawer of "Mira"
    When "Gwen" takes "Bone Charm" off "Lantern Staff"
    Then "Gwen" finds "Bone Charm" once in the drawer of "Mira"
    And "Gwen" may fit "Bone Charm" again

  Scenario: The GM finds in Gear a charm on a build weapon that the layout draws no card for
    Given "Gwen" runs a room "Lamplight" with ledger rules that draw only Kit as cards
    And "Ana" plays "Mira"
    And "Mira" is built with the ledger builder
    And "Mira" holds one item of each kind, and a charm fitted to the build's "Lantern Staff"
    And "Gwen" opens the table on her tablet
    When "Gwen" opens the Party tab of the ledger table
    And "Gwen" opens the card of "Mira"
    And "Gwen" reads the "Gear" tab of "Mira"
    Then "Gwen" finds "Rope" once in the drawer of "Mira"
    And "Gwen" finds "Hunting Bow" once in the drawer of "Mira"
    And "Gwen" finds "Bone Charm" once in the drawer of "Mira"
    When "Gwen" takes "Bone Charm" off "Lantern Staff"
    Then "Gwen" may fit "Bone Charm" again
