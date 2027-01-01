import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import {describe, expect, it} from "vitest";
import {
  classifyChangedFiles,
  filesForEslint,
  filesForPrettier,
  filterExistingFiles,
  normalizeChangedFile,
  shouldRunBroadly,
  suitesForTypeScriptChanges,
  touchedBundleFolders,
  touchesBackend,
  touchesPython,
  type ChangeSet,
} from "./changedFiles.ts";

const known = (files: readonly string[]): ChangeSet => ({scope: "known", files});
const unknown = (): ChangeSet => ({scope: "unknown", files: []});

describe("normalizeChangedFile", () => {
  it("normalizes Windows separators and removes leading ./", () => {
    expect(normalizeChangedFile(".\\sites\\arolariu.ro\\src\\page.tsx")).toBe("sites/arolariu.ro/src/page.tsx");
  });

  it("returns repo-relative POSIX paths unchanged", () => {
    expect(normalizeChangedFile("packages/components/src/Button.tsx")).toBe("packages/components/src/Button.tsx");
  });
});

describe("classifyChangedFiles", () => {
  it("classifies website-only changes", () => {
    const c = classifyChangedFiles(["sites/arolariu.ro/src/app/page.tsx"]);
    expect(c.buckets).toEqual(["website"]);
    expect(c.hasRootSharedChange).toBe(false);
  });

  it("classifies components-only changes", () => {
    expect(classifyChangedFiles(["packages/components/src/Button.tsx"]).buckets).toEqual(["components"]);
  });

  it("classifies cv/status/api/exp/docs/hygiene buckets", () => {
    expect(classifyChangedFiles(["sites/cv.arolariu.ro/src/routes/+page.svelte"]).buckets).toContain("cv");
    expect(classifyChangedFiles(["sites/status.arolariu.ro/src/App.svelte"]).buckets).toContain("status");
    expect(classifyChangedFiles(["sites/api.arolariu.ro/src/Core/Program.cs"]).buckets).toContain("api");
    expect(classifyChangedFiles(["sites/exp.arolariu.ro/main.py"]).buckets).toContain("exp");
    expect(classifyChangedFiles(["docs/rfc/1002.md"]).buckets).toContain("docs");
    expect(classifyChangedFiles([".github/scripts/src/hygiene/domain/provider.ts"]).buckets).toContain("hygieneScripts");
  });

  it("marks root shared config as broad impact", () => {
    const c = classifyChangedFiles(
      ["package-lock.json", "eslint.config.ts", "vitest.config.ts", "nx.json"],
      [
        "{workspaceRoot}/package-lock.json",
        "{workspaceRoot}/eslint.config.ts",
        "{workspaceRoot}/vitest.config.ts",
        "{workspaceRoot}/nx.json",
      ],
    );
    expect(c.hasRootSharedChange).toBe(true);
    expect(c.hasJavaScriptSharedChange).toBe(true);
  });

  it("marks backend and python shared files", () => {
    expect(classifyChangedFiles(["arolariu.slnx"]).hasBackendSharedChange).toBe(true);
    expect(classifyChangedFiles(["sites/exp.arolariu.ro/requirements-dev.txt"]).hasPythonSharedChange).toBe(true);
  });
});

describe("scope helpers", () => {
  it("consumes broad scope resolved by the plan rather than a competing copied root list", () => {
    expect(shouldRunBroadly(unknown())).toBe(true);
    expect(shouldRunBroadly(known(["package.json"]))).toBe(false);
  });

  it("does not run broadly for isolated project changes", () => {
    expect(shouldRunBroadly(known(["sites/arolariu.ro/src/app/page.tsx"]))).toBe(false);
  });

  it("detects backend and python relevance", () => {
    expect(touchesBackend(known(["sites/api.arolariu.ro/src/Core/Program.cs"]))).toBe(true);
    expect(touchesBackend(known(["sites/arolariu.ro/src/app/page.tsx"]))).toBe(false);
    expect(touchesPython(known(["sites/exp.arolariu.ro/app/main.py"]))).toBe(true);
    expect(touchesPython(known(["sites/api.arolariu.ro/src/Core/Program.cs"]))).toBe(false);
  });
});

