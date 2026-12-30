---
name: code-documentation
description:
  Add, correct, or audit source-grounded TypeScript/JSDoc, C#/XML, Python/docstring, README, RFC, operational, reference, example, link, and
  drift documentation without changing behavior.
---

# Code Documentation

## When to Use

- Adding, correcting, or removing stale JSDoc/TSDoc, C# XML comments, or Python/FastAPI docstrings.
- Updating a README, runbook, troubleshooting page, or technical reference.
- Recording an already approved architecture decision or aligning an RFC with its live implementation.
- Auditing examples, links, commands, paths, or source-derived claims.

## When Not to Use

- Do not use documentation edits to change production logic, public behavior, schemas, authentication, infrastructure, or dependency state.
- Do not invent a product or architecture decision and present it as settled.
- Do not create or materially change an RFC decision without explicit approval.
- Do not hand-edit generated reference output; update its source comments or owning generator/configuration.
- Use the owning implementation skill when code must change, then update its documentation within that workflow.

## Required Inputs

- The target document or public API and its intended reader.
- Live implementation, configuration, consumers, tests, and generated surface behind every behavioral claim.
- Existing neighboring documentation and the current source owner for paths, commands, versions, inventories, and examples.
- RFC 1002 for JSDoc/TSDoc, RFC 2004 for XML documentation, Python guidance for docstrings, or the accepted RFC that owns architectural
  intent.
- Current documentation tooling and the smallest existing validation that exercises the changed surface.

## Decision Points

1. Which document type owns the information?
   - The reader is calling one symbol: an API comment.
   - The reader needs steps across tools: the nearest README or runbook.
   - The reader has a symptom: the troubleshooting section of that README.
   - It explains a durable choice and its alternatives: the owning RFC, after approval.
   - It is generated or easy to find: link the source, and do not copy it.
2. Is each statement current behavior, architectural intent, operational procedure, or an example? Live source owns behavior; accepted RFCs
   own intent.
3. What is useful to this reader beyond the signature or source itself?
4. Which values are volatile and should link to their canonical owner instead of being copied?
5. Does the change merely correct documentation, or would it establish a new or materially different decision requiring approval?
6. Which generator, compiler, docs build, or link check can prove the result?

## Core Procedure

1. Read the live implementation/configuration, its consumers and tests, the existing document, a strong current sibling, and relevant
   history.
2. Select the document type before editing and load only its matching catalog.
3. Identify the reader and write down the source owner for every non-obvious behavior, path, symbol, command, version, count, locale, and
   example.
4. Preserve accurate content, remove stale or duplicated claims, and explain contracts, constraints, ownership, errors, side effects, and
   rationale that are not obvious from the declaration.
5. Keep examples minimal and realistic. Derive imports, values, error behavior, rendering/async context, and invocations from current
   source.
6. For an RFC, separate observed implementation from approved intent and make alternatives and consequences explicit. Do not cross the
   approval boundary.
7. When a generator, compiler, or link check fails, find out whether the comment, the configuration, or the link is wrong. Fix the
   documentation only; report a needed code, configuration, or exclusion change.
8. Run the smallest current documentation-specific validation, then inspect the scoped diff. Use `git diff --check` when no narrower
   documentation check applies.

## Resource Triggers

Load only the resource required by the current decision:

| Named trigger                                                               | Resource                                                                          |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| After selecting a TypeScript/JavaScript/React public API                    | [JSDoc catalog](references/jsdoc-catalog.md) and RFC 1002                         |
| After selecting a C# public API                                             | [XML documentation catalog](references/xml-documentation-catalog.md) and RFC 2004 |
| After selecting a Python/FastAPI public API, model, config helper, or route | [Python docstrings](references/python-docstrings.md)                              |
| Only after approval to create or materially update an RFC decision          | [RFC writing catalog](references/rfc-writing-catalog.md)                          |

Do not preload more than one API-comment catalog.

## Verification

- Every behavioral and architectural statement has the correct current owner, and no copied version, command, count, inventory, or paragraph
  remains when another document owns it.
- JSDoc/TSDoc follows RFC 1002; XML comments follow RFC 2004; Python docstrings match the live callable/model/route contract and configured
  style.
- README and operational steps come from their owning manifest, script, or workflow, state their working directory, and were run when that
  is safe. Failure and recovery steps are reversible.
- RFC status, context, decision, alternatives, consequences, and source alignment are explicit, and no unapproved decision was introduced.
- Relative links and anchors resolve from the edited file with the exact case, and nothing still links to a renamed or removed file.
- Source pointers, symbols, examples, locales, versions, and counts were rechecked. Examples contain no secret, real identifier, or
  executable destructive value.
- The relevant current documentation validation passes, generated output was not edited, and the final diff contains no behavior or
  out-of-scope changes.

## Stop and Ask

- A new or materially changed RFC, public, product, or architecture decision is required.
- Live behavior conflicts with accepted architectural intent and resolving the drift would change behavior.
- Accurate documentation would expose credentials, private data, internal security details, or unsafe operational steps.
- The only fix requires changing production logic, warning policy, dependencies, infrastructure, another protected owner, or unapproved
  documentation-tooling behavior.
- Two materially different reader contracts or canonical owners remain valid.

## Completion Contract

Report what became clearer or current, the source owners inspected, the documentation-specific validation and link/source audit evidence,
and only material residual drift or incomplete validation. Do not claim an application build when the documentation-only change did not
require one.
