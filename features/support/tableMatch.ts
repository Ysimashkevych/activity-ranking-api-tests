import assert from 'node:assert/strict';

/**
 * Asserts that objects from a response match the rows of a Gherkin table, on the table's
 * columns only. Values are compared as strings because that's what the table holds.
 */
export function assertMatchesTable<T extends object>(
  actual: T[],
  expectedRows: Record<string, string>[],
  { ordered = false } = {},
): void {
  const columns = Object.keys(expectedRows[0] ?? {});
  const actualRows = actual.map((item) =>
    Object.fromEntries(columns.map((c) => [c, String((item as Record<string, unknown>)[c])])),
  );
  const order = (rows: Record<string, string>[]) =>
    ordered ? rows : [...rows].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  assert.deepStrictEqual(order(actualRows), order(expectedRows));
}
