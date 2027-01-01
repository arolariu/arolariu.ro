/**
 * @fileoverview Typed failures of the `exp` launcher command family.
 * @module scripts/commands/exp/errors
 *
 * @remarks
 * Both classes carry a human-readable `message`. Neither ever carries a configuration value: only
 * key names, HTTP statuses, and endpoint paths, so a failure is safe to print in CI logs.
 */

import {Schema} from "effect";

/** exp could not be reached, refused the request, or returned an unusable body. */
export class ExpUnavailable extends Schema.TaggedError<ExpUnavailable>()("ExpUnavailable", {
  message: Schema.String,
  status: Schema.optional(Schema.Number),
  /** `true` when asking again can succeed: a transport failure, a timeout, a `429`, or a `5xx`. */
  retryable: Schema.optional(Schema.Boolean),
}) {}

/** The exp build-time document lacks, or carries unusable values for, required public keys. */
export class ExpBuildConfigurationInvalid extends Schema.TaggedError<ExpBuildConfigurationInvalid>()("ExpBuildConfigurationInvalid", {
  message: Schema.String,
  keys: Schema.Array(Schema.String),
}) {}
