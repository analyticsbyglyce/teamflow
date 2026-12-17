// Shared KPI calculations. Raw counts come from the task_metrics() SQL function;
// everything derived from them is computed here so the dashboard, tables and
// tests use one definition.

export type MetricCounts = {
  expected: number;
  completed: number;
  in_progress: number;
  not_started: number;
  blocked: number;
  overdue: number;
  completed_on_time: number;
  completed_late: number;
};

export const emptyCounts = (): MetricCounts => ({
  expected: 0,
  completed: 0,
  in_progress: 0,
  not_started: 0,
  blocked: 0,
  overdue: 0,
  completed_on_time: 0,
  completed_late: 0,
});

/** Percentage or null (shown as N/A) when there is no valid denominator. */
export function rate(numerator: number, denominator: number): number | null {
  if (!denominator) return null;
  return (numerator / denominator) * 100;
}

export function formatRate(value: number | null): string {
  return value === null ? "N/A" : `${value.toFixed(1)}%`;
}

/** Completion Rate = completed / expected. */
export const completionRate = (m: MetricCounts) => rate(m.completed, m.expected);

/** On-Time Completion Rate = completed on time / completed. */
export const onTimeRate = (m: MetricCounts) => rate(m.completed_on_time, m.completed);

/** Deadline Compliance = completed on time / expected (all deliverables have deadlines). */
export const deadlineCompliance = (m: MetricCounts) => rate(m.completed_on_time, m.expected);

/**
 * Group totals are the SUM of counts, so group rates are weighted by task volume.
 * Never average individual percentages.
 */
export function sumCounts(rows: Partial<MetricCounts>[]): MetricCounts {
  const total = emptyCounts();
  for (const row of rows) {
    for (const key of Object.keys(total) as (keyof MetricCounts)[]) {
      total[key] += Number(row[key] ?? 0);
    }
  }
  return total;
}

export function toCounts(row: Record<string, unknown>): MetricCounts {
  const c = emptyCounts();
  for (const key of Object.keys(c) as (keyof MetricCounts)[]) c[key] = Number(row[key] ?? 0);
  return c;
}
