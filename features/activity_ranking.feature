@rankings
Feature: Activity rankings for the next 7 days
  As a user who has chosen a place
  I want each of the next 7 days to rank Skiing, Surfing, Outdoor sightseeing and Indoor sightseeing
  So that I can plan what to do on which day

  Rankings are asserted on relative order and on the reasons given, not on exact scores,
  so the scoring algorithm can be tuned without rewriting the spec.

  Background:
    Given the geocoding provider knows about these places:
      | id      | name     | admin1               | country        | country_code | latitude | longitude | timezone      | population |
      | 2643743 | London   | England              | United Kingdom | GB           | 51.50853 | -0.12574  | Europe/London | 8961989    |
      | 3027301 | Chamonix | Auvergne-Rhône-Alpes | France         | FR           | 45.92375 | 6.86933   | Europe/Paris  | 8906       |
      | 2641589 | Newquay  | England              | United Kingdom | GB           | 50.41557 | -5.07319  | Europe/London | 20342      |

  @smoke
  Scenario: Rankings cover 7 days and all four activities
    Given the weather in "London" is mild and dry all week
    When I request activity rankings for location 2643743
    Then the response status should be 200
    And the response should match the "activityRankings" schema
    And the rankings should cover 7 consecutive days starting from the first forecast day
    And every day should rank exactly these activities:
      | SKIING              |
      | SURFING             |
      | OUTDOOR_SIGHTSEEING |
      | INDOOR_SIGHTSEEING  |

  Scenario: The response says which place the rankings are for
    Given the weather in "London" is mild and dry all week
    When I request activity rankings for location 2643743
    Then the ranked location should be "London, United Kingdom"
    And the ranked location timezone should be "Europe/London"

  Scenario: Each day is ordered from most to least suitable
    Given the weather in "London" is mild and dry all week
    When I request activity rankings for location 2643743
    Then on every day the ranks should run 1 to 4 with no gaps or ties
    And on every day the activities should be ordered by score, highest first
    And every score should be between 0 and 100

  Scenario: The suitability label agrees with the score
    Given the weather in "London" is mild and dry all week
    When I request activity rankings for location 2643743
    Then every suitability label should match its score band:
      | label     | min | max |
      | EXCELLENT | 75  | 100 |
      | GOOD      | 50  | 74  |
      | FAIR      | 25  | 49  |
      | POOR      | 0   | 24  |

  Scenario: Every ranking explains itself in plain language
    Given the weather in "London" is mild and dry all week
    When I request activity rankings for location 2643743
    Then every ranking should give at least one reason
    And no reason should expose raw weather codes or field names

  Scenario Outline: The best activity follows the weather
    Given every day in "<place>" has this forecast:
      | weather   | max temp | min temp | precipitation | snowfall | wind   | gusts   |
      | <weather> | <max>    | <min>    | <rain>        | <snow>   | <wind> | <gusts> |
    When I request activity rankings for "<place>"
    Then on every day "<best>" should be ranked first
    And on every day "<poor>" should be rated "POOR"
    And the "<best>" reasons should mention "<reason>"

    # "poor" is an activity no sensible algorithm would recommend in that weather;
    # the order of the middle of the table is deliberately left open
    Examples: Clear-cut weather
      | place    | weather       | max | min | rain | snow | wind | gusts | best                | poor                | reason |
      | Chamonix | heavy snow    | -4  | -11 | 18   | 25   | 12   | 25    | SKIING              | SURFING             | snow   |
      | London   | clear sky     | 22  | 13  | 0    | 0    | 9    | 18    | OUTDOOR_SIGHTSEEING | SKIING              | 22°C   |
      | London   | heavy rain    | 11  | 7   | 32   | 0    | 48   | 85    | INDOOR_SIGHTSEEING  | OUTDOOR_SIGHTSEEING | rain   |
      | Newquay  | partly cloudy | 17  | 12  | 0    | 0    | 32   | 45    | SURFING             | SKIING              | wind   |

  Scenario: Skiing is poor when there is no snow, however nice the day
    Given every day in "London" has this forecast:
      | weather   | max temp | min temp | precipitation | snowfall | wind | gusts |
      | clear sky | 26       | 15       | 0             | 0        | 6    | 12    |
    When I request activity rankings for "London"
    Then on every day "SKIING" should be rated "POOR"
    And the "SKIING" reasons should mention "snow"

  Scenario: Thunderstorms make every outdoor activity poor
    Given every day in "Newquay" has this forecast:
      | weather      | max temp | min temp | precipitation | snowfall | wind | gusts |
      | thunderstorm | 19       | 14       | 25            | 0        | 40   | 90    |
    When I request activity rankings for "Newquay"
    Then on every day "INDOOR_SIGHTSEEING" should be ranked first
    And on every day "SURFING" should be rated "POOR"
    And on every day "OUTDOOR_SIGHTSEEING" should be rated "POOR"

  Scenario: Each day is ranked on its own weather
    Given the forecast for "Chamonix" is:
      | day | weather    | max temp | min temp | precipitation | snowfall | wind | gusts |
      | 1   | heavy snow | -5       | -12      | 20            | 28       | 10   | 20    |
      | 2   | clear sky  | 21       | 9        | 0             | 0        | 5    | 10    |
      | 3   | heavy rain | 9        | 4        | 30            | 0        | 45   | 80    |
      | 4   | heavy snow | -5       | -12      | 20            | 28       | 10   | 20    |
      | 5   | clear sky  | 21       | 9        | 0             | 0        | 5    | 10    |
      | 6   | heavy rain | 9        | 4        | 30            | 0        | 45   | 80    |
      | 7   | overcast   | 12       | 6        | 0             | 0        | 15   | 25    |
    When I request activity rankings for "Chamonix"
    Then the top ranked activity for each day should be:
      | day | activity            |
      | 1   | SKIING              |
      | 2   | OUTDOOR_SIGHTSEEING |
      | 3   | INDOOR_SIGHTSEEING  |
      | 4   | SKIING              |
      | 5   | OUTDOOR_SIGHTSEEING |
      | 6   | INDOOR_SIGHTSEEING  |

  Scenario: Reasons quote the actual forecast figures
    Given every day in "London" has this forecast:
      | weather   | max temp | min temp | precipitation | snowfall | wind | gusts |
      | clear sky | 22       | 13       | 0             | 0        | 9    | 18    |
    When I request activity rankings for "London"
    Then the "OUTDOOR_SIGHTSEEING" reasons should mention "22°C"
    And the "OUTDOOR_SIGHTSEEING" reasons should mention "clear"
