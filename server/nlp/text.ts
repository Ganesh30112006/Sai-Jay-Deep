// Text helpers for the local engine: keyword extraction and an extractive summary.

const STOPWORDS = new Set(
  `a about above after again against all also am an and any are as at be because been before being below between both but by
  can could did do does doing down during each even ever every few for from further get got had has have having he her here hers
  him his how however i if in into is it its itself just let me more most much my myself no nor not now of off on once only or
  other our ours out over own really same she should so some still such than that the their them then there these they this
  those through to too under until up us very was we were what when where which while who whom why will with would you your
  yours yourself im ive dont didnt doesnt isnt wasnt cant couldnt wont thats theres one two three got gets getting thing things
  lot lots bit day days time times week weeks month months year years today yesterday tomorrow customer customers please thanks
  thank hi hello dear via per etc`.split(/\s+/)
);

/** Most frequent content words (ties keep first appearance). Removes handles, URLs and numbers. */
export function extractKeywords(text: string, max = 5): string[] {
  const words = text
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[@#]\w+/g, " ")
    .replace(/[^a-z\s'-]/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^['-]+|['-]+$/g, "").replace(/'s$/, ""))
    .filter((w) => w.length > 2 && !STOPWORDS.has(w) && !STOPWORDS.has(w.replace(/'/g, "")));
  const freq = new Map<string, { n: number; first: number }>();
  words.forEach((w, i) => {
    const e = freq.get(w);
    if (e) e.n++;
    else freq.set(w, { n: 1, first: i });
  });
  return Array.from(freq.entries())
    .sort((a, b) => b[1].n - a[1].n || b[0].length - a[0].length || a[1].first - b[1].first)
    .slice(0, max)
    .map(([w]) => w);
}

export function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Extractive summary: returns the sentence that carries the most keyword and topic signal,
 * shortened to ~220 characters. It quotes the customer instead of inventing new text.
 */
export function extractiveSummary(text: string, keywords: string[]): string {
  const sentences = splitSentences(text);
  if (sentences.length === 0) return text.slice(0, 220);
  const kw = new Set(keywords);
  let best = sentences[0], bestScore = -1;
  for (const s of sentences) {
    const tokens = s.toLowerCase().split(/[^a-z']+/);
    const score = tokens.filter((t) => kw.has(t)).length + (/\b(but|however|although|though)\b/i.test(s) ? 0.5 : 0);
    if (score > bestScore) {
      best = s;
      bestScore = score;
    }
  }
  return best.length > 220 ? best.slice(0, 217).trimEnd() + "..." : best;
}
