import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Font } from "@react-pdf/renderer";
import { registerFontsOnce } from "./fonts.ts";

const web = join(import.meta.dirname, "..", "..");

// `next start`, which CI and the browser suite run, serves public/ by itself; the standalone server in the image serves
// only what the image copies in, so a print that works everywhere else gets a 404 for its font.
test("the fonts a print fetches are files the web image serves", () => {
  const register = Font.register;
  let srcs: string[] = [];
  Font.register = (font: Parameters<typeof register>[0]) => {
    if ("fonts" in font) srcs = font.fonts.map((f) => f.src);
  };
  try {
    registerFontsOnce("");
  } finally {
    Font.register = register;
  }
  assert.equal(srcs.length, 2);
  for (const src of srcs) assert.ok(existsSync(join(web, "public", src)), src);

  const containerfile = readFileSync(join(web, "..", "..", "deploy", "web.Containerfile"), "utf8");
  const runtime = containerfile.split(/^FROM /m).at(-1)!;
  assert.match(runtime, /^COPY --from=build .*\/app\/apps\/web\/public \.\/apps\/web\/public$/m);
});
