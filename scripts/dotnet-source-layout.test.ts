import {execFileSync} from "node:child_process";
import {existsSync, readFileSync} from "node:fs";
import {describe, expect, it} from "vitest";

// A top-level declaration starts in column 0 because every C# file uses a file-scoped namespace; nested types are indented.
const declaration =
  /^(?:\[[^\]\r\n]*\]\s*)*(?:(?:public|internal|file)\s+)?(?:(?:sealed|static|abstract|partial|readonly|unsafe|ref)\s+)*(?:class|interface|record\s+struct|record\s+class|record|struct|enum)\s+([A-Za-z_]\w*)/u;

const sourceFiles = (): readonly string[] =>
  execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", "*.cs"], {encoding: "utf8"})
    .split(/\r?\n/u)
    .filter((path) => path !== "" && existsSync(path));

const topLevelTypes = (path: string): readonly string[] => [
  ...new Set(
    readFileSync(path, "utf8")
      .split(/\r?\n/u)
      .flatMap((line) => declaration.exec(line)?.[1] ?? []),
  ),
];

describe("C# source layout", () => {
  it("declares at most one top-level type per file", () => {
    const offenders = sourceFiles()
      .map((path) => ({path, types: topLevelTypes(path)}))
      .filter(({types}) => types.length > 1)
      .map(({path, types}) => `${path}: ${types.join(", ")}`);

    expect(offenders).toEqual([]);
  });
});
