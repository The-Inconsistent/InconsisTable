// What the last `bun run test:e2e` reached through the browser: every page route of apps/web and every socket action
// type the core schema declares, against what the suite's pages loaded and sent (steps/table.ts records them). Given
// steps that go through the api do not count: only what a person did on a page does.
import { readdirSync, readFileSync } from "node:fs";
import { ACTION_PERMS } from "@inconsistable/core-schema";

const app = new URL("../../web/app/", import.meta.url);
const dir = new URL("../test-results/coverage/", import.meta.url);

const routes = readdirSync(app, { recursive: true, encoding: "utf8" })
  .map((f) => "/" + f.replaceAll("\\", "/"))
  .filter((f) => f.endsWith("/page.tsx"))
  .map((f) => f.replace(/\/page\.tsx$/, "").replace(/\/\([^)]+\)/g, "") || "/")
  .filter((r) => !r.startsWith("/dev/"))
  .sort();
const pattern = (route: string) => new RegExp(`^${route.replace(/\[[^\]]+\]/g, "[^/]+")}/?$`);

const seenRoutes = new Set<string>();
const seenActions = new Set<string>();
for (const f of readdirSync(dir)) {
  const run = JSON.parse(readFileSync(new URL(f, dir), "utf8")) as { routes: string[]; actions: string[] };
  run.routes.forEach((r) => seenRoutes.add(r));
  run.actions.forEach((a) => seenActions.add(a));
}

const report = (label: string, all: string[], hit: (x: string) => boolean) => {
  const missed = all.filter((x) => !hit(x));
  console.log(`${label}: ${all.length - missed.length}/${all.length}`);
  for (const x of missed) console.log(`  - ${x}`);
};
report("routes", routes, (r) => [...seenRoutes].some((p) => pattern(r).test(p)));
report("actions", Object.keys(ACTION_PERMS).sort(), (a) => seenActions.has(a));
