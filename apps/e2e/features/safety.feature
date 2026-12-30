Feature: Safety at the table
  A player can touch the X-Card from a phone. The GM and the TV are told, nobody is told who touched it, and the other
  players are not interrupted.

  Background:
    Given "Gwen" runs a room "Ashfall"
    And "Ana" plays "Mira"
    And "Ben" plays "Orrin"
    And "Gwen" opens the table on her tablet
    And "Ana" opens the table on her phone
    And "Ben" opens the table on his phone
    And the TV joins the table

  Scenario: A player touches the X-Card
    When "Ana" touches the X-Card
    Then "Ana" is told that the table has been told
    And "Gwen" is shown the X-Card
    And "the TV" is shown the X-Card
    And "Gwen" is not told who touched it
    And "Ben" is not shown the X-Card
    And "Ana" is not shown the X-Card

  Scenario: The GM puts the X-Card away
    When "Ana" touches the X-Card
    Then "Gwen" is shown the X-Card
    When "Gwen" puts the X-Card away
    Then "Gwen" is not shown the X-Card
    And "Ben" is not shown the X-Card

  Scenario Outline: A touch the server refuses says why, on that phone only
    Given "Ana" reads her phone in "<language>"
    When "Ana" touches the X-Card
    Then "Ana" is told "<told>" without it showing on the screen
    When "Ana" touches the X-Card
    Then "Ana" can read "<refusal>" beside the X-Card
    And "Gwen" never sees "<refusal>"
    And "Ben" never sees "<refusal>"
    And "the TV" never sees "<refusal>"

    Examples:
      | language | told                     | refusal                                 |
      | en       | The table has been told. | Wait a moment before touching it again. |
      | vi       | Cả bàn đã được báo.      | Chờ một chút rồi hãy chạm lại.          |

  Scenario Outline: A touch that never leaves the phone says why
    Given "Ana" reads her phone in "<language>"
    And "Ana" loses the signal
    When "Ana" touches the X-Card
    Then "Ana" can read "<reason>" beside the X-Card
    And "Gwen" is not shown the X-Card

    Examples:
      | language | reason       |
      | en       | No signal    |
      | vi       | Mất tín hiệu |

  Scenario: A refused touch on a card held up to the table says why on that card
    Given the codex holds the NPC "Lamplighter", written up as "Keeps the quay lamps lit", with the GM note "secretly a spy"
    When "Gwen" shows "Lamplighter" to the table
    Then "Ana" sees "Keeps the quay lamps lit"
    When "Ana" touches the X-Card
    Then "Ana" is told "The table has been told." without it showing on the screen
    When "Ana" touches the X-Card
    Then "Ana" can read "Wait a moment before touching it again." beside the X-Card
    And "Ana" can still read "Wait a moment before touching it again." five seconds later
