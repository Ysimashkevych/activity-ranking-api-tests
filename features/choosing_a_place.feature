@rankings @places
Feature: Choosing the place to rank
  The UI asks for rankings by location id after the user picks a search suggestion.
  Deep links and other clients can send a city name instead. A name is resolved like this:

  - one or more places with that name (ignoring case and accents): use the most prominent one
    (the provider's first result), and return the others as alternatives for "Not this London?"
  - only partial matches: 409 with the candidates, so the UI can ask instead of guessing
  - no matches: 404

  Background:
    Given the geocoding provider knows about these places:
      | id      | name                | admin1               | country        | country_code | latitude | longitude | timezone         | population |
      | 2643743 | London              | England              | United Kingdom | GB           | 51.50853 | -0.12574  | Europe/London    | 8961989    |
      | 6058560 | London              | Ontario              | Canada         | CA           | 42.98339 | -81.23304 | America/Toronto  | 422324     |
      | 2643734 | Londonderry         | Northern Ireland     | United Kingdom | GB           | 54.9981  | -7.30934  | Europe/London    | 83652      |
      | 2980291 | Saint-Étienne       | Auvergne-Rhône-Alpes | France         | FR           | 45.43389 | 4.39      | Europe/Paris     | 172565     |
      | 6324733 | St. John's          | Newfoundland         | Canada         | CA           | 47.56494 | -52.70931 | America/St_Johns | 99182      |
      | 2636713 | Stratford-upon-Avon | England              | United Kingdom | GB           | 52.19166 | -1.70734  | Europe/London    | 27445      |

  @smoke
  Scenario: A city name with several exact matches uses the most prominent and lists the others
    When I request the rankings by city name "London"
    Then the response status should be 200
    And the rankings should be for "London, United Kingdom"
    And the forecast should have been fetched for latitude 51.50853 and longitude -0.12574
    And the alternatives should be:
      | id      | name   | country |
      | 6058560 | London | Canada  |

  Scenario: A location id takes precedence over a city name
    When I request activity rankings with:
      | locationId | 6058560 |
      | city       | London  |
    Then the response status should be 200
    And the rankings should be for "London, Canada"

  Scenario: A partial city name returns the candidates instead of guessing
    When I request the rankings by city name "Lond"
    Then the response status should be 409
    And the error code should be "AMBIGUOUS_LOCATION"
    And the candidates should be:
      | id      | name        | country        |
      | 2643743 | London      | United Kingdom |
      | 6058560 | London      | Canada         |
      | 2643734 | Londonderry | United Kingdom |
    And the forecast provider should not have been called

  Scenario Outline: City names are accepted however they're typed, including punctuation and accents
    When I request the rankings by city name "<city>"
    Then the response status should be 200
    And the rankings should be for "<place>"

    Examples:
      | city                | place                               |
      | london              | London, United Kingdom              |
      | saint-etienne       | Saint-Étienne, France               |
      | Saint-Étienne       | Saint-Étienne, France               |
      | St. John's          | St. John's, Canada                  |
      | Stratford-upon-Avon | Stratford-upon-Avon, United Kingdom |

  Scenario Outline: A place that doesn't exist is a clear not-found
    When I request activity rankings with:
      | <param> | <value> |
    Then the response status should be 404
    And the error code should be "LOCATION_NOT_FOUND"
    And the forecast provider should not have been called

    Examples:
      | param      | value     |
      | city       | Atlantis  |
      | locationId | 999999999 |

  Scenario Outline: Invalid input is rejected before any provider is called
    When I request activity rankings with:
      | <param> | <value> |
    Then the response status should be 400
    And the error code should be "<code>"
    And the geocoding provider should not have been called

    Examples:
      | param      | value | code                |
      | city       | P     | INVALID_CITY        |
      | locationId | abc   | INVALID_LOCATION_ID |
      | locationId | -5    | INVALID_LOCATION_ID |

  Scenario: A location id or a city is required
    When I request activity rankings with no parameters
    Then the response status should be 400
    And the error code should be "MISSING_LOCATION"
