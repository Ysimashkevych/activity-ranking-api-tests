@open-meteo
Feature: Open-Meteo forecast integration
  The API gets its weather from Open-Meteo. In this suite Open-Meteo is replaced by a
  local stub, so we can control the weather, inject failures and check what was asked for.

  Background:
    Given the geocoding provider knows about these places:
      | id      | name     | admin1               | country        | country_code | latitude | longitude | timezone      | population |
      | 3027301 | Chamonix | Auvergne-Rhône-Alpes | France         | FR           | 45.92375 | 6.86933   | Europe/Paris  | 8906       |
    And the weather in "Chamonix" is mild and dry all week

  @smoke
  Scenario: The forecast is requested for the chosen place, 7 days ahead
    When I request activity rankings for location 3027301
    Then the response status should be 200
    And the forecast provider should have been called once
    And the forecast request should be for latitude 45.92375 and longitude 6.86933
    And the forecast request should ask for 7 days of daily data
    And the forecast request should use the timezone "Europe/Paris"
    And the forecast request should include the daily variables:
      | weather_code       |
      | temperature_2m_max |
      | temperature_2m_min |
      | precipitation_sum  |
      | snowfall_sum       |
      | wind_speed_10m_max |
      | wind_gusts_10m_max |

  Scenario: Units are pinned so reasons are consistent
    When I request activity rankings for location 3027301
    Then the forecast request should not override the default metric units

  Scenario: Ranking by city name looks the place up before fetching the forecast
    When I request activity rankings for "Chamonix"
    Then the response status should be 200
    And the geocoding provider should have been asked for "Chamonix"
    And the forecast request should be for latitude 45.92375 and longitude 6.86933

  Scenario: A failing forecast provider is reported as an upstream error
    Given the forecast provider responds with status 500
    When I request activity rankings for location 3027301
    Then the response status should be 502
    And the error code should be "UPSTREAM_ERROR"
    And the error message should not leak provider internals

  Scenario: Open-Meteo rejecting the request is not passed through as the client's fault
    Given the forecast provider responds with status 400 and reason "Cannot initialize WeatherVariable from invalid String value"
    When I request activity rankings for location 3027301
    Then the response status should be 502
    And the error code should be "UPSTREAM_ERROR"
    And the error message should not leak provider internals

  Scenario: A slow forecast provider times out instead of hanging the client
    Given the forecast provider takes 15 seconds to respond
    When I request activity rankings for location 3027301
    Then the response status should be 504
    And the error code should be "UPSTREAM_TIMEOUT"
    And the response should arrive within 11 seconds

  Scenario: A malformed forecast is not turned into made-up rankings
    Given the forecast provider returns a body that is not valid JSON
    When I request activity rankings for location 3027301
    Then the response status should be 502
    And the error code should be "UPSTREAM_ERROR"

  Scenario: A forecast with fewer than 7 days is rejected rather than silently truncated
    Given the forecast provider only returns 5 days
    When I request activity rankings for location 3027301
    Then the response status should be 502
    And the error code should be "UPSTREAM_ERROR"

  Scenario: Missing values for a day still produce a ranking for that day
    Given the forecast provider returns no snowfall value for day 3
    When I request activity rankings for location 3027301
    Then the response status should be 200
    And the rankings should cover 7 consecutive days starting from the first forecast day

  Scenario: A failing geocoding provider is reported as an upstream error
    Given the geocoding provider responds with status 503
    When I search for locations matching "Chamonix"
    Then the response status should be 502
    And the error code should be "UPSTREAM_ERROR"

  @nfr
  Scenario: Rankings come back quickly when Open-Meteo is healthy
    When I request activity rankings for location 3027301
    Then the response status should be 200
    And the response should arrive within 2 seconds

  @live
  Scenario: Smoke test against the real Open-Meteo
    Given the API is wired to the real Open-Meteo
    When I search for locations matching "Edinburgh"
    Then the response status should be 200
    And the location results should include "Edinburgh, United Kingdom"
