Feature: The codex and what the table is shown
  The GM holds up an entry to the whole table, hands a private handout to one reader, and whispers a line to one player.
  Each seat gets only what was meant for it.

  Background:
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And "Ana" plays "Mira"
    And "Ben" plays "Orrin"
    And a session "The sealed door" is running
    And "Gwen" opens the table on her tablet
    And "Ana" opens the table on her phone
    And "Ben" opens the table on his phone
    And the TV joins the table

  Scenario: The GM shows an entry to the table
    Given the codex holds the NPC "Lamplighter", written up as "Keeps the quay lamps lit", with the GM note "secretly a spy"
    When "Gwen" shows "Lamplighter" to the table
    Then "Ana" sees "Keeps the quay lamps lit"
    And "Ben" sees "Keeps the quay lamps lit"
    And "the TV" sees "Keeps the quay lamps lit"
    And the server is showing an entry to everyone
    And "Ana" never sees "secretly a spy"
    And "the TV" never sees "secretly a spy"

  Scenario: A private handout reaches only its reader
    Given the codex holds a handout "Letter" reading "Meet at dawn", for "Mira" alone
    When "Ana" opens her notebook
    Then "Ana" sees "For your eyes only"
    And "Ana" sees "Letter"
    When "Ben" opens his notebook
    Then "Ben" sees "Nothing in your notebook yet."
    And "Ben" never sees "Letter"
    And "Ben" never sees "Meet at dawn"
    And "the TV" never sees "Letter"
    And "the TV" never sees "Meet at dawn"

  Scenario: A whisper reaches one player only
    When "Gwen" whispers "The cellar door is unlocked." to "Mira"
    Then "Ana" sees "The cellar door is unlocked."
    And the server holds the whisper "The cellar door is unlocked." for "Mira" alone
    And "Gwen" sees "To Mira"
    And "Ben" never sees "The cellar door is unlocked."
    And "the TV" never sees "The cellar door is unlocked."

  Scenario: The GM writes up someone new, then reads the page
    When "Gwen" makes the NPC "Ferryman" in the codex, written up as "Asks no names"
    Then "Gwen" sees "Asks no names"
    And "Gwen" sees "Who sees it: GM only"
    And "Ana" never sees "Asks no names"
    When "Gwen" reveals "Ferryman" from its page
    Then "Gwen" sees "Who sees it: Crew"

  Scenario: A double tap on SAVE shows nobody the new entry
    When "Gwen" makes the NPC "Ferryman" in the codex on an upright tablet and taps SAVE twice
    Then "Gwen" sees "Asks no names"
    And nobody but the GM can read "Ferryman"

  Scenario: Escape puts an entry's menu away, not the entry, and a delete half asked is let go
    When "Gwen" makes the NPC "Ferryman" in the codex, written up as "Asks no names"
    And "Gwen" closes the menu of "Ferryman" with Escape
    Then "Gwen" sees "Asks no names"
    And the menu of "Ferryman" no longer asks "Gwen" to delete it

  Scenario: Closing a whisper marks it read for the GM
    When "Gwen" whispers "The cellar door is unlocked." to "Mira"
    Then "Ana" sees "The cellar door is unlocked."
    And "Gwen" has the whisper as "Not read"
    When "Ana" closes the whisper
    Then the whisper is gone from "Ana"'s screen
    And "Gwen" has the whisper as "Read"

  Scenario: A whisper closed without a signal says so, and can still be put away
    Given "Ana"'s phone can drop off the network
    When "Gwen" whispers "The cellar door is unlocked." to "Mira"
    Then "Ana" sees "The cellar door is unlocked."
    When "Ana"'s phone drops off the network
    And "Ana" taps twice to close the whisper
    Then "Ana" reads "No clear answer from the server, so the GM may still see this whisper as unread. It is safe to close it again." on the whisper
    And "Gwen" has the whisper as "Not read"
    And "Gwen" never sees "may still see this whisper"
    And "Ben" never sees "whisper"
    And "the TV" never sees "whisper"
    When "Ana" closes the whisper anyway
    Then the whisper is gone from "Ana"'s screen
    And "Gwen" has the whisper as "Not read"

  Scenario: A whisper that could not be closed is closed again once the signal is back
    Given "Ana"'s phone can drop off the network
    When "Gwen" whispers "The cellar door is unlocked." to "Mira"
    Then "Ana" sees "The cellar door is unlocked."
    When "Ana"'s phone drops off the network
    And "Ana" closes the whisper
    Then "Ana" reads "No clear answer from the server, so the GM may still see this whisper as unread. It is safe to close it again." on the whisper
    When "Ana"'s phone is back on the network
    And "Ana" closes the whisper
    Then the whisper is gone from "Ana"'s screen
    And "Gwen" has the whisper as "Read"

  Scenario: A close the server refuses says why
    Given the server will refuse "Ana"'s next close as "whisperGone"
    When "Gwen" whispers the longest line allowed to "Mira"
    Then "Ana" sees "The cellar door is unlocked."
    When "Ana" closes the whisper
    Then "Ana" reads "That whisper is gone." on the whisper
    And "Ana" never sees "may still see this whisper"
    And "Gwen" has the whisper as "Not read"

  Scenario: A close whose reply is late does not claim the GM missed it
    Given the server's word to "Ana" about a close is held back
    When "Gwen" whispers "The cellar door is unlocked." to "Mira"
    Then "Ana" sees "The cellar door is unlocked."
    When "Ana" taps twice to close the whisper
    Then "Gwen" has the whisper as "Read"
    And "Ana" reads "No clear answer from the server, so the GM may still see this whisper as unread. It is safe to close it again." on the whisper
    And "Ana" never sees "Check before retrying"
    And "Ana"'s phone asked to close the whisper once
    When the server's word reaches "Ana"
    Then the whisper is gone from "Ana"'s screen

  Scenario Outline: On a small screen the way past a failed close is in view, clear of Close
    Given "Ana" holds a <width> by <height> phone
    And "Ana"'s phone can drop off the network
    When "Gwen" whispers the longest line allowed to "Mira"
    Then "Ana" sees "The cellar door is unlocked."
    When "Ana"'s phone drops off the network
    And "Ana" taps twice to close the whisper
    Then "Ana" can press "Close anyway" without scrolling, clear of where Close was
    When "Ana" closes the whisper anyway
    Then the whisper is gone from "Ana"'s screen

    Examples:
      | width | height |
      | 320   | 568    |
      | 390   | 664    |
      | 390   | 844    |
      | 844   | 390    |

  Scenario Outline: A second tap on "Close anyway" presses nothing that was under it
    Given "Ana" holds a <width> by <height> phone
    And "Ana"'s phone can drop off the network
    When "Gwen" whispers "The cellar door is unlocked." to "Mira"
    Then "Ana" sees "The cellar door is unlocked."
    When "Ana"'s phone drops off the network
    And "Ana" closes the whisper
    Then "Ana" reads "No clear answer from the server, so the GM may still see this whisper as unread. It is safe to close it again." on the whisper
    When "Ana"'s phone is back on the network
    And "Ana" taps "Close anyway" twice, <gap> ms apart
    Then the whisper is gone from "Ana"'s screen
    And no tap of "Ana" reached the page under the whisper
    And "Ana" is still at the table

    Examples:
      | width | height | gap |
      | 390   | 664    | 90  |
      | 390   | 664    | 250 |
      | 375   | 667    | 90  |
      | 375   | 667    | 250 |

  Scenario: Just after a whisper closes, a stray tap presses nothing but the X-Card
    When "Gwen" whispers "The cellar door is unlocked." to "Mira"
    Then "Ana" sees "The cellar door is unlocked."
    When "Ana" closes the whisper and at once taps the "Notebook" tab
    Then "Ana"'s "Notebook" tab is not selected
    When "Ana" opens her notebook a moment later
    Then "Ana"'s "Notebook" tab is selected

  Scenario: The X-Card answers at once after a whisper closes
    When "Gwen" whispers "Do not trust the ferryman." to "Mira"
    Then "Ana" sees "Do not trust the ferryman."
    When "Ana" closes the whisper and at once touches the X-Card
    Then "Gwen" is shown the X-Card
