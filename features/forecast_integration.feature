@open-meteo
Feature: Open-Meteo integration
  The API gets places and weather from Open-Meteo. In this suite Open-Meteo is replaced by a
  local stub, so the scenarios can set the weather, inject failures and check what was asked for.

  Background:
    Given the geocoding provider knows about these places:
      | id      | name     | admin1               | country | country_code | latitude | longitude | timezone     | population |
      | 3027301 | Chamonix | Auvergne-Rhône-Alpes | France  | FR           | 45.92375 | 6.86933   | Europe/Paris | 8906       |

  @smoke
  Scenario: The forecast is requested for the chosen place, for 7 days, in its local time
    When I pick "Chamonix" and request its rankings
    Then the response status should be 200
    And the forecast should have been fetched for latitude 45.92375 and longitude 6.86933
    And the forecast request should cover 7 days in the timezone "Europe/Paris"
    And the forecast request should include the daily variables:
      | weather_code       |
      | temperature_2m_max |
      | temperature_2m_min |
      | precipitation_sum  |
      | snowfall_sum       |
      | wind_speed_10m_max |
      | wind_gusts_10m_max |

  Scenario Outline: Open-Meteo errors are reported as upstream errors, without its internals
    Given the forecast provider responds with status <status> and reason "<reason>"
    When I pick "Chamonix" and request its rankings
    Then the response status should be 502
    And the error code should be "UPSTREAM_ERROR"
    And the error response should not leak provider internals

    Examples:
      | status | reason                                                      |
      | 500    | Internal Server Error                                       |
      | 400    | Cannot initialize WeatherVariable from invalid String value |

  Scenario Outline: A geocoding outage is an upstream error, not "place not found"
    Given the geocoding provider responds with status 503
    When I request activity rankings with:
      | <param> | <value> |
    Then the response status should be 502
    And the error code should be "UPSTREAM_ERROR"
    And the error response should not leak provider internals

    Examples:
      | param      | value    |
      | locationId | 3027301  |
      | city       | Chamonix |

  Scenario: A slow forecast provider times out instead of hanging the client
    Given the forecast provider takes 15 seconds to respond
    When I pick "Chamonix" and request its rankings
    Then the response status should be 504
    And the error code should be "UPSTREAM_TIMEOUT"
    And the response should arrive within 11 seconds

  Scenario: A malformed forecast is not turned into made-up rankings
    Given the forecast provider returns a body that is not valid JSON
    When I pick "Chamonix" and request its rankings
    Then the response status should be 502
    And the error code should be "UPSTREAM_ERROR"

  Scenario: A forecast with fewer than 7 days is rejected rather than silently truncated
    Given the forecast provider only returns 5 days
    When I pick "Chamonix" and request its rankings
    Then the response status should be 502
    And the error code should be "UPSTREAM_ERROR"

  Scenario: A missing value for one day still gives sensible rankings for that day
    Given the forecast provider returns no snowfall value for day 3
    When I pick "Chamonix" and request its rankings
    Then the response status should be 200
    And the rankings should be well-formed

  @live
  Scenario: Rankings work end to end against the real Open-Meteo
    Given the API is wired to the real Open-Meteo
    When I request the rankings by city name "Paris"
    Then the response status should be 200
    And the rankings should be for "Paris, France"
    And the rankings should be well-formed
