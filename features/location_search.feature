@locations
Feature: Location search
  As a user typing into the location box
  I want suggestions while I type a city or town name
  So that I can pick the exact place I mean before asking for activity rankings

  The front end calls this endpoint on every keystroke (debounced), so it must be
  fast, forgiving about case/whitespace and never error just because nothing matched.

  Background:
    Given the geocoding provider knows about these places:
      | id      | name        | admin1          | country        | country_code | latitude | longitude | timezone            | population |
      | 2643743 | London      | England         | United Kingdom | GB           | 51.50853 | -0.12574  | Europe/London       | 8961989    |
      | 6058560 | London      | Ontario         | Canada         | CA           | 42.98339 | -81.23304 | America/Toronto     | 383822     |
      | 2643734 | Londonderry | Northern Ireland | United Kingdom | GB           | 54.9981  | -7.30934  | Europe/London       | 83652      |
      | 2988507 | Paris       | Île-de-France   | France         | FR           | 48.85341 | 2.3488    | Europe/Paris        | 2138551    |
      | 2660646 | Zürich      | Zurich          | Switzerland    | CH           | 47.36667 | 8.55      | Europe/Zurich       | 341730     |

  @smoke
  Scenario: Searching by a full city name returns that city
    When I search for locations matching "Paris"
    Then the response status should be 200
    And the response should match the "locationSearch" schema
    And the first location result should be "Paris, France"

  @smoke
  Scenario: A partial name returns every possible match
    When I search for locations matching "Lond"
    Then the response status should be 200
    And the location results should include:
      | name        | country        |
      | London      | United Kingdom |
      | London      | Canada         |
      | Londonderry | United Kingdom |

  Scenario: Results carry enough detail to tell places with the same name apart
    When I search for locations matching "London"
    Then every location result should have a name, country, country code, coordinates and timezone
    And the location results should include:
      | name   | region  | country        |
      | London | England | United Kingdom |
      | London | Ontario | Canada         |

  Scenario: More populous places are suggested first
    When I search for locations matching "London"
    Then the first location result should be "London, United Kingdom"

  Scenario Outline: Search is forgiving about how the name is typed
    When I search for locations matching "<typed>"
    Then the response status should be 200
    And the location results should include "<expected>"

    Examples:
      | typed      | expected               |
      | paris      | Paris, France          |
      | PARIS      | Paris, France          |
      | Zürich     | Zürich, Switzerland    |
      | Zurich     | Zürich, Switzerland    |

  Scenario: Leading and trailing whitespace is ignored
    When I search for locations matching "  Paris  "
    Then the response status should be 200
    And the location results should include "Paris, France"
    And the geocoding provider should have been asked for "Paris"

  Scenario: No matches is an empty list, not an error
    Given the geocoding provider has no match for "Xyzzyville"
    When I search for locations matching "Xyzzyville"
    Then the response status should be 200
    And the location results should be empty

  Scenario: Suggestions are capped so the dropdown stays usable
    Given the geocoding provider returns 25 places matching "San"
    When I search for locations matching "San"
    Then the response status should be 200
    And there should be at most 10 location results

  Scenario Outline: Queries too short to be useful are rejected without calling the provider
    When I search for locations matching "<query>"
    Then the response status should be 400
    And the error code should be "INVALID_QUERY"
    And the geocoding provider should not have been called

    Examples:
      | query |
      | P     |
      | 1     |

  Scenario: A blank query is rejected
    When I search for locations matching "   "
    Then the response status should be 400
    And the error code should be "INVALID_QUERY"
    And the geocoding provider should not have been called

  Scenario: The query parameter is required
    When I call the location search without a query
    Then the response status should be 400
    And the error code should be "INVALID_QUERY"
