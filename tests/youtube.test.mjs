// Run with: node tests/youtube.test.mjs   (made-up videos only)
import assert from "node:assert/strict";
import { parse, merge } from "../.github/scripts/youtube.mjs";
const entry = (id, title, published) => `<entry><id>yt:video:${id}</id><yt:videoId>${id}</yt:videoId><title>${title}</title><published>${published}</published><media:group><media:title>${title}</media:title></media:group></entry>`;
const a = parse(`<feed><title>Channel</title>${entry("aaaaaaaaaaa", "R&amp;B &#39;26", "2026-12-01T00:00:00+00:00")}${entry("bbbbbbbbbbb", "Collab", "2026-12-30T00:00:00+00:00")}</feed>`, "DJ GELO");
assert.deepEqual(a[0], { id: "aaaaaaaaaaa", title: "R&B '26", published: "2026-12-01T00:00:00+00:00", channel: "DJ GELO" });
const b = parse(entry("bbbbbbbbbbb", "Collab", "2026-12-30T00:00:00+00:00") + entry("bad", "x", "2026-12-30T00:00:00+00:00"), "Back 2 the Booth");
assert.equal(b.length, 1);
assert.deepEqual(merge([a, b]).map((v) => v.id), ["bbbbbbbbbbb", "aaaaaaaaaaa"]);
assert.deepEqual(parse("<html>", "x"), []);
console.log("youtube tests passed");
