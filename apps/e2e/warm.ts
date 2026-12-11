// `next dev` compiles a route on its first request, and a page that loads while its chunks compile can fail with
// "module factory is not available". One request per route before the run makes the suite see compiled pages only.
export default async function warm() {
  const web = process.env.E2E_WEB_URL!;
  for (const path of ["/", "/new", "/characters", "/library", "/account", "/admin", "/c/x", "/c/x/start", "/invite/x"])
    await fetch(new URL(path, web)).catch(() => undefined);
}
