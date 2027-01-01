import {execFileSync, spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {describe, expect, it} from "vitest";

const workflows = resolve(".github", "workflows");
const resolver = resolve(".github", "scripts", "resolve-deploy-revision.sh");
const bash =
  process.platform === "win32"
    ? resolve(execFileSync("git", ["--exec-path"], {encoding: "utf8"}).trim(), "..", "..", "..", "bin", "bash.exe")
    : "bash";

describe("Copilot setup workflow", () => {
  it("caches npm dependencies without scheduling a NuGet package cache save", () => {
    const workflow = readFileSync(join(workflows, "copilot-setup-steps.yml"), "utf8").replaceAll("\r\n", "\n");
    const setup = [...workflow.matchAll(/uses: \.\/\.github\/actions\/setup-workspace\n        with:\n((?: {10}[^\n]+\n)+)/gu)];
    expect(setup).toHaveLength(2);
    const sdk = setup.find(([, inputs]) => inputs?.includes('dotnet-install: "true"'))?.[1];
    const node = setup.find(([, inputs]) => inputs?.includes('node-deps-install: "true"'))?.[1];
    expect(sdk).toContain('cache: "false"');
    expect(sdk).not.toContain('install-dotnet-deps: "true"');
    expect(node).toContain('node-install: "true"');
    expect(node).not.toContain('cache: "false"');
  });
});

describe("website build workflow", () => {
  const read = (): string => readFileSync(join(workflows, "official-website-build.yml"), "utf8").replaceAll("\r\n", "\n");
  const exportStep = 'node scripts/cli.ts exp env --label "$SITE_ENV" --format github-env >> "$GITHUB_ENV"';
  const jobs = (workflow: string): {header: string; test: string; build: string} => {
    const [header = "", jobsSection = ""] = workflow.split(/^jobs:$/mu);
    const [, test = "", build = ""] = jobsSection.split(/^  (?:test|build):$/mu);
    return {header, test, build};
  };

  it("defines exactly the test and build jobs this suite slices", () => {
    // The slicing regex ignores any other job, so a new job would silently escape every assertion below.
    const [, jobsSection = ""] = read().split(/^jobs:$/mu);
    expect([...jobsSection.matchAll(/^ {2}([\w-]+):$/gmu)].map((match) => match[1])).toEqual(["test", "build"]);
  });

  it("keeps only the exp origin and the label input at workflow level", () => {
    const {header} = jobs(read());
    expect(header).toContain("EXP_PROXY_URL: https://exp.arolariu.ro");
    expect(header).toMatch(/^ {2}SITE_ENV: .*PRODUCTION.*DEVELOPMENT/mu);
    expect(header).not.toMatch(/^\s+(SITE_NAME|SITE_URL|NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY):/mu);
  });

  it.each(["test", "build"] as const)(
    "reads the public build values from exp in the %s job after Azure login and workspace setup",
    (job) => {
      const body = jobs(read())[job];
      const login = body.indexOf("uses: Azure/login@");
      const setup = body.indexOf("uses: ./.github/actions/setup-workspace");
      const exported = body.indexOf(exportStep);
      const consumer = body.indexOf(job === "test" ? "npx next typegen" : "docker build -f infra/containers/Dockerfile.frontend");
      expect(login).toBeGreaterThan(-1);
      expect(setup).toBeGreaterThan(login);
      expect(exported).toBeGreaterThan(setup);
      expect(consumer).toBeGreaterThan(exported);
      expect(body.slice(exported - 120, exported)).toContain('working-directory: "."');
    },
  );

  it.each(["test", "build"] as const)("fails the %s job when exp cannot supply the public build values", (job) => {
    // A swallowed failure would build the site with empty or stale values, so the step must be fail-closed.
    const body = jobs(read())[job];
    const start = body.indexOf("- name: 🧭 Reading public build values from exp");
    const step = body.slice(start, body.indexOf("\n      - name:", start + 1));

    expect(start).toBeGreaterThan(-1);
    expect(step).toContain(exportStep);
    // A pipe would hide the launcher's exit status because the default shell has no `pipefail`.
    expect(step).not.toMatch(/continue-on-error|^\s+if:|\|\|\s*(true|:|exit 0)|\||\btee\b/mu);
    expect(body.match(/exp env --label/gu)).toHaveLength(1);
  });

  it("passes the exp-derived values to docker build instead of workflow constants or a GitHub secret", () => {
    const {build} = jobs(read());
    const dockerBuild = build.slice(build.indexOf("docker build -f"), build.indexOf("-t ${{ secrets.AZURE_CONTAINER_REGISTRY_ADDRESS }}"));
    for (const name of ["SITE_ENV", "SITE_URL", "SITE_NAME", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"]) {
      expect(dockerBuild).toContain(`--build-arg "${name}=\${${name}}"`);
    }
    expect(build).not.toMatch(/secrets\.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY|\$\{\{ env\.SITE_(URL|NAME) \}\}/u);
  });

  it("smoke-tests the built image against the same exp label", () => {
    const {build} = jobs(read());
    expect(build).toContain(
      'node tests/container/runtime-configuration.smoke.mjs "${ACR_LOGIN_SERVER}/${CONTAINER_NAME}:${CONTAINER_TAG}" "$SITE_ENV"',
    );
  });
});

describe("docs deployment workflow", () => {
  it("uses the Static Web Apps deployment token without granting OIDC", () => {
    const workflow = readFileSync(join(workflows, "official-docs-trigger.yml"), "utf8");
    expect(workflow).not.toMatch(/^\s+id-token:\s*write/mu);
    expect(workflow).toContain("azure_static_web_apps_api_token: ${{ secrets.AZURE_STATIC_WEB_APPS_DOCS_TOKEN }}");
  });
});

describe("components release handoff", () => {
  it("publishes the tested tarball by same-run artifact ID without a second build", () => {
    const workflow = readFileSync(join(workflows, "official-components-publish.yml"), "utf8");
    const [validate, publish] = workflow.split(/^  publish:\r?$/mu);
    expect(validate).toContain("AROLARIU_COMPONENTS_PACK_OUTPUT:");
    expect(validate).toContain("if-no-files-found: error");
    expect(publish).toContain("artifact-ids: ${{ needs.validate.outputs.artifact_id }}");
    expect(publish).toContain("EXPECTED_SHA256: ${{ needs.validate.outputs.sha256 }}");
    expect(publish).toContain('npm publish "$TARBALL" --dry-run');
    expect(publish).toContain('npm publish "$TARBALL" --provenance');
    expect(publish).not.toMatch(/npm (?:run build|pack|ci)|node-deps-install: "true"/u);
  });

  it("only exposes one tarball with the expected digest to the publish steps", () => {
    const workflow = readFileSync(join(workflows, "official-components-publish.yml"), "utf8");
    const step = workflow.split("name: Verify the release tarball before publishing")[1]?.split(/^      - name:/mu)[0];
    const script = step
      ?.split("        run: |")[1]
      ?.replaceAll("\r\n", "\n")
      .replace(/^ {10}/gmu, "");
    if (!script) throw new Error("Missing publish verification script");
    const temp = mkdtempSync(join(tmpdir(), "component-tarball-"));
    try {
      const directory = join(temp, "components-publish");
      const output = join(temp, "env");
      const tarball = join(directory, "fixture.tgz");
      const bytes = "validated tarball bytes";
      const run = () =>
        spawnSync(bash, ["-eo", "pipefail", "-s"], {
          encoding: "utf8",
          input: script,
          env: {
            ...process.env,
            RUNNER_TEMP: temp.replaceAll("\\", "/"),
            GITHUB_ENV: output.replaceAll("\\", "/"),
            EXPECTED_SHA256: createHash("sha256").update(bytes).digest("hex"),
          },
        });
      mkdirSync(directory);
      expect(run().status).toBe(1);
      writeFileSync(tarball, "changed");
      expect(run().status).toBe(1);
      writeFileSync(tarball, bytes);
      expect(run().status).toBe(0);
      expect(readFileSync(output, "utf8")).toContain("fixture.tgz");
      writeFileSync(join(directory, "extra.tgz"), bytes);
      expect(run().status).toBe(1);
    } finally {
      rmSync(temp, {recursive: true, force: true});
    }
  });
});

describe("manual deployment revision contract", () => {
  it.each(["api", "cv", "status", "exp"])("validates the %s revision in the consuming worktree before setup", (target) => {
    const workflow = readFileSync(join(workflows, `official-${target}-trigger.yml`), "utf8");
    expect(workflow).toMatch(/workflow_dispatch:\r?\n    inputs:\r?\n      commit_sha:\r?\n(?:        .*\r?\n)*?        required: false/u);
    expect(workflow).toContain("contents: read");
    expect(workflow).toContain("REQUESTED_SHA: ${{ inputs.commit_sha }}");
    const text = workflow.replaceAll("\r\n", "\n");
    expect(text).not.toMatch(/ref: .*\bneeds\.revision\b/u);
    expect(text).toContain("run: bash .github/scripts/resolve-deploy-revision.sh --checkout");
    expect(text).toContain("if: needs.revision.outputs.source_sha != github.sha");
    const consumers = [...text.matchAll(/^      - (?:&validated_checkout|\*validated_checkout)$/gmu)];
    expect(consumers).toHaveLength(target === "api" || target === "exp" ? 3 : 2);
    for (const consumer of consumers) {
      expect(text.slice(consumer.index).split(/^  [\w-]+:$/mu)[0]).toMatch(/uses: \.\/\.github\/actions\/setup-workspace|docker build/u);
    }
    expect(workflow).toContain("needs: [revision, test]");
  });

  describe("API and EXP local image workflows", () => {
    function job(workflow: string, id: string): string {
      const body = workflow.match(new RegExp(`^  ${id}:\\n([\\s\\S]*?)(?=^  [a-z-]+:|(?![\\s\\S]))`, "mu"))?.[1];
      if (!body) throw new Error(`Missing ${id} job`);
      return body;
    }

    it.each(["api", "exp"])("isolates LOCAL %s from cloud jobs and exports only the built image", (service) => {
      const workflow = readFileSync(join(workflows, `official-${service}-trigger.yml`), "utf8").replaceAll("\r\n", "\n");
      const local = job(workflow, "build-local");
      expect(local).toContain("github.event_name == 'workflow_dispatch' && inputs.infrastructure == 'local'");
      expect(local).toContain("needs: revision");
      expect(local).toContain("COMMIT_SHA: ${{ needs.revision.outputs.source_sha }}");
      expect(local).toContain("persist-credentials: false");
      expect(local).toContain("INFRA: local");
      expect(local).toContain("permissions:\n      contents: read");
      expect(local).not.toMatch(
        /^\s+(?:environment:|id-token:)|secrets\.|docker push|(?:azure\/login|azure\/webapps-deploy)@|\baz\s+(?:acr|webapp)/imu,
      );
      expect(workflow.split(/^jobs:/mu)[0]).not.toMatch(/^\s+id-token:|secrets\./mu);
      for (const id of ["test", "build-azure", "deploy-azure"]) {
        const cloud = job(workflow, id);
        expect(cloud).toContain("(inputs.infrastructure || 'azure') == 'azure'");
        expect(cloud).not.toContain("Export the LOCAL image");
        if (id !== "test") expect(cloud).toContain("id-token: write");
      }
      expect(job(workflow, "deploy-azure")).toContain("needs: [revision, build-azure]");
      expect(job(workflow, "deploy-azure")).toContain("needs.build-azure.outputs.image_tag");
      expect(workflow).not.toMatch(/^  (?:build|deploy):$/mu);

      const tests =
        service === "api"
          ? ["dotnet test --configuration Release", '--collect:"XPlat Code Coverage"']
          : ["python -m ruff check .", "python -m bandit", "python -m pytest"];
      for (const command of tests) {
        expect(local.indexOf(command)).toBeGreaterThan(-1);
        expect(local.indexOf(command)).toBeLessThan(local.indexOf("docker build"));
      }
      expect(local).toContain(`IMAGE: arolariu-${service}-local:\${{ needs.revision.outputs.source_sha }}`);
      expect(local).toContain('docker image save "$IMAGE" | gzip -n');
      expect(local).toContain('sha256sum "$IMAGE_ARCHIVE"');
      expect(local).toContain(`name: ${service}-local-image-\${{ needs.revision.outputs.source_sha }}-\${{ github.run_attempt }}`);
      expect(local).toContain("compression-level: 0");
      expect(local).toContain("if-no-files-found: error");
      if (service === "exp") {
        expect(local).toContain("ENV INFRA=local COMMIT_SHA=%s");
        expect(local).toContain('} | docker build --file - --tag "$IMAGE" .');
      } else {
        expect(local).toContain("--build-arg INFRA=local");
        expect(local).not.toMatch(/--build-arg AZURE_|--secret/u);
      }
    });

    describe("CV and status static site delivery", () => {
      it.each(["cv", "status"])("keeps %s tests independent and only deploys the Azure build's verified payload", (site) => {
        const workflow = readFileSync(join(workflows, `official-${site}-trigger.yml`), "utf8").replaceAll("\r\n", "\n");
        const [, testJob, local, build, deploy] = workflow.split(/^  (?:test|build-local|build-azure|deploy-azure):$/mu);
        expect(workflow).toMatch(/      infrastructure:\n(?:        .*\n)*?        default: "azure"/u);
        expect(testJob).toContain("needs: revision");
        expect(testJob).toContain("npm run test:unit");
        expect(local).toContain("github.event_name == 'workflow_dispatch' && inputs.infrastructure == 'local'");
        expect(local).toContain("needs: [revision, test]");
        expect(local).toContain("steps: &build_steps");
        expect(local).toContain("COMMIT_SHA: ${{ needs.revision.outputs.source_sha }}");
        expect(local).not.toMatch(/^\s+environment:|secrets\.|azure\/static-web-apps-deploy@/imu);
        expect(build).toContain("(inputs.infrastructure || 'azure') == 'azure'");
        expect(build).toContain("needs: [revision, test]");
        expect(build).toContain("steps: *build_steps");
        expect(build).not.toMatch(/^\s+environment:|secrets\./mu);
        expect(deploy).toContain("needs: build-azure");
        expect(deploy).toContain("(inputs.infrastructure || 'azure') == 'azure'");
        expect(deploy).toContain("artifact-ids: ${{ needs.build-azure.outputs.artifact_id }}");
        expect(deploy).toContain("sha256sum --check");
        expect(deploy).toContain("skip_app_build: true");
        expect(deploy).toContain("skip_api_build: true");
        expect(deploy).not.toMatch(/actions\/checkout@|npm (?:ci|run build)/u);
        expect(workflow).toContain(`'deploy-${site}'`);
        expect(workflow).toContain("github.run_id");
      });

      it.each(["cv", "status"])("rejects a bad %s artifact before it can expose a deployment path", (site) => {
        const workflow = readFileSync(join(workflows, `official-${site}-trigger.yml`), "utf8").replaceAll("\r\n", "\n");
        const step = workflow.split("name: Verify and extract the prebuilt payload")[1]?.split(/^      - name:/mu)[0];
        const script = step?.split("        run: |")[1]?.replace(/^ {10}/gmu, "");
        if (!script) throw new Error("Missing site payload verification script");
        const root = mkdtempSync(join(tmpdir(), "swa-artifact-"));
        try {
          const downloads = join(root, "swa-package");
          const payload = join(root, "build");
          const archive = join(downloads, `${site}-site.tar.gz`);
          const output = join(root, "outputs");
          mkdirSync(downloads);
          mkdirSync(join(payload, "static", ".well-known"), {recursive: true});
          writeFileSync(join(payload, "static", "index.html"), "fixture");
          writeFileSync(join(payload, "static", "staticwebapp.config.json"), "{}");
          writeFileSync(join(payload, "static", ".well-known", "fixture"), "retained");
          const bashPath = (file: string): string => file.replaceAll("\\", "/");
          const pack = (...entries: string[]): void => {
            execFileSync(bash, ["-ec", 'tar -czf "$1" -C build "${@:2}"', "pack", `swa-package/${site}-site.tar.gz`, ...entries], {
              cwd: root,
            });
          };
          const verify = (hasApi: string, hash = "0".repeat(64), workspace = root) =>
            spawnSync(bash, ["-eo", "pipefail", "-s"], {
              encoding: "utf8",
              input: script,
              env: {
                ...process.env,
                RUNNER_TEMP: bashPath(root),
                GITHUB_WORKSPACE: bashPath(workspace),
                GITHUB_OUTPUT: bashPath(output),
                EXPECTED_SHA256: hash,
                HAS_API: hasApi,
              },
            });
          expect(verify("false").status).not.toBe(0);
          pack("static");
          expect(verify("false").status).not.toBe(0);
          const digest = (): string => createHash("sha256").update(readFileSync(archive)).digest("hex");
          if (site === "cv") {
            expect(verify("false", digest()).status).not.toBe(0);
          } else {
            const staticOnly = join(root, "static-only");
            mkdirSync(staticOnly);
            const result = verify("false", digest(), staticOnly);
            expect(result.status, result.stderr).toBe(0);
            expect(readFileSync(output, "utf8").trim()).toBe("api_location=");
            rmSync(output);
          }
          mkdirSync(join(payload, "server", "node_modules", "fixture"), {recursive: true});
          writeFileSync(join(payload, "server", "host.json"), "{}");
          writeFileSync(join(payload, "server", "package.json"), "{}");
          writeFileSync(join(payload, "server", "node_modules", "fixture", "index.js"), "retained");
          pack("static", "server");
          const result = verify("true", digest());
          expect(result.status, result.stderr).toBe(0);
          expect(readFileSync(output, "utf8").trim()).toBe("api_location=./swa-payload/server");
          expect(readFileSync(join(root, "swa-payload", "static", ".well-known", "fixture"), "utf8")).toBe("retained");
          expect(readFileSync(join(root, "swa-payload", "server", "node_modules", "fixture", "index.js"), "utf8")).toBe("retained");
        } finally {
          rmSync(root, {recursive: true, force: true});
        }
      });
    });
  });

  it("accepts only a main-history commit and preserves the dispatch SHA when blank", () => {
    const dir = mkdtempSync(join(tmpdir(), "deploy-revision-"));
    try {
      const git = (...args: string[]): string => execFileSync("git", args, {cwd: dir, encoding: "utf8"}).trim();
      git("init", "--initial-branch=main");
      const commit = (subject: string): string => {
        git(
          "-c",
          "user.name=Test",
          "-c",
          "user.email=test@example.com",
          "-c",
          "commit.gpgsign=false",
          "commit",
          "--allow-empty",
          "-m",
          subject,
        );
        return git("rev-parse", "HEAD");
      };
      const first = commit("first");
      const actionPath = join(dir, ".github", "actions", "setup-workspace");
      mkdirSync(actionPath, {recursive: true});
      writeFileSync(join(actionPath, "action.yml"), 'inputs:\n  node-install:\n    default: "false"\n');
      git("add", ".");
      const tip = commit("tip");
      git("update-ref", "refs/remotes/origin/main", tip);
      git("checkout", "--detach", first);
      const outside = commit("outside main");
      const tree = git("rev-parse", `${tip}^{tree}`);
      const run = (requested: string, ref = "refs/heads/main", ...requiredInputs: string[]) =>
        spawnSync(bash, [resolver.replaceAll("\\", "/"), ...requiredInputs], {
          cwd: dir,
          encoding: "utf8",
          env: {
            ...process.env,
            REQUESTED_SHA: requested,
            DISPATCH_SHA: requiredInputs[0] === "--checkout" ? tip : first,
            DISPATCH_REF: ref,
            EVENT_NAME: "workflow_dispatch",
          },
        });
      expect(run("").stdout.trim()).toBe(first);
      expect(run(tip.toUpperCase()).stdout.trim()).toBe(tip);
      for (const invalid of [outside, tree, tip.slice(0, 7), `${tip} `, "a".repeat(40)]) {
        expect(run(invalid).status).toBe(1);
      }
      expect(run("", "refs/heads/preview").status).toBe(1);
      expect(run(first, "refs/heads/main", "node-install").stderr).toContain("does not contain the workspace setup action");
      expect(run(tip, "refs/heads/main", "node-install").stdout.trim()).toBe(tip);
      expect(run(tip, "refs/heads/main", "wrong-input").stderr).toContain("does not support the workflow's setup input");

      expect(run(first, "refs/heads/main", "--checkout").stderr).toContain("Expected the trusted dispatch commit");
      git("switch", "--detach", tip);
      expect(run(outside, "refs/heads/main", "--checkout").status).toBe(1);
      expect(run("", "refs/heads/main", "--checkout").status).toBe(1);
      expect(git("rev-parse", "HEAD")).toBe(tip);
      const historical = run(first, "refs/heads/main", "--checkout");
      expect(historical.status, historical.stderr).toBe(0);
      expect(git("rev-parse", "HEAD")).toBe(first);
      expect(git("ls-files")).toBe("");
    } finally {
      rmSync(dir, {recursive: true, force: true});
    }
  }, 15_000);
});
