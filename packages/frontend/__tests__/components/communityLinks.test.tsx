import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FooterSection } from "../../src/components/landing/sections/FooterSection";
import { Footer } from "../../src/components/layout/Footer";
import { PublicFooter } from "../../src/components/layout/PublicFooter";
import { ServiceFooter } from "../../src/components/layout/ServiceFooter";
import {
  TOKSCALE_DISCORD_URL,
  TOKSCALE_X_HANDLE,
  TOKSCALE_X_URL,
} from "../../src/lib/community";

describe("community links", () => {
  it("point at the Tokscale Discord server and X account", () => {
    expect(TOKSCALE_DISCORD_URL).toBe("https://discord.gg/h6DUGWdBbm");
    expect(TOKSCALE_X_URL).toBe("https://x.com/Tokscale");
    expect(TOKSCALE_X_HANDLE).toBe("@Tokscale");
  });

  it.each<[string, () => ReactElement]>([
    ["landing footer", () => <FooterSection />],
    ["service footer", () => <ServiceFooter />],
    ["site footer", () => <Footer />],
    ["public footer", () => <PublicFooter />],
  ])("links to the fork as the only external link in the %s", (_name, render) => {
    const markup = renderToStaticMarkup(render());
    const links = [...markup.matchAll(/<a[^>]*href="(https?:\/\/[^"]+)"[^>]*>/g)];
    expect(links.map((link) => link[1])).toEqual(["https://github.com/noeulnight/tokscale"]);
    expect(links[0][0]).toContain('target="_blank"');
    expect(links[0][0]).toContain('rel="noopener noreferrer"');
  });
});
