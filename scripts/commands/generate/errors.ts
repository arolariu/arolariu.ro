/**
 * @fileoverview Typed failures of the `generate` command family.
 * @module scripts/commands/generate/errors
 *
 * @remarks
 * Every class carries a human-readable `message` plus the fields that identify what failed. The
 * leaf generators (`i18n`, `gql`) and the artifact generator fail with these instead of
 * throwing; the orchestrator maps them to the command exit contract.
 */

import {Schema} from "effect";

/** A locale file could not be loaded, compared, or synchronized with the English source. */
export class TranslationSyncFailed extends Schema.TaggedError<TranslationSyncFailed>()("TranslationSyncFailed", {
  message: Schema.String,
  locale: Schema.String,
}) {}

/** One generated artifact could not be produced. */
export class ArtifactGenerationFailed extends Schema.TaggedError<ArtifactGenerationFailed>()("ArtifactGenerationFailed", {
  message: Schema.String,
  artifact: Schema.String,
}) {}
