Feature: Handing a room on
  The owner offers the room to a member, who accepts. With a GM the new owner takes the GM seat, so the offer is for
  GMs and co-GMs. Without a GM there are only players, and any of them can take the room over.

  Scenario: Without a GM the owner offers the room to a player, who accepts
    Given "Olga" runs a room "Hearth" without a GM
    And "Ana" plays "Lyra"
    When "Olga" opens the table on her tablet
    And "Olga" opens the Party tab of the running table
    And "Olga" offers the room to "Ana"
    Then "Olga" sees "Waiting for Ana to accept the campaign."
    When "Ana" opens the table on her phone
    And "Ana" chooses "Accept and take over"
    Then the server has "Ana" owning the room from a player seat

  Scenario: With a GM the offer is for a co-GM and never a player
    Given "Olga" runs a room "Hearth"
    And "Ana" plays "Lyra"
    And "Cole" is a co-GM who only runs the fights
    When "Olga" opens the table on her tablet
    And "Olga" shows the Party tab
    Then "Olga" can offer the room to "Cole" and not to "Ana"

  Scenario: A former owner with no character can be offered the room back and accept it
    Given "Olga" runs a room "Hearth" without a GM
    And "Ana" plays "Lyra"
    And "Olga" has handed the room to "Ana"
    When "Olga" opens the waiting screen on her phone
    And "Ana" offers the room back to "Olga" from elsewhere
    And "Olga" chooses "Accept and take over"
    Then the server has "Olga" owning the room from a player seat

  Scenario: Without a GM a member with no character is told to ask the owner
    Given "Olga" runs a room "Hearth" without a GM
    And "Ana" plays "Lyra"
    And "Olga" has handed the room to "Ana"
    When "Olga" opens the waiting screen on her phone
    Then "Olga" sees "No character yet. Ask the campaign owner."

  Scenario: A former owner with no character can leave
    Given "Olga" runs a room "Hearth" without a GM
    And "Ana" plays "Lyra"
    And "Olga" has handed the room to "Ana"
    When "Olga" opens the waiting screen on her phone
    And "Olga" chooses "Leave this table"
    And "Olga" chooses "Leave this table: tap again"
    Then "Ana" no longer has "Olga" at the table

  Scenario: With a GM a member with no character is still only told to ask the GM
    Given "Olga" runs a room "Hearth"
    And "Cole" is a co-GM who only runs the fights
    And "Cole" is made a player
    When "Cole" opens the waiting screen on their phone
    Then "Cole" sees "No character yet. Ask your GM."
    And "Cole" has no way to leave from there
