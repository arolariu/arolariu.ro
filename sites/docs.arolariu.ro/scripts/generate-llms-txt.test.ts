import {describe, expect, it} from "vitest";
import {buildShortIndex, type Page} from "./generate-llms-txt.ts";

function page(pathFromBuild: string): Page {
  const path = pathFromBuild.replace(/\/index\.html$/, "");
  return {url: `https://docs.arolariu.ro/${path}`, title: path, description: "", pathFromBuild};
}

describe("llms.txt index", () => {
  it("lists every RFC and leaves out the RFC template", () => {
    const rfcs = Array.from({length: 20}, (_unused, index) => page(`monorepo/rfc/decision-${index}/index.html`));

    const index = buildShortIndex([page("monorepo/rfc/TEMPLATE/index.html"), ...rfcs]);

    for (const rfc of rfcs) expect(index).toContain(`(${rfc.url})`);
    expect(index).not.toContain("TEMPLATE");
  });

  it("lists the backend and frontend guides", () => {
    const index = buildShortIndex([
      page("monorepo/backend/the-standard-guide/index.html"),
      page("monorepo/frontend/i18n-guide/index.html"),
    ]);

    expect(index).toMatch(/## Guides — Backend\n.*the-standard-guide/);
    expect(index).toMatch(/## Guides — Frontend\n.*i18n-guide/);
  });

  it("keeps the generated reference sections short", () => {
    const modules = Array.from({length: 20}, (_unused, index) => page(`reference/typescript/module-${index}/index.html`));

    expect(buildShortIndex(modules).match(/reference\/typescript\/module-\d+\)/g)).toHaveLength(12);
  });
});
