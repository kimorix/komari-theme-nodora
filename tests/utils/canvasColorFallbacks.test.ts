import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CANVAS_COLOR_FALLBACKS } from "@/utils/canvasColorFallbacks";

const tokensCss = readFileSync(new URL("../../src/styles/tokens.css", import.meta.url), "utf8");
const darkStart = tokensCss.indexOf('[data-appearance="dark"]');
const blocks = {
  light: tokensCss.slice(0, darkStart),
  dark: tokensCss.slice(darkStart),
};

/** 取 token 的值；color-mix(in srgb, 基色, …) 取基色（深色深度为 0 时的值）。 */
function tokenBase(block: string, name: string): string | null {
  const match = new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(block);
  if (!match) return null;
  const value = match[1].trim();
  const mix = /^color-mix\(in srgb,\s*([^,]+),/.exec(value);
  return (mix ? mix[1] : value).trim().toLowerCase();
}

describe("Canvas 回退色与 tokens.css 一致（审查 #11）", () => {
  for (const appearance of ["light", "dark"] as const) {
    it(`${appearance} 每个回退色都等于对应 token`, () => {
      for (const [name, color] of Object.entries(CANVAS_COLOR_FALLBACKS[appearance])) {
        expect({ name, color: color.toLowerCase() }).toEqual({
          name,
          color: tokenBase(blocks[appearance], name),
        });
      }
    });
  }
});
