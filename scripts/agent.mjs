// Use "submit" to read a JSON array from stdin or "scan" to request a run on the hosted service.
// The editor role can submit signals. Starting a scan requires an admin token.
const { MAP_URL, MAP_TOKEN } = process.env;
if (!MAP_URL || !MAP_TOKEN || new URL(MAP_URL).protocol !== "https:")
  throw Error(
    "Provide MAP_URL (HTTPS) and MAP_TOKEN through your secret manager.",
  );
const action = process.argv[2];
const post = async (path, data) => {
  const res = await fetch(new URL("/api/" + path, MAP_URL), {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: "Bearer " + MAP_TOKEN,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.error || "Request failed");
  return result;
};
if (action === "scan") console.log((await post("run", {})).message);
else if (action === "submit") {
  let text = "";
  for await (const chunk of process.stdin) {
    text += chunk;
    if (text.length > 50000) throw Error("Batch too large");
  }
  const items = JSON.parse(text);
  if (!Array.isArray(items) || items.length > 10)
    throw Error("Submit an array of at most 10 signals.");
  for (const { kind, value, note, watch } of items)
    await post("signal", { kind, value, note, watch });
  console.log("Saved", items.length, "signals.");
} else throw Error("Use scan or submit.");
