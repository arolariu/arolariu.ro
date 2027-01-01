import {describe, it, expect, vi} from "vitest";
import {HYGIENE_COMMENT_ID} from "../../../lib/workflow-constants.ts";
import {buildPrCommentMarkdown, postPrComment, type GitHubCommentUpserter} from "./prComment.ts";
import type {HygieneReport} from "../domain/types.ts";
import {buildStepSummary} from "./stepSummary.ts";

const report: HygieneReport = {
  schemaVersion: "3",
  commitSha: "abc",
  prNumber: 42,
  workflowRunId: "1",
  workflowRunUrl: "https://x/1",
  generatedAt: "2026-05-30T00:00:00.000Z",
  overallResult: "passed",
  outcomes: [],
};

function makeHelper(upsert: ReturnType<typeof vi.fn>): GitHubCommentUpserter {
  return {upsertComment: upsert as unknown as GitHubCommentUpserter["upsertComment"]};
}

describe("buildPrCommentMarkdown", () => {
  it("includes the v3 identifier token", () => {
    const md = buildPrCommentMarkdown(report);
    expect(md).toContain(HYGIENE_COMMENT_ID);
  });

  it("includes overall result", () => {
    const md = buildPrCommentMarkdown(report);
    expect(md).toMatch(/Hygiene/);
  });

  it("uses the same infographic as the Actions summary behind the stable marker", () => {
    const markdown = buildPrCommentMarkdown(report);
    expect(markdown).toBe(`${HYGIENE_COMMENT_ID}\n\n${buildStepSummary(report)}`);
    expect(markdown).toContain("⏱️ Provider time");
    expect(markdown.match(/<!-- arolariu-hygiene-check-v3 -->/g)).toHaveLength(1);
  });
});

describe("postPrComment", () => {
  it("skips when prNumber is null", async () => {
    const upsert = vi.fn();
    await postPrComment({...report, prNumber: null}, makeHelper(upsert));
    expect(upsert).not.toHaveBeenCalled();
  });

  it("calls upsertComment with prNumber, body, identifier", async () => {
    const upsert = vi.fn().mockResolvedValue(undefined);
    await postPrComment(report, makeHelper(upsert));
    expect(upsert).toHaveBeenCalledTimes(1);
    const call = upsert.mock.calls[0];
    expect(call).toBeDefined();
    if (!call) throw new Error("no call recorded");
    const [pr, body, id] = call as [number, string, string];
    expect(pr).toBe(42);
    expect(body).toContain(HYGIENE_COMMENT_ID);
    expect(id).toBe(HYGIENE_COMMENT_ID);
  });
});
