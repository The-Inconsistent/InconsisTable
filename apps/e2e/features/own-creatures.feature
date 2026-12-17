Feature: The GM's own creatures
  The GM writes a creature at the table: from nothing, or from a copy of one a pack brings. It stands in the fight like
  any other, with its ability texts on its sheet, and it goes only when nothing names it any more.

  Background:
    Given "Gwen" runs a room "Fenmarch" with the sample harm rules
    And the sample foes are attached to the room
    And a session "The gate" is running
    And a fight is running with nobody in it
    And "Gwen" opens the table on her tablet

  Scenario: A copy with an ability of its own stands in the fight
    When "Gwen" opens the Fight layer
    And "Gwen" copies "Ogre"
    Then "Gwen" reads that it is a copy of "Ogre" from "Sample p.20"
    When "Gwen" names the creature "Marsh ogre"
    And "Gwen" adds the ability "Drag under" with "Pulls one hero into the water."
    And "Gwen" saves the creature
    Then the room holds "Marsh ogre" with the arms "Claw" and "Maul"
    When "Gwen" closes the creature
    And "Gwen" spawns the picked "Marsh ogre"
    And "Gwen" opens the sheet of "Marsh ogre 1"
    Then "Gwen" reads the ability "Drag under" with "Pulls one hero into the water."
    And "Gwen" reads the ability "Action: Frenzy" by its name alone
    And "Gwen" reads no "Arms" on the sheet

  Scenario: An open creature is saved twice, and keeps its weapons
    Given "Gwen" has a creature "Marsh ogre" of her own
    And "Marsh ogre" stands in the fight
    When "Gwen" opens the Fight layer
    And "Gwen" edits her "Marsh ogre"
    And "Gwen" sets the "Damage" of "Claw" to "9"
    And "Gwen" saves the creature
    And "Gwen" sets the "Damage" of "Claw" to "11"
    And "Gwen" saves the creature
    Then the room holds "Marsh ogre" with the arms "Claw" and "Maul"
    And the room's "Claw" of "Marsh ogre" deals 11

  Scenario: A value that cannot be saved is told at its field
    When "Gwen" opens the Fight layer
    And "Gwen" starts a new creature, a Brute
    And "Gwen" sets its "Hide" to "1.5"
    And "Gwen" taps Save
    Then "Gwen" is at the field "Name"
    When "Gwen" names the creature "Reed troll"
    And "Gwen" presses Escape
    Then "Gwen" still has "Reed troll" in the open creature
    When "Gwen" taps Close once
    Then "Gwen" still has "Reed troll" in the open creature
    When "Gwen" taps Save
    Then "Gwen" is at the field "Hide"
    When "Gwen" sets its "Hide" to "4"
    And "Gwen" saves the creature
    Then the room holds "Reed troll" with no arms

  Scenario: A creature with a weapon that cannot be read is not offered for saving
    Given "Gwen" has a creature "Marsh ogre" of her own
    And the rules read of its "Maul" fails on "Gwen"'s tablet
    When "Gwen" opens the Fight layer
    And "Gwen" edits her "Marsh ogre"
    Then "Gwen" is offered no Save
    When the rules read works again on "Gwen"'s tablet
    And "Gwen" tries to read the creature again
    And "Gwen" names the creature "Old ogre"
    And "Gwen" saves the creature
    Then the room holds "Old ogre" with the arms "Claw" and "Maul"

  Scenario: A creature made on a roster line, which then holds it in the room
    Given the room has a scene "The weir"
    And "Gwen" looks at the scene "The weir" in Prep
    When "Gwen" adds creatures to the scene
    And "Gwen" starts a new creature, a Brute
    And "Gwen" names the creature "Reed troll"
    And "Gwen" saves the creature
    And "Gwen" closes the creature
    And "Gwen" saves the line
    Then "Gwen" sees "1 × Reed troll"
    When "Gwen" changes the line of "Reed troll"
    And "Gwen" edits the creature on the line
    And "Gwen" deletes the creature
    Then "Gwen" sees "Reed troll is still used by The weir"
    Given the scene "The weir" has no lines
    When "Gwen" deletes the creature
    Then the room holds no creature written at the table

  Scenario: The owner of a room without a GM writes one too
    Given "Olga" owns a room "Hearthfen" with the sample harm rules and no GM
    And the sample foes are attached to the room
    And "Ana" plays "Lyra"
    And "Olga" opens the table on her phone
    And "Ana" opens the table on her phone
    When "Olga" starts a session
    And "Olga" starts a fight on her phone
    And "Ana" looks at running the table
    Then "Ana" sees "Add creatures"
    And "Ana" is offered no new creature
    When "Olga" starts a new creature, a Brute
    And "Olga" names the creature "Reed troll"
    And "Olga" saves the creature
    Then the room holds "Reed troll" with no arms