describe("file filters", () => {
  it("retains only files that still exist for path-based tools", async () => {
    const workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), "changed-files-test-"));
    try {
      await fs.mkdir(path.join(workspaceRoot, "src"), {recursive: true});
      await fs.writeFile(path.join(workspaceRoot, "src", "existing.ts"), "export {};\n");

      await expect(filterExistingFiles(workspaceRoot, ["src/existing.ts", "src/deleted.ts"])).resolves.toEqual(["src/existing.ts"]);
    } finally {
      await fs.rm(workspaceRoot, {recursive: true, force: true});
    }
  });

  it("filters Prettier-supported changed files", () => {
    expect(filesForPrettier(known(["src/a.ts", "image.png", "README.md", "sites/cv.arolariu.ro/src/+page.svelte"]))).toEqual([
      "src/a.ts",
      "README.md",
      "sites/cv.arolariu.ro/src/+page.svelte",
    ]);
  });

  it("filters ESLint-supported changed files", () => {
    expect(filesForEslint(known(["src/a.ts", "src/b.tsx", "README.md", "sites/cv.arolariu.ro/src/+page.svelte"]))).toEqual([
      "src/a.ts",
      "src/b.tsx",
      "sites/cv.arolariu.ro/src/+page.svelte",
    ]);
  });

  it("keeps ESLint scoped when Prettier configuration changes", () => {
    expect(filesForEslint(known([".prettierrc", ".prettierignore", "scripts/commands/generate/artifacts.ts"]))).toEqual([
      "scripts/commands/generate/artifacts.ts",
    ]);
  });

  it("returns null filters for unknown or broad scope", () => {
    expect(filesForPrettier(unknown())).toBeNull();
    expect(filesForEslint(unknown())).toBeNull();
  });
});

describe("suitesForTypeScriptChanges", () => {
  it("selects website and its repository contract guards for website changes", () => {
    expect(suitesForTypeScriptChanges(known(["sites/arolariu.ro/src/app/page.tsx"]))).toEqual(["tooling", "website"]);
  });

  it("selects docs-site unit tests without broadening repository prose changes", () => {
    expect(suitesForTypeScriptChanges(known(["sites/docs.arolariu.ro/docusaurus.config.ts"]))).toEqual(["tooling", "docs"]);
    expect(suitesForTypeScriptChanges(known(["docs/rfc/1003.md"]))).toEqual([]);
  });

  it("selects components/cv/status/scripts by path", () => {
    expect(suitesForTypeScriptChanges(known(["packages/components/src/Button.tsx"]))).toEqual(["tooling", "components"]);
    expect(suitesForTypeScriptChanges(known(["sites/cv.arolariu.ro/src/routes/+page.svelte"]))).toEqual(["cv"]);
    expect(suitesForTypeScriptChanges(known(["sites/status.arolariu.ro/src/App.svelte"]))).toEqual(["status"]);
    expect(suitesForTypeScriptChanges(known([".github/scripts/src/hygiene/pipeline/runProvider.ts"]))).toEqual(["scripts"]);
  });

  it("returns null for broad TypeScript scope", () => {
    expect(suitesForTypeScriptChanges(unknown())).toBeNull();
    expect(suitesForTypeScriptChanges(known(["tsconfig.json"]))).toEqual([]);
  });
});

describe("touchedBundleFolders", () => {
  const bundleFolders = ["sites/arolariu.ro", "sites/api.arolariu.ro", "sites/docs.arolariu.ro"];

  it("returns only bundle folders touched by known changes", () => {
    expect(touchedBundleFolders(known(["sites/arolariu.ro/src/app/page.tsx", "README.md"]), bundleFolders)).toEqual(["sites/arolariu.ro"]);
  });

  it("returns null for unknown or broad scope", () => {
    expect(touchedBundleFolders(unknown(), bundleFolders)).toBeNull();
    expect(touchedBundleFolders(known(["package.json"]), bundleFolders)).toEqual([]);
  });
});
