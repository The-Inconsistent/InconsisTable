Feature: Where the party is
  The GM runs the game by place: goes to a place that was prepared, or to one nobody thought of, and takes a wrong turn
  back. A place the party has not been shown stays the GM's.

  Background:
    Given "Gwen" runs a room "Ashfall" with the sample d20 rules
    And "Ana" plays "Mira"
    And the codex holds the places "Coast", "Mill" in "Coast" and "Gate" in "Coast"
    And "Gwen" opens the table on her tablet
    And "Ana" opens the table on her phone

  Scenario: The GM goes to a prepared place, on by a shortcut, and back
    Given the place "Mill" shows the NPC "Old miller" to whoever arrives
    When "Gwen" goes to the place "Mill"
    Then "Gwen" sees "The Crew is here"
    And the party is at "Mill"
    And the party can read "Old miller"
    When "Gwen" takes the way "Gate"
    Then the party is at "Gate"
    And "Gwen" sees "Been: Mill"
    When "Gwen" takes back arriving at "Gate"
    Then the party is at "Mill"
    When "Gwen" takes back arriving at "Mill"
    Then "Gwen" sees "The Crew is in no area yet."
    And the party cannot read "Old miller"

  Scenario: The players go somewhere nobody prepared
    Given the party is taken to "Mill"
    When "Gwen" makes the place "Flooded cellar" inside "Mill" and goes there
    Then the party is at "Flooded cellar"
    And "Gwen" sees "Out of here" in GO TO, with "Mill" been to

  Scenario: The GM goes to a place and starts with a scene there
    Given the scene "Ambush on the steps" happens at "Gate"
    And the party is taken to "Mill"
    When "Gwen" goes to the place "Gate", starting with "Ambush on the steps"
    Then the party is at "Gate"
    And the scene "Ambush on the steps" is being played
    And "Gwen" sees "At Gate: nothing revealed"
    And "Gwen" plays "Ambush on the steps" on the page

  Scenario: A fight started in the scene just begun opens the tracker
    Given the sample bestiary is attached to the room
    And a session "One" is running
    And the scene "Ambush on the steps" happens at "Gate"
    And an Ember Wisp waits in the scene "Ambush on the steps"
    When "Gwen" goes to the place "Gate", starting with "Ambush on the steps"
    Then "Gwen" plays "Ambush on the steps" on the page
    When "Gwen" starts the fight of the scene
    Then "Gwen" sees the layer "Fight"

  Scenario: The players walk out of a scene, and it is picked up again later
    Given the scene "Ambush on the steps" happens at "Gate"
    And the scene "The miller's debt" happens at "Mill"
    And the scene "A bell in the night" happens anywhere
    When "Gwen" goes to the place "Gate", starting with "Ambush on the steps"
    And "Gwen" goes to the place "Mill"
    Then the scene "Ambush on the steps" is "waiting"
    When "Gwen" begins the scene "The miller's debt" from here
    And "Gwen" finishes the scene
    Then the scene "The miller's debt" is "done"
    When "Gwen" takes back finishing the scene
    Then the scene "The miller's debt" is "active"
    When "Gwen" begins the scene "A bell in the night", which follows the party
    Then the scene "The miller's debt" is "waiting"
    And the party is at "Mill"
    When "Gwen" goes back to the scene "Ambush on the steps"
    Then the party is at "Gate"
    And the scene "Ambush on the steps" is "active"
    And the scene "A bell in the night" is "waiting"
    When "Gwen" takes back beginning "Ambush on the steps"
    Then the party is at "Mill"
    And the scene "A bell in the night" is "active"
    And the scene "Ambush on the steps" is "waiting"

  Scenario: A room with no places plays its scenes in any order
    Given the scene "A bell in the night" happens anywhere
    And the scene "The vote" happens anywhere
    When "Gwen" begins the scene "The vote" of the room
    Then the scene "The vote" is "active"
    When "Gwen" begins the scene "A bell in the night", which follows the party
    Then the scene "The vote" is "waiting"
    When "Gwen" finishes the scene
    And "Gwen" begins the scene "The vote" of the room
    Then the scene "The vote" is "active"
    And "Gwen" sees "The Crew is in no area yet."

  Scenario: A scene of two places asks where it begins
    Given the scene "Ambush on the steps" happens at "Gate"
    And the scene "Ambush on the steps" happens at "Mill" too
    When "Gwen" begins the scene "Ambush on the steps" at "Mill"
    Then the party is at "Mill"
    And the scene "Ambush on the steps" is "active"

  Scenario: The GM prepares a place and goes there from PREP
    When "Gwen" makes the place "Salt cave" in PREP
    And "Gwen" writes the exit "Follow the draught" to the place "Gate"
    And "Gwen" goes to "Salt cave" from its page
    Then the party is at "Salt cave"
    When "Gwen" takes the way "Follow the draught"
    Then the party is at "Gate"

  Scenario: The GM writes a scene for a place and one that follows the party
    Given the codex holds the adventure "The dig"
    When "Gwen" writes the scene "Ambush on the steps" in "The dig", which happens at "Coast › Gate"
    And "Gwen" writes the scene "A bell in the night" in "The dig", which happens at "Follows the Crew"
    Then "Gwen" finds "Ambush on the steps" at "Gate" on the board
    And "Gwen" finds "A bell in the night" at "Follows the Crew" on the board
    And "Gwen" still finds the place "Gate" while she reorders the scenes

  Scenario: A place sealed under a reader moves the notebook once
    Given the codex holds a handout "Letter" reading "Meet at dawn", for "Mira" alone
    When "Gwen" goes to the place "Mill"
    And "Ana" opens her notebook
    And "Ana" looks at where the party is
    Then "Ana" sees "Where you are"
    When "Gwen" takes back arriving at "Mill"
    And "Ana" marks everything read
    Then "Ana" sees "Nothing new. The archive holds the rest."

  Scenario: The phone shows only the places the players were shown
    When "Gwen" goes to the place "Mill"
    And "Ana" opens her notebook
    And "Ana" looks at where the party is
    Then "Ana" sees "Where you are"
    And "Ana" sees "Mill"
    Given the place "Gate" is written "Someone oiled the hinges."
    And the place "Coast" shows itself to whoever arrives
    And the party is taken to "Gate"
    When the party is taken to "Coast"
    Then "Ana" sees "Where you've been"
    And "Ana" sees "Coast"
    And "Ana" never sees "Gate"
    And "Ana" never sees "Someone oiled the hinges."
    When "Gwen" takes back arriving at "Coast"
    Then "Ana" no longer sees "Coast"
    And "Ana" sees "Mill"
