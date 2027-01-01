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

  Scenario: A crowded fight shrinks to fit a small TV
    Given "Gwen" runs a room "Ashfall" with the sample skirmish rules
    And five players play under long names
    And a session "The sealed door" is running
    When the TV joins the table
    And a fight breaks out between the five and 12 lines of "Ash Hound"
    And every foe starts 4 conditions
    And the TV's screen is 1280 by 720
    Then the TV shows all 17 in the fight without scrolling
    And the TV says nothing about rows not shown

  Scenario: A fight too large for the TV says how many it leaves out, and keeps who is acting on screen
    Given "Gwen" runs a room "Ashfall" with the sample skirmish rules
    And five players play under long names
    And a session "The sealed door" is running
    When the TV joins the table
    And a fight breaks out between the five and 50 lines of "Ash Hound"
    And 3 more of "Iron Warden" join unseen
    And it is the turn of "Ash Hound 50"
    And the TV's screen is 1280 by 720
    Then the TV shows who is acting and says how many of the 55 it was sent are not shown
    And "the TV" never sees "Iron Warden"

  Scenario: The longest name takes at most two lines of the TV's header
    Given "Gwen" runs a room "Ashfall" with the sample skirmish rules
    And "Ana" plays a character with a name of 100 letters
    And "Orrin", "Tamsin", "Bertrand" and "Isolde" have players too
    And a session "The sealed door" is running
    When the TV joins the table
    And a fight breaks out between the five and 6 lines of "Ash Hound"
    And it is the turn of "Wilhelmina"
    And the TV's screen is 1280 by 720
    Then the TV's turn line is at most two lines
    And the TV shows all 11 in the fight without scrolling

  Scenario: The TV never breaks a name inside a word, beside the word that says it acts
    Given "Gwen" runs a room "Ashfall" with the sample skirmish rules
    And "Ana" plays "Quartermistress Wilhelmina Oakenfield"
    And "Orrin", "Tamsin", "Bertrand" and "Isolde" have players too
    And a session "The sealed door" is running
    When the TV joins the table
    And a fight breaks out between the five and 6 lines of "Ash Hound"
    And it is the turn of "Quartermistress"
    And the TV's screen is 1280 by 720
    Then every word of a name on the TV is whole
    And the TV shows all 11 in the fight without scrolling

  Scenario: A 4K TV draws the fight twice as large
    Given "Gwen" runs a room "Ashfall" with the sample skirmish rules
    And "Ana" plays "Mira"
    And "Orrin", "Tamsin", "Bertrand" and "Isolde" have players too
    And a session "The sealed door" is running
    When the TV joins the table
    And a fight breaks out between the five and 6 lines of "Ash Hound"
    And the TV's screen is 3840 by 2160
    Then the TV's turn line and names are at least 180 and 72 pixels
    And the TV shows all 11 in the fight without scrolling

  Scenario: A rename in a big fight is shown without measuring the whole TV again and again
    Given "Gwen" runs a room "Ashfall" with the sample skirmish rules
    And "Ana" plays "Mira"
    And "Orrin", "Tamsin", "Bertrand" and "Isolde" have players too
    And a session "The sealed door" is running
    When the TV joins the table
    And a fight breaks out between the five and 19 lines of "Ash Hound"
    And the TV's measurements are counted
    And "Ash Hound 7" is renamed "Old Grey"
    Then the TV measured itself at most 6 times
    And the TV shows all 24 in the fight without scrolling

  Scenario: A lopsided fight gives the larger side the spare width
    Given "Gwen" runs a room "Ashfall" with the sample skirmish rules
    And "Ana" plays "Mira"
    And "Orrin", "Tamsin", "Bertrand" and "Isolde" have players too
    And a session "The sealed door" is running
    When the TV joins the table
    And a fight breaks out between the five and 30 lines of "Ash Hound"
    And the TV's screen is 1280 by 720
    Then the TV shows all 35 in the fight without scrolling

  Scenario: Conditions added to a fight too large for the TV show live as they do after a reload
    Given "Gwen" runs a room "Ashfall" with the sample skirmish rules
    And "Ana" plays "Mira"
    And "Orrin", "Tamsin", "Bertrand" and "Isolde" have players too
    And a session "The sealed door" is running
    When the TV joins the table
    And the TV's screen is 1280 by 720
    And a fight breaks out between the five and 45 lines of "Ash Hound"
    And every foe starts 4 conditions
    Then the TV shows as many rows as it does after a reload

  Scenario: Conditions ended in a fight too large for the TV show live as they do after a reload
    Given "Gwen" runs a room "Ashfall" with the sample skirmish rules
    And "Ana" plays "Mira"
    And "Orrin", "Tamsin", "Bertrand" and "Isolde" have players too
    And a session "The sealed door" is running
    When the TV joins the table
    And the TV's screen is 1280 by 720
    And a fight breaks out between the five and 45 lines of "Ash Hound"
    And every foe starts 4 conditions
    And the TV is opened again
    And every foe stops 4 conditions
    Then the TV shows as many rows as it does after a reload

  Scenario: A change that draws nothing new on the TV measures nothing
    Given "Gwen" runs a room "Ashfall" with the sample skirmish rules
    And "Ana" plays "Mira"
    And "Orrin", "Tamsin", "Bertrand" and "Isolde" have players too
    And a session "The sealed door" is running
    And the table has read "The harbour ledger" and watches the clock "The tide comes in"
    When the TV joins the table
    And a fight breaks out between the five and 19 lines of "Ash Hound"
    And the TV's measurements are counted
    And "The harbour ledger" is held up to the table
    Then "The harbour ledger" covers the whole TV
    And the TV measured itself 0 times

  Scenario: The next session opens on the last recap, over the place the party is at
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And "Ana" plays "Mira"
    And the codex holds the places "Coast", "Mill" in "Coast" and "Gate" in "Coast"
    And the party is taken to "Mill"
    And everyone may read about "Mill"
    And a session "The sealed door" is running
    And the session ends with the recap "We opened the sealed door"
    And a session "Below the mill" is running
    When the TV joins the table
    Then "the TV" sees "We opened the sealed door"
    And "the TV" sees "Mill"
