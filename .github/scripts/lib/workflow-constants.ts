/**
 * @fileoverview Reporting policy constants shared by the CI scripts.
 * @module lib/workflow-constants
 */

/** Hidden marker that identifies the hygiene comment on a pull request. */
export const HYGIENE_COMMENT_ID = "<!-- arolariu-hygiene-check-v3 -->";

/** Existing live-issue character budgets plus observed evidence-byte ceilings. */
export const LIVE_REPORT_LIMITS = {
  issueBodyChars: 65_000,
  logTailChars: 2_000,
  assertionSummaryChars: 12_000,
  targetSummaryChars: 4_000,
  jsonBytes: 64 * 1024 * 1024,
  logBytes: 4 * 1024 * 1024,
} as const;
