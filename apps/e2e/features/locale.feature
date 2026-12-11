Feature: Language
  A person reads the workspace in English or Vietnamese. The choice stays with their device.

  Scenario: Switching to Vietnamese sticks after a reload
    When "Pat" opens the workspace on her phone
    Then "Pat" sees "Rulesets & packs"
    When "Pat" switches the language to "Tiếng Việt"
    Then "Pat" sees "Bộ luật & pack"
    And "Pat" reads the page in "vi"
    And "Pat" never sees "Rulesets & packs"
    When "Pat" reloads the page
    Then "Pat" sees "Bộ luật & pack"
    And "Pat" reads the page in "vi"
    And "Pat" never sees "Rulesets & packs"
