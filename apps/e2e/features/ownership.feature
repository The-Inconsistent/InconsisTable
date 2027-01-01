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
