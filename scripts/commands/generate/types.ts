/**
 * @fileoverview Shared contracts of the `generate` leaf generators.
 * @module scripts/commands/generate/types
 */

import type {FileSystem, Path} from "effect";

import type {Environment} from "../../platform/Environment.ts";
import type {Glob} from "../../platform/Files.ts";
import type {Presenter} from "../../platform/Output.ts";
import type {Process} from "../../platform/Process.ts";

/** Typed business result produced by every `generate` leaf generator. */
export interface GenerateLeafResult {
  /** Human-readable completion summary. */
  readonly summary: string;
  /** Paths of every file this generator created or modified. */
  readonly changedFiles: readonly string[];
}

/** Services the `generate` leaf generators may require. */
export type GenerateRequirements = FileSystem.FileSystem | Path.Path | Process | Presenter | Environment | Glob;
