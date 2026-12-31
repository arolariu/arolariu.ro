/**
 * @fileoverview Unit tests for the root context providers' feature-flag gating.
 * @module app/providers.test
 */

import type {WebsiteFeatureFlags} from "@/lib/config/featureFlags.types";
import {act, render, screen} from "@testing-library/react";
import {describe, expect, expectTypeOf, it, vi} from "vitest";
import ContextProviders from "./providers";

vi.mock("@clerk/nextjs", () => ({
  ClerkProvider: ({children}: Readonly<{children: React.ReactNode}>) => <>{children}</>,
}));
vi.mock("@/components/Commander", () => ({default: () => <div data-testid='commander' />}));
vi.mock("./web-vitals", () => ({default: () => <div data-testid='web-vitals' />}));

function renderProviders(featureFlags: WebsiteFeatureFlags): void {
  render(
    <ContextProviders
      locale='en'
      messages={{}}
      featureFlags={featureFlags}>
      <p>page</p>
    </ContextProviders>,
  );
}

describe("ContextProviders", () => {
  it("requires explicit feature flags", () => {
    expectTypeOf<React.ComponentProps<typeof ContextProviders>["featureFlags"]>().toEqualTypeOf<WebsiteFeatureFlags>();
  });

  it("renders Commander and WebVitals only for the flags it is given", async () => {
    renderProviders({commanderEnabled: true, webVitalsEnabled: true});

    expect(screen.getByTestId("commander")).toBeInTheDocument();
    expect(await screen.findByTestId("web-vitals")).toBeInTheDocument();
    expect(screen.getByText("page")).toBeInTheDocument();
  });

  it("renders neither feature when both explicit flags are off", async () => {
    renderProviders({commanderEnabled: false, webVitalsEnabled: false});
    await act(async () => {});

    expect(screen.getByText("page")).toBeInTheDocument();
    expect(screen.queryByTestId("commander")).not.toBeInTheDocument();
    expect(screen.queryByTestId("web-vitals")).not.toBeInTheDocument();
  });
});
