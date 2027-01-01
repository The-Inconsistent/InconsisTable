Feature: The fight
  The GM runs a fight from the tablet. The phones and the TV show whose turn it is, and nothing the GM keeps hidden
  from the table.

  Background:
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And "Ana" plays "Mira"
    And "Ben" plays "Orrin"
    And a session "The sealed door" is running

  Scenario: The GM starts a fight and fills it
    Given the sample bestiary is attached to the room
    And "Gwen" opens the table on her tablet
    And "Ana" opens the table on her phone
    When "Gwen" starts a fight without a scene
    And "Gwen" adds the crew to the fight
    And "Gwen" adds "Ember Wisp" from the bestiary
    And "Ana" opens the Fight tab
    Then "Gwen" has 3 in the fight
    And the server has 3 in the fight
    And "Ana" sees "Round 1"
    And "Ana" never sees "Ember Wisp"

  Scenario: A round of turns, as the phones and the TV show them
    Given a fight is running between "Mira", "Orrin" and the hidden "Ember Wisp"
    And "Gwen" opens the table on her tablet
    And "Ana" opens the table on her phone
    And "Ben" opens the table on his phone
    And the TV joins the table
    When "Ana" opens the Fight tab
    And "Ben" opens the Fight tab
    And "Gwen" moves the fight on to the next turn
    Then "Ana" is told it is their turn as "Mira"
    And "Ben" is told that "Mira" is acting
    And "the TV" sees "Mira"
    When "Gwen" moves the fight on to the next turn
    Then "Ben" is told it is their turn as "Orrin"
    And "Ana" is told that "Orrin" is acting
    When "Gwen" moves the fight on to the next turn
    Then "Ana" is told that someone unseen is acting
    And "Ben" is told that someone unseen is acting
    And the server has "Ember Wisp" acting in round 1
    When "Gwen" moves the fight on to the next turn
    Then "Ana" is in round 2
    And "the TV" is in round 2
    And "Ana" never sees "Ember Wisp"
    And "Ben" never sees "Ember Wisp"
    And "the TV" never sees "Ember Wisp"

  Scenario: The GM takes a turn back
    Given a fight is running between "Mira", "Orrin" and the hidden "Ember Wisp"
    And "Gwen" opens the table on her tablet
    And "Ben" opens the table on his phone
    When "Ben" opens the Fight tab
    And "Gwen" moves the fight on to the next turn
    And "Gwen" moves the fight on to the next turn
    Then "Ben" is told it is their turn as "Orrin"
    And the server has "Orrin" acting in round 1
    When "Gwen" takes the last turn step back
    Then "Ben" is told that "Mira" is acting
    And the server has "Mira" acting in round 1

  Scenario: A wounded creature the table cannot see, and the end of the fight
    Given a fight is running between "Mira", "Orrin" and the hidden "Ember Wisp"
    And "Gwen" opens the table on her tablet
    And "Ana" opens the table on her phone
    And the TV joins the table
    When "Ana" opens the Fight tab
    And "Gwen" deals 3 damage to "Ember Wisp"
    Then "Gwen" sees "4 / 7"
    And the server has "Ember Wisp" on 4 Vigour of 7
    And "Ana" sees "Round 1"
    And "the TV" sees "Round 1"
    And "Ana" never sees "4 / 7"
    And "the TV" never sees "4 / 7"
    When "Gwen" ends the fight
    Then the server has no fight
    And "Ana" sees "No fight"
    And "Ana" never sees "Ember Wisp"

  Scenario Outline: A spend request reaches the GM down in the fight
    Given a fight is running between "Mira", "Orrin" and the hidden "Ember Wisp"
    And a dozen more Ember Wisps are in the fight
    And "Mira" is a finished character
    And "Ana" opens the table on her phone
    And "Gwen" opens the table on her tablet
    And "Gwen" reads the table in "<language>" on a screen 1024 by 768
    Then "Gwen" has no word of a spend request
    When "Gwen" scrolls to the foot of the fight
    And "Ana" asks to spend a "Spare Vigour"
    Then "Gwen" hears "<one>" without scrolling
    When "Ana" asks to spend a "Spare Vigour"
    Then "Gwen" hears "<two>" without scrolling
    When "Gwen" taps "<two>"
    Then "Gwen" is at the spend requests
    When "Gwen" denies every spend request
    Then "Gwen" has no word of a spend request

    Examples:
      | language | one                 | two                  |
      | en       | See 1 spend request | See 2 spend requests |
      | vi       | Xem 1 yêu cầu tiêu  | Xem 2 yêu cầu tiêu   |

  Scenario: A spend request takes no tap meant for the fight
    Given a fight is running between "Mira", "Orrin" and the hidden "Ember Wisp"
    And "Mira" is a finished character
    And "Ana" opens the table on her phone
    And "Gwen" opens the table on her tablet
    And "Gwen" reads the table in "en" on a screen 1024 by 768
    When "Gwen" readies 3 damage to "Ember Wisp" with the button at the foot of the screen
    And "Ana" asks to spend a "Spare Vigour" and nothing moves under the finger of "Gwen"
    And "Gwen" taps where the damage button was
    Then the server has "Ember Wisp" on 4 Vigour of 7

  Scenario: A spend request shows over an open sheet, and on the other tabs
    Given a fight is running between "Mira", "Orrin" and the hidden "Ember Wisp"
    And a dozen more Ember Wisps are in the fight
    And "Mira" is a finished character
    And "Ana" opens the table on her phone
    And "Gwen" opens the table on her tablet
    And "Gwen" reads the table in "en" on a screen 1024 by 768
    When "Gwen" opens the sheet of "Mira" from down in the fight
    And "Ana" asks to spend a "Spare Vigour"
    Then "Gwen" hears "See 1 spend request" without scrolling
    When "Gwen" opens the "Rules" tab and scrolls to its foot
    Then "Gwen" hears "See 1 spend request" without scrolling

  Scenario: The GM answers a spend request over the fight without losing their place
    Given a fight is running between "Mira", "Orrin" and the hidden "Ember Wisp"
    And "Mira" is a finished character
    And "Ana" opens the table on her phone
    And "Gwen" opens the table on her tablet
    And "Gwen" reads the table in "en" on a screen 1024 by 768
    When "Gwen" readies 3 damage to "Ember Wisp" with the button at the foot of the screen
    And "Ana" asks to spend a "Spare Vigour" and nothing moves under the finger of "Gwen"
    And "Gwen" taps "See 1 spend request" and nothing moves under her finger
    Then "Gwen" is at the spend requests
    When "Gwen" presses Escape
    Then the spend requests of "Gwen" are closed and "See 1 spend request" has the focus
    When "Gwen" opens the spend requests with the keyboard
    Then the focus ring of the spend requests of "Gwen" is drawn inside them
    When "Gwen" presses Escape
    And "Gwen" taps "See 1 spend request" and nothing moves under her finger
    And "Gwen" taps "Approve Mira spending 1 Spare Vigour" and nothing moves under her finger
    Then "Gwen" has no word of a spend request
    When "Ana" asks to spend a "Spare Vigour" and nothing moves under the finger of "Gwen"
    Then the spend requests of "Gwen" are closed

  Scenario Outline: The spend requests open over a creature's sheet
    Given a fight is running between "Mira", "Orrin" and the hidden "Ember Wisp"
    And "Mira" is a finished character
    And "Gwen" opens the table on her tablet
    And "Gwen" reads the table in "en" on a screen <width> by <height>
    When "Gwen" opens the sheet of "Mira" at the top of the page
    And "Ana" asks from afar to spend a Spare Vigour of "Mira"
    And "Gwen" taps "See 1 spend request" by place
    And "Gwen" taps "Approve Mira spending 1 Spare Vigour" by place
    Then "Gwen" has no word of a spend request

    Examples:
      | width | height |
      | 1024  | 768    |
      | 1180  | 820    |

  Scenario: A tap meant for one spend request never answers another
    Given a fight is running between "Mira", "Orrin" and the hidden "Ember Wisp"
    And "Mira" is a finished character
    And "Orrin" is a finished character
    And "Gwen" opens the table on her tablet
    And "Gwen" reads the table in "en" on a screen 1024 by 768
    When "Ana" asks from afar to spend a Spare Vigour of "Mira"
    And "Ben" asks from afar to spend a Spare Vigour of "Orrin"
    And "Gwen" taps "See 2 spend requests" by place
    And "Gwen" aims at "Approve Mira spending 1 Spare Vigour"
    And "Ana" withdraws the spend request of "Mira"
    Then "Gwen" sees "1" spend request waiting
    When "Gwen" taps where they aimed
    Then the server still has the spend request of "Orrin"
    When "Ana" asks from afar to spend a Spare Vigour of "Mira"
    Then "Gwen" sees "2" spend requests waiting
    When "Gwen" aims at "Approve Orrin spending 1 Spare Vigour"
    And "Gwen" taps where they aimed
    Then "Gwen" sees "1" spend request waiting
    When "Gwen" taps where they aimed
    Then the server still has the spend request of "Mira"
    When "Gwen" presses Escape
    Then the spend requests of "Gwen" are closed and "See 1 spend request" has the focus

  Scenario: Spend requests that come and go do not pile up
    Given a fight is running between "Mira", "Orrin" and the hidden "Ember Wisp"
    And "Mira" is a finished character
    And "Orrin" is a finished character
    And "Gwen" opens the table on her tablet
    And "Gwen" reads the table in "en" on a screen 1024 by 768
    And "Gwen" opens the "Crew" tab at the top of the page
    When "Ana" asks from afar to spend a Spare Vigour of "Mira"
    And "Ben" sends and withdraws 15 spend requests for "Orrin"
    And "Ben" asks from afar to spend a Spare Vigour of "Orrin"
    Then "Gwen" sees "2" spend requests waiting
    And "Gwen" has every spend request and the page's start on the screen

  Scenario: A tap is not taken by a spend request that has just moved
    Given a fight is running between "Mira", "Orrin" and the hidden "Ember Wisp"
    And "Mira" is a finished character
    And "Orrin" is a finished character
    And "Gwen" opens the table on her tablet
    And "Gwen" reads the table in "en" on a screen 1024 by 768
    And "Gwen" opens the "Crew" tab at the top of the page
    When "Ben" asks from afar to spend a Spare Vigour of "Orrin"
    Then "Gwen" sees "1" spend request waiting
    When "Ana" sends and withdraws 3 spend requests for "Mira"
    And "Ana" asks from afar to spend a Spare Vigour of "Mira"
    Then "Gwen" sees "2" spend requests waiting
    When "Ben" withdraws the spend request of "Orrin"
    Then "Gwen" sees "1" spend request waiting
    When "Ben" asks from afar to spend a Spare Vigour of "Orrin"
    Then "Gwen" sees "2" spend requests waiting
    When "Gwen" aims at "Approve Mira spending 1 Spare Vigour"
    And "Ana" withdraws the spend request of "Mira" just before "Gwen" taps
    Then "Gwen" has another request's Approve where they aimed
    And the server still has the spend request of "Orrin"

  Scenario: The second tap of a double tap on the last spend request lands on nothing of the fight
    Given a fight is running between "Mira", "Orrin" and the hidden "Ember Wisp"
    And "Mira" is a finished character
    And "Gwen" opens the table on her tablet
    And "Gwen" reads the table in "en" on a screen 1024 by 768
    When "Ana" asks from afar to spend a Spare Vigour of "Mira"
    And "Gwen" taps "See 1 spend request" by place
    And "Gwen" aims at "Approve Mira spending 1 Spare Vigour"
    And "Gwen" taps twice where they aimed, and both taps land on the spend requests
    Then "Gwen" has no word of a spend request

  Scenario Outline: A spend request moves no control of the fight, wherever the GM has scrolled
    Given a fight is running between "Mira", "Orrin" and the hidden "Ember Wisp"
    And "Mira" is a finished character
    And "Orrin" is a finished character
    And "Gwen" opens the table on her tablet
    And "Gwen" reads the table in "en" on a screen <width> by <height>
    Then two spend requests of "Ana" for "Mira" come and go at every scroll and move no control of "Gwen"
    When "Gwen" takes the next turn
    Then two spend requests of "Ben" for "Orrin" come and go at every scroll and move no control of "Gwen"

    Examples:
      | width | height |
      | 1024  | 768    |
      | 1180  | 820    |
