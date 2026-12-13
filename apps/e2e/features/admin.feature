Feature: The admin console
  The admin opens /admin and types the key the server was started with. Without it the page lists nothing. With it, the
  rooms and the users show, and a room can be looked after from there.

  Scenario: The console asks for the key and refuses a wrong one
    When somebody opens the admin console
    Then the admin sees the prompt for the key
    When the admin unlocks it with a wrong key
    Then "the admin" sees "That key is wrong."
    And the admin sees the prompt for the key

  Scenario: With the key the console lists the rooms and the users
    Given "Warden Ilsabet" runs a room "Emberwatch" that the admin can tell apart
    When somebody opens the admin console
    And the admin unlocks it with the key
    Then the admin sees the rooms and not the prompt
    When the admin filters the rooms for that room
    Then the admin sees that room and its owner
    When the admin opens the Users section
    Then the admin sees that owner among the users

  Scenario: The admin archives a room from the console
    Given "Warden Odric" runs a room "Cinderhall" that the admin can tell apart
    When somebody opens the admin console
    And the admin unlocks it with the key
    And the admin filters the rooms for that room
    And the admin manages that room
    And the admin archives it
    Then "the admin" sees "Archived: the room is read-only."
    And the server has the room archived
