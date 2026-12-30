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
      | en       | The table has been told. | The table has already been told. You can touch it again in a moment. |
      | vi       | Cả bàn đã được báo.      | Cả bàn đã được báo rồi. Chờ một chút là chạm lại được.          |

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
    Then "Ana" can read "The table has already been told. You can touch it again in a moment." beside the X-Card
    And "Ana" can still read "The table has already been told. You can touch it again in a moment." five seconds later

  Scenario Outline: A touch with no clear reply says that the table may have been told
    Given "Ana" reads her phone in "<language>"
    And "Ana" will get <reply> reply to her next action
    When "Ana" touches the X-Card
    Then "Gwen" is shown the X-Card
    And "Ana" can read "<unsure>" beside the X-Card
    And "Gwen" never sees "<unsure>"
    And "Ben" never sees "<unsure>"
    And "the TV" never sees "<unsure>"

    Examples:
      | language | reply         | unsure |
      | en       | no            | No clear answer from the server: the table may already have been told. Speak up if you can, or wait a moment and touch again. |
      | vi       | an unreadable | Máy chủ chưa trả lời rõ: có thể cả bàn đã được báo rồi. Hãy lên tiếng nếu được, hoặc chờ một chút rồi chạm lại. |

  Scenario: The GM shows a card while a touch waits for its reply
    Given the codex holds the NPC "Lamplighter", written up as "Keeps the quay lamps lit", with the GM note "secretly a spy"
    And "Ana" will get no reply to her next action
    When "Ana" touches the X-Card
    And "Gwen" puts the X-Card away
    And "Gwen" shows "Lamplighter" to the table
    Then "Ana" sees "Keeps the quay lamps lit"
    And "Ana" can read "No clear answer from the server: the table may already have been told. Speak up if you can, or wait a moment and touch again." beside the X-Card

  Scenario Outline: An earlier touch's lost reply does not replace a later touch's answer
    Given "Ana" reads her phone in "<language>"
    And "Ana" will get no reply to her next action
    When "Ana" touches the X-Card
    Then "Gwen" is shown the X-Card
    When "Ana" touches the X-Card
    Then "Ana" can read "<refusal>" beside the X-Card
    And "Ana" can still read "<refusal>" five seconds later

    Examples:
      | language | refusal |
      | en       | An earlier touch reached the server, so the table may already have been told. Speak up if you can, or wait a moment and touch again. |
      | vi       | Máy chủ đã nhận lần chạm trước, nên có thể cả bàn đã được báo rồi. Hãy lên tiếng nếu được, hoặc chờ một chút rồi chạm lại. |

  Scenario: A later touch's refusal does not hide that an earlier one got through late
    Given "Ana" will get a late reply to her next action
    When "Ana" touches the X-Card
    Then "Gwen" is shown the X-Card
    When "Ana" touches the X-Card
    Then "Ana" can read "An earlier touch reached the server, so the table may already have been told. Speak up if you can, or wait a moment and touch again." beside the X-Card
    And "Ana" can read "The table has already been told. You can touch it again in a moment." beside the X-Card

  Scenario: A quick second touch says that the table was told
    When "Ana" touches the X-Card twice at once
    Then "Gwen" is shown the X-Card
    And "Ana" can read "The table has already been told. You can touch it again in a moment." beside the X-Card

  Scenario: A touch without a signal, soon after one that got through, says that it was not sent
    Given "Ana" will get a late reply to her next action
    When "Ana" touches the X-Card
    Then "Ana" is told that the table has been told
    When "Ana" loses the signal
    And "Ana" touches the X-Card
    Then "Ana" can read "No signal" beside the X-Card

  Scenario: A server error soon after a touch that got through is not hidden
    Given "Ana" will get a server error to her second action
    When "Ana" touches the X-Card
    Then "Ana" is told that the table has been told
    When "Ana" touches the X-Card
    Then "Ana" can read "Server error" beside the X-Card

  Scenario: A tap on the message does not look like a touch of the X-Card
    Given "Ana" loses the signal
    When "Ana" touches the X-Card
    Then "Ana" can read "No signal" beside the X-Card
    When "Ana" taps the message "No signal"
    Then "Ana" can read "No signal" beside the X-Card
    And "Gwen" is not shown the X-Card

  Scenario: A second refusal is said to a screen reader again
    When "Ana" touches the X-Card
    Then "Ana" is told that the table has been told
    When "Ana" touches the X-Card
    Then "Ana" can read "The table has already been told. You can touch it again in a moment." beside the X-Card
    When "Ana" touches the X-Card and hears "The table has already been told. You can touch it again in a moment." again
