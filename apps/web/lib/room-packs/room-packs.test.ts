import assert from "node:assert/strict";
import { test } from "node:test";

import type { PackList } from "@/lib/library/library";
import { packRows } from "./room-packs.ts";

type Pack = PackList["packs"][number];
const version = (id: string, v: string) => ({ id, version: v, name: null, entryCount: 1, bytes: 1, createdAt: "" });
const pack = (over: Partial<Pack>): Pack => ({
  id: "p1",
  slug: "beasts",
  name: "Beasts",
  license: "private",
  attribution: null,
  disabled: false,
  rulesetSlug: "sample",
  versions: [version("v2", "0.2.0"), version("v1", "0.1.0")],
  ...over,
});
const on = (id: string, v: string, slug = "beasts") => ({ id, slug, version: v, license: "private" });

test("a pack offers its newest version when the room has none or an older one", () => {
  const [none] = packRows({ mine: [pack({})], attached: [] });
  assert.deepEqual([none?.version, none?.on, none?.offer?.id], ["0.2.0", undefined, "v2"]);
  const [old] = packRows({ mine: [pack({})], attached: [on("v1", "0.1.0")] });
  assert.deepEqual([old?.version, old?.on?.id, old?.offer?.id], ["0.1.0", "v1", "v2"]);
});

test("nothing is offered for the newest version, a pack taken down or one with no version", () => {
  const offer = (over: Partial<Pack>, attached = [on("v2", "0.2.0")]) =>
    packRows({ mine: [pack(over)], attached })[0]?.offer;
  assert.equal(offer({}), undefined);
  assert.equal(offer({ disabled: true }, [on("v1", "0.1.0")]), undefined);
  assert.equal(offer({ versions: [] }, []), undefined);
});

test("an attached pack that is not the caller's is listed with nothing to do", () => {
  const rows = packRows({ mine: [pack({})], attached: [on("x1", "1.0.0", "relics")] });
  assert.deepEqual(
    rows.map((r) => [r.label, r.version, r.on?.id, r.offer?.id]),
    [
      ["Beasts", "0.2.0", undefined, "v2"],
      ["relics", "1.0.0", undefined, undefined],
    ],
  );
});
