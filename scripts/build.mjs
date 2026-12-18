// With no input, build the public demo. An explicit export produces a separate private snapshot.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const read = (file) => readFileSync(file, "utf8");
let page = read("index.html");
page = page
  .replace(
    /<link rel="stylesheet" href="([^"]+)">/g,
    (_, name) => "<style>" + read(name) + "</style>",
  )
  .replace(
    /<script src="([^"]+)"><\/script>/g,
    (_, name) =>
      "<script>" +
      read(name).replaceAll("</script", "<\\/script") +
      "</script>",
  );
const file = process.argv[2];
if (file) {
  const html = read(file);
  const match = html.match(
    /<script id="data" type="application\/json">([\s\S]*?)<\/script>/,
  );
  const data = JSON.parse(match ? match[1] : html);
  if (!data.days?.length || !data.catalog?.capabilities)
    throw Error("Expected an exported map snapshot");
  for (const event of data.ecosystem?.events || [])
    for (const overlap of event.overlaps || []) {
      const key = Object.keys(overlap).find((k) => k.endsWith("_status"));
      if (key) overlap.product_status = overlap[key];
    }
  const encoded = JSON.stringify(data).replaceAll("<", "\\u003c");
  page = page.replace(
    "<!-- packaged snapshot -->",
    () => "<script>window.packagedMap=" + encoded + "</script>",
  );
}
mkdirSync("dist", { recursive: true });
writeFileSync(
  file ? "dist/private-snapshot.html" : "dist/opportunity-map.html",
  page,
);
