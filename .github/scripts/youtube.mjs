// Writes the newest uploads from DJ GELO's channels to a JSON file. Run by .github/workflows/youtube.yml.
// Usage: node youtube.mjs <file>. The file's current contents are kept for any channel that cannot be read.
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const CHANNELS = [
  { id: "UCwRpPiiww6yUMld7i8RZqqw", name: "DJ GELO" },
  { id: "UCvG-1WwOA2LgoOD3RmQJXpQ", name: "Back 2 the Booth" }
];
const TRIES = 4;

const decode = (text) => text.replace(/&(?:#(\d+)|#x([\da-f]+)|(amp|lt|gt|quot|apos));/gi, (_, dec, hex, name) =>
  name ? { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[name.toLowerCase()] : String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16)));

export const parse = (xml, channel) => xml.split("<entry>").slice(1).map((entry) => {
  const pick = (tag) => decode((entry.match(new RegExp(`<${tag}>([^<]*)</${tag}>`)) || [])[1] || "").trim();
  return { id: pick("yt:videoId"), title: pick("title"), published: pick("published"), channel };
}).filter((video) => /^[\w-]{11}$/.test(video.id) && video.title && !Number.isNaN(Date.parse(video.published)));

// Newest first. A collab that shows up on both channels is listed once.
export const merge = (lists) => [...new Map(lists.flat().map((video) => [video.id, video])).values()]
  .sort((a, b) => Date.parse(b.published) - Date.parse(a.published));

const read = async ({ id, name }) => {
  // The "UULF" list is a channel's full-length videos, without Shorts.
  const url = `https://www.youtube.com/feeds/videos.xml?playlist_id=UULF${id.slice(2)}`;
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`YouTube answered ${response.status}`);
      const videos = parse(await response.text(), name);
      if (!videos.length) throw new Error("the feed was empty");
      return videos;
    } catch (error) {
      if (attempt === TRIES) throw error;
      await new Promise((done) => setTimeout(done, attempt * 5000));
    }
  }
};

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  const saved = await readFile(file, "utf8").then((text) => JSON.parse(text).videos, () => []);
  let failed = 0;
  const lists = await Promise.all(CHANNELS.map((channel) => read(channel).catch((error) => {
    failed += 1;
    console.log(`::warning::${channel.name}: ${error.message}. Keeping the last saved list.`);
    return saved.filter((video) => video.channel === channel.name);
  })));
  const videos = merge(lists);
  console.log(`${videos.length} videos, newest: ${videos[0]?.title}`);
  if (videos.length) await writeFile(file, `${JSON.stringify({ videos }, null, 1)}\n`);
  if (failed === CHANNELS.length && !videos.length) process.exit(1);
}
