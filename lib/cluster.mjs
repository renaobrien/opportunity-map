// Story clustering. Groups reports of the same event across sources so one announcement
// counts once. Uses the canonical URL and title overlap, plus embeddings when available.
import { cosine, storyText } from "./embed.mjs";

const STOP = new Set(
  "the and for with from that this into over after about their your has have are was were will its new how why what when who more than amid says said announces launches update updates".split(
    " ",
  ),
);

export function canonicalURL(value) {
  try {
    const url = new URL(value);
    url.hash = "";
    for (const key of [...url.searchParams.keys()])
      if (/^(utm_|ref$|ref_|source$|fbclid$|gclid$|mc_)/i.test(key))
        url.searchParams.delete(key);
    return (
      url.hostname.replace(/^www\./, "").toLowerCase() +
      url.pathname.replace(/\/+$/, "") +
      (url.search || "")
    );
  } catch {
    return "";
  }
}

export function titleWords(title) {
  return new Set(
    String(title || "")
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 3 && !STOP.has(w)),
  );
}

export function overlap(a, b) {
  if (a.size < 4 || b.size < 4) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / (a.size + b.size - shared);
}

// Assigns stories without a cluster to the closest earlier story, or starts a new cluster.
// members: stories that already have a cluster. vectors(texts) is optional.
export async function assign(stories, members, options = {}) {
  const { vectors, similarity = 0.9, titleOverlap = 0.6 } = options;
  const pool = members.map((s) => ({
    ...s,
    canonical: canonicalURL(s.url),
    words: titleWords(s.title),
  }));
  let vecs = null;
  if (vectors && stories.length) {
    const all = await vectors([...pool, ...stories].map(storyText));
    vecs = new Map([...pool, ...stories].map((s, i) => [s.id, all[i]]));
  }
  const result = [];
  for (const story of stories) {
    const canonical = canonicalURL(story.url),
      words = titleWords(story.title);
    let best = null,
      bestScore = 0,
      reason = "";
    for (const m of pool) {
      if (canonical && canonical === m.canonical) {
        best = m;
        reason = "url";
        break;
      }
      const t = overlap(words, m.words);
      if (t >= titleOverlap && t > bestScore) {
        best = m;
        bestScore = t;
        reason = "title";
      }
      if (vecs) {
        const v = cosine(vecs.get(story.id), vecs.get(m.id));
        if (v >= similarity && v > bestScore) {
          best = m;
          bestScore = v;
          reason = "meaning";
        }
      }
    }
    const cluster = best ? best.cluster : story.id;
    result.push({ id: story.id, cluster, reason });
    pool.push({ ...story, cluster, canonical, words });
  }
  return result;
}
