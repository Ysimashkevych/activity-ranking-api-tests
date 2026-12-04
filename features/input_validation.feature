@rankings @validation
Feature: Choosing the place to rank
  Rankings can be asked for by the id of a search result (what the UI sends after the
  user picks a suggestion) or by a free-text city name (deep links, other clients).
  A free-text name must resolve to exactly one place, otherwise the client is told why
  so it can show suggestions instead of the wrong town's weather.

  Background:
    Given the geocoding provider knows about these places:
      | id      | name        | admin1           | country        | country_code | latitude | longitude | timezone        | population |
      | 2643743 | London      | England          | United Kingdom | GB           | 51.50853 | -0.12574  | Europe/London   | 8961989    |
      | 6058560 | London      | Ontario          | Canada         | CA           | 42.98339 | -81.23304 | America/Toronto | 383822     |
      | 2643734 | Londonderry | Northern Ireland | United Kingdom | GB           | 54.9981  | -7.30934  | Europe/London   | 83652      |
      | 2988507 | Paris       | Île-de-France    | France         | FR           | 48.85341 | 2.3488    | Europe/Paris    | 2138551    |
    And the weather everywhere is mild and dry all week

  Scenario: A unique city name is resolved and ranked
    When I request activity rankings for "Paris"
    Then the response status should be 200
    And the ranked location should be "Paris, France"

  Scenario: An ambiguous city name returns the candidates to choose from
    When I request activity rankings for "London"
    Then the response status should be 409
    And the error code should be "AMBIGUOUS_LOCATION"
    And the candidates should include:
      | id      | name   | country        |
      | 2643743 | London | United Kingdom |
      | 6058560 | London | Canada         |
    And the forecast provider should not have been called

  Scenario: A partial city name is treated as ambiguous rather than guessed
    When I request activity rankings for "Lond"
    Then the response status should be 409
    And the error code should be "AMBIGUOUS_LOCATION"
    And the candidates should include:
      | id      | name        | country        |
      | 2643743 | London      | United Kingdom |
      | 6058560 | London      | Canada         |
      | 2643734 | Londonderry | United Kingdom |

  Scenario: An unknown city is a clear not-found
    Given the geocoding provider has no match for "Atlantis"
    When I request activity rankings for "Atlantis"
    Then the response status should be 404
    And the error code should be "LOCATION_NOT_FOUND"
    And the forecast provider should not have been called

  Scenario: An unknown location id is a clear not-found
    When I request activity rankings for location 999999999
    Then the response status should be 404
    And the error code should be "LOCATION_NOT_FOUND"

  Scenario: The location id wins when both id and city are sent
    When I request activity rankings with:
      | locationId | 6058560 |
      | city       | Paris   |
    Then the response status should be 200
    And the ranked location should be "London, Canada"

  Scenario Outline: Invalid input is rejected before any provider is called
    When I request activity rankings with:
      | <param> | <value> |
    Then the response status should be 400
    And the error code should be "<code>"
    And the forecast provider should not have been called

    Examples:
      | param      | value                     | code                |
      | city       | P                         | INVALID_CITY        |
      | city       | <script>alert(1)</script> | INVALID_CITY        |
      | locationId | abc                       | INVALID_LOCATION_ID |
      | locationId | -5                        | INVALID_LOCATION_ID |

  Scenario: A very long city name is rejected
    When I request activity rankings for a city name 201 characters long
    Then the response status should be 400
    And the error code should be "INVALID_CITY"

  Scenario: Either a location id or a city is required
    When I request activity rankings with no parameters
    Then the response status should be 400
    And the error code should be "MISSING_LOCATION"

  Scenario: Errors are machine-readable and safe to show to a user
    When I request activity rankings with no parameters
    Then the response should match the "error" schema
    And the response content type should be JSON
