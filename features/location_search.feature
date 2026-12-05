@locations
Feature: Location search
  As a user typing into the location box
  I want suggestions while I type a city or town name
  So that I can pick the exact place I mean before asking for activity rankings

  Matching (prefix, case, accents) and ordering by prominence are done by Open-Meteo's
  geocoding API, so they are not re-tested here. These scenarios cover what our API adds:
  input handling, the response shape and the size of the suggestion list.

  Background:
    Given the geocoding provider knows about these places:
      | id      | name        | admin1           | country        | country_code | latitude  | longitude | timezone          | population |
      | 2643743 | London      | England          | United Kingdom | GB           | 51.50853  | -0.12574  | Europe/London     | 8961989    |
      | 6058560 | London      | Ontario          | Canada         | CA           | 42.98339  | -81.23304 | America/Toronto   | 422324     |
      | 3458449 | Londrina    | Paraná           | Brazil         | BR           | -23.31028 | -51.16278 | America/Sao_Paulo | 575377     |
      | 2643734 | Londonderry | Northern Ireland | United Kingdom | GB           | 54.9981   | -7.30934  | Europe/London     | 83652      |

  @smoke
  Scenario: A partial name returns every possible match, in the provider's order, with enough detail to tell them apart
    When I search for locations matching "Lond"
    Then the response status should be 200
    And the response should match the location search contract
    And the location results should be, in order:
      | id      | name        | region           | country        |
      | 2643743 | London      | England          | United Kingdom |
      | 3458449 | Londrina    | Paraná           | Brazil         |
      | 6058560 | London      | Ontario          | Canada         |
      | 2643734 | Londonderry | Northern Ireland | United Kingdom |

  Scenario: Surrounding whitespace is trimmed before the provider is asked
    When I search for locations matching "  Lond  "
    Then the response status should be 200
    And the geocoding provider should have been asked for "Lond"

  Scenario: No matches is an empty list, not an error
    When I search for locations matching "Xyzzyville"
    Then the response status should be 200
    And the location results should be empty

  Scenario: The suggestion list is capped at 5 to keep the dropdown usable
    Given the geocoding provider knows 12 places starting with "San"
    When I search for locations matching "San"
    Then the response status should be 200
    And there should be 5 location results

  Scenario Outline: Queries too short to be useful are rejected without calling the provider
    When I search for locations matching "<query>"
    Then the response status should be 400
    And the error code should be "INVALID_QUERY"
    And the geocoding provider should not have been called

    Examples:
      | query |
      | P     |
      |       |

  Scenario: The query parameter is required
    When I call the location search without a query
    Then the response status should be 400
    And the error code should be "INVALID_QUERY"

  Scenario: A failing geocoding provider is reported as an upstream error
    Given the geocoding provider responds with status 503
    When I search for locations matching "Lond"
    Then the response status should be 502
    And the error code should be "UPSTREAM_ERROR"
    And the error response should not leak provider internals
