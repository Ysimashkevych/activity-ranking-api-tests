@rankings
Feature: Activity rankings for the next 7 days
  As a user who has picked a place
  I want each of the next 7 days to rank Skiing, Surfing, Outdoor sightseeing and Indoor sightseeing
  So that I can plan what to do on which day

  "Well-formed" rankings means: the response matches the contract schema, the location's
  timezone is the place's own, there are 7 days from today in that timezone, each day has all
  four activities ranked 1 to 4 in score order, each label matches its score band, and every
  reason is plain language.

  The weather scenarios check which activity wins and which is clearly unsuitable. They
  don't check exact scores or the order in the middle, so the algorithm stays open.

  Background:
    Given the geocoding provider knows about these places:
      | id      | name     | admin1               | country        | country_code | latitude | longitude | timezone      | population |
      | 2643743 | London   | England              | United Kingdom | GB           | 51.50853 | -0.12574  | Europe/London | 8961989    |
      | 3027301 | Chamonix | Auvergne-Rhône-Alpes | France         | FR           | 45.92375 | 6.86933   | Europe/Paris  | 8906       |
      | 2641589 | Newquay  | England              | United Kingdom | GB           | 50.41557 | -5.07319  | Europe/London | 20342      |

  @smoke
  Scenario: Every day ranks all four activities with a score, a label and a reason
    When I pick "London" and request its rankings
    Then the response status should be 200
    And the rankings should be for "London, United Kingdom"
    And the rankings should be well-formed

  Scenario Outline: The best activity follows the weather
    Given every day in "<place>" has this forecast:
      | weather   | max temp (°C) | min temp (°C) | precipitation (mm) | snowfall (cm) | wind (km/h) | gusts (km/h) |
      | <weather> | <max>         | <min>         | <rain>             | <snow>        | <wind>      | <gusts>      |
    When I pick "<place>" and request its rankings
    Then on every day <best> should be ranked first
    And on every day <poor> should be rated "POOR"
    And the <best> reasons should quote "<figure>"
    And the rankings should be well-formed

    Examples:
      | place    | weather       | max | min | rain | snow | wind | gusts | best                | poor                | figure |
      | Chamonix | heavy snow    | -4  | -11 | 18   | 25   | 12   | 25    | SKIING              | SURFING             | 25cm   |
      | London   | clear sky     | 22  | 13  | 0    | 0    | 9    | 18    | OUTDOOR_SIGHTSEEING | SKIING              | 22°C   |
      | London   | heavy rain    | 11  | 7   | 32   | 0    | 15   | 30    | INDOOR_SIGHTSEEING  | OUTDOOR_SIGHTSEEING | 32mm   |
      | Newquay  | partly cloudy | 17  | 12  | 0    | 0    | 32   | 45    | SURFING             | SKIING              | 32km/h |

  Scenario: Thunderstorms make every outdoor activity poor
    Given every day in "Newquay" has this forecast:
      | weather      | max temp (°C) | min temp (°C) | precipitation (mm) | snowfall (cm) | wind (km/h) | gusts (km/h) |
      | thunderstorm | 19            | 14            | 25                 | 0             | 40          | 90           |
    When I pick "Newquay" and request its rankings
    Then on every day INDOOR_SIGHTSEEING should be ranked first
    And on every day SURFING should be rated "POOR"
    And on every day OUTDOOR_SIGHTSEEING should be rated "POOR"
    And the rankings should be well-formed

  Scenario: Each day is ranked on its own weather
    Given the forecast for "Chamonix" is:
      | day | weather    | max temp (°C) | min temp (°C) | precipitation (mm) | snowfall (cm) | wind (km/h) | gusts (km/h) |
      | 1   | heavy snow | -5            | -12           | 20                 | 28            | 10          | 20           |
      | 2   | clear sky  | 21            | 9             | 0                  | 0             | 5           | 10           |
      | 3   | heavy rain | 9             | 4             | 30                 | 0             | 15          | 30           |
      | 4   | heavy snow | -5            | -12           | 20                 | 28            | 10          | 20           |
      | 5   | clear sky  | 21            | 9             | 0                  | 0             | 5           | 10           |
      | 6   | heavy rain | 9             | 4             | 30                 | 0             | 15          | 30           |
      | 7   | clear sky  | 21            | 9             | 0                  | 0             | 5           | 10           |
    When I pick "Chamonix" and request its rankings
    Then each day's top activity and the figure its reasons quote should be:
      | day | activity            | figure |
      | 1   | SKIING              | 28cm   |
      | 2   | OUTDOOR_SIGHTSEEING | 21°C   |
      | 3   | INDOOR_SIGHTSEEING  | 30mm   |
      | 4   | SKIING              | 28cm   |
      | 5   | OUTDOOR_SIGHTSEEING | 21°C   |
      | 6   | INDOOR_SIGHTSEEING  | 30mm   |
      | 7   | OUTDOOR_SIGHTSEEING | 21°C   |
    And the rankings should be well-formed
