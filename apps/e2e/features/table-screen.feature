Feature: The table screen
  The TV joins by a screen token and shows the table to everyone in the room.

  Scenario: The TV joins and shows the party
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And "Ana" plays "Mira"
    And a session "The sealed door" is running
    When the TV joins the table
    Then "the TV" sees "Mira"

  Scenario: The TV only shows, it has nothing to press or type in
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And "Ana" plays "Mira"
    And a session "The sealed door" is running
    When the TV joins the table
    Then "the TV" sees "Mira"
    And the TV has no control to press or type in

  Scenario: Revoking the screens signs the TV out
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And "Ana" plays "Mira"
    And a session "The sealed door" is running
    When the TV joins the table
    Then "the TV" sees "Mira"
    When "Gwen" revokes the table screens on her tablet
    Then the TV is dropped from the table
    And "the TV" never sees "Mira"
    And the server counts no table screens

  Scenario Outline: A whole fight fits the TV, both sides at once
    Given "Gwen" runs a room "Ashfall" with the sample <rules> rules
    And "Ana" plays "Mira"
    And "Orrin", "Tamsin", "Bertrand" and "Isolde" have players too
    And a session "The sealed door" is running
    And the table has read "The harbour ledger" and watches the clock "The tide comes in"
    When the TV joins the table in "<language>"
    Then "the TV" sees "The harbour ledger"
    When a fight breaks out between the five and 6 lines of "<foe>"
    Then the TV shows all 11 in the fight without scrolling
    And the TV shows the fight and nothing that waits for its end
    When it is the turn of "Mira"
    Then the TV says "<turn>" in its largest type
    And the TV shows all 11 in the fight without scrolling
    When the fight is over
    Then "the TV" sees "The harbour ledger"
    And "the TV" sees "The tide comes in"

    Examples:
      | rules    | foe        | language | turn                |
      | skirmish | Ash Hound  | en       | Mira is acting      |
      | skirmish | Ash Hound  | vi       | Mira đang hành động |
      | d20      | Ember Wisp | en       | Mira is acting      |

  Scenario: A fight between two sides stands in two columns on the TV
    Given "Gwen" runs a room "Ashfall" with the sample skirmish rules
    And "Ana" plays "Mira"
    And "Orrin", "Tamsin", "Bertrand" and "Isolde" have players too
    And a session "The sealed door" is running
    When the TV joins the table
    And a fight breaks out between the five and 6 lines of "Ash Hound"
    Then the TV shows "Wardens" and "Raiders" side by side

  Scenario: The spotlight covers the fight on the TV
    Given "Gwen" runs a room "Ashfall" with the sample skirmish rules
    And "Ana" plays "Mira"
    And "Orrin", "Tamsin", "Bertrand" and "Isolde" have players too
    And a session "The sealed door" is running
    And the table has read "The harbour ledger" and watches the clock "The tide comes in"
    When the TV joins the table
    And a fight breaks out between the five and 6 lines of "Ash Hound"
    And "The harbour ledger" is held up to the table
    Then "The harbour ledger" covers the whole TV

  Scenario: The X-Card covers the fight on the TV
    Given "Gwen" runs a room "Ashfall" with the sample skirmish rules
    And "Ana" plays "Mira"
    And "Orrin", "Tamsin", "Bertrand" and "Isolde" have players too
    And a session "The sealed door" is running
    And "Ana" opens the table on her phone
    When the TV joins the table
    And a fight breaks out between the five and 6 lines of "Ash Hound"
    And "Ana" touches the X-Card
    Then "X-Card" covers the whole TV

  Scenario: The TV says a hidden creature acts without naming it, and that a Test is in progress
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And "Ana" holds the built character "Mira"
    And "Ben" plays "Orrin"
    And a session "The sealed door" is running
    And a fight is running between "Mira", "Orrin" and the hidden "Ember Wisp"
    And "Gwen" opens the table on her tablet
    When the TV joins the table
    Then the TV says "No one has the turn" in its largest type
    When "Gwen" moves the fight on to the next turn
    Then the TV says "Mira is acting" in its largest type
    When "Gwen" moves the fight on to the next turn
    And "Gwen" moves the fight on to the next turn
    Then the TV says "Someone unseen is acting" in its largest type
    And "the TV" never sees "Ember Wisp"
    When "Gwen" calls an Ability check on "Mira" for "Strength" against a DC of 17
    Then "the TV" sees "Test in progress"
    And the TV shows all 2 in the fight without scrolling
    And "the TV" never sees "17"
