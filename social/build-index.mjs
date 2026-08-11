#!/usr/bin/env node
/**
 * Builds social/data/site.json, the ONLY thing the card studio is allowed to read.
 *
 * WHY THIS SCRIPT IS THE WHOLE POINT
 * The Santa Clarita card system this is modelled on has a spine: every card is a
 * number pulled from a live MLS feed at a real timestamp, so no card can say
 * anything the feed does not say. TheLastAddiction has no feed. What it has is an
 * archive: 31 published posts with their own JSON-LD dates, a weight log table
 * printed on the homepage, and three day pages with their own stat rows.
 *
 * So the archive IS the feed. This script reads it out of the HTML that is actually
 * on disk and writes it to one JSON file. Nothing here computes, estimates,
 * projects, or rounds. If a value is not printed on a page, it does not appear in
 * the output, and a card that would need it simply does not get built.
 *
 * The quote set is the one hand-curated input, and even that is VERIFIED: every
 * quote must appear verbatim in the file it claims to come from, or this script
 * exits non-zero and writes nothing. A quote card carrying a sentence Connor never
 * wrote is the single worst failure this system could have, so it is made
 * impossible rather than discouraged.
 *
 * Run:  node social/build-index.mjs        (from the repo root)
 *       node social/build-index.mjs --check   (verify only, write nothing)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOCIAL = path.join(ROOT, 'social');
const OUT = path.join(SOCIAL, 'data', 'site.json');
const CHECK_ONLY = process.argv.includes('--check');

const problems = [];
const warn = (m) => { problems.push(m); };

/* --------------------------------------------------------------- the gate */

/**
 * THE SAFETY GATE. Read this before adding a card.
 *
 * A card is not a blog post. A post arrives with its argument, its caveats and its
 * disclaimer attached, and a reader who chose to open it. A card arrives as one
 * sentence in a stranger's feed, and the stranger may be at their worst moment.
 * So a sentence that is fine in a 2,000-word post can be the wrong thing on a card,
 * and "it is already published on the site" is not the test.
 *
 * These rules are encoded rather than written down because a rule in a document is
 * a rule a future session skips. A rule in the build fails the build.
 *
 * Sources, so nobody has to re-litigate this from memory:
 *  - Meta Community Standards, Suicide/Self-Injury/Eating Disorders: removes
 *    "instructions for extreme weight loss behaviour", and removes restrictive
 *    dieting instructions when carried alongside eating-disorder terminology. That
 *    is an ACCOUNT risk, not a reach risk.
 *  - Beat and NEDA media guidelines: no specific weights, BMI, measurements or
 *    calorie counts; signpost support.
 *  - NIDA "Words Matter" and the Recovery Research Institute Addictionary: the
 *    stigmatised nouns are for first-person use, never pointed at a reader.
 *  - Gearhardt et al., BMJ 2023;383:e075354: food addiction is NOT in DSM-5 or
 *    ICD-11, and no addictive chemical has been identified for food. So the
 *    "clinical reality" and "same as cocaine" framings cannot go on a card even
 *    though they appear on the site.
 *  - YouTube's creator guidance, which happens to satisfy all of the above at once:
 *    focus on the impact of the disorder, not the details of the behaviour.
 */
const GATE = [
  {
    id: 'body-number',
    // Beat and NEDA both draw the line at specific figures. A weight, a goal weight,
    // a waist size or a calorie count on a card is the single cheapest thing to
    // avoid and the one most likely to reach somebody it hurts.
    why: 'carries a specific body number (weight, BMI, waist, calories)',
    // Digits may carry a thousands comma and the unit may be singular. The first
    // version required \d{2,4} with no comma and a plural, so "a 1,000 calorie
    // ambush" walked straight through the rule written to stop exactly that.
    test: (t) => /\b\d[\d,]*(\.\d)?\s?(lbs?|pounds|kg|kilos?)\b/i.test(t)
      || /\b\d[\d,]*\s?(calorie|calories|kcal)\b/i.test(t)
      || /\bBMI\b/i.test(t)
      || /\b\d{2}\s?["”]?\s?(inch|inches|waist)/i.test(t),
  },
  {
    id: 'medical-outcome',
    // Fasting as a substitute for a procedure is a medical claim, and a card is the
    // one format that cannot carry the argument that would have to support it.
    why: 'claims a medical or surgical outcome for fasting',
    test: (t) => /\b(surgery|surgical|scalpel|procedure)\b/i.test(t)
      || /\b(reverses?|heals?|fixes|repairs)\b.{0,30}\b(disease|diabetes|cancer|damage)\b/i.test(t),
  },
  {
    id: 'protocol-instruction',
    // Meta removes instructions for restrictive dieting. Connor's protocol belongs
    // on his own page, where it arrives with the disclaimer that sits under it.
    why: 'reads as a restriction instruction (a protocol belongs on the page, not on a card)',
    test: (t) => /\b(stop eating|do not eat|don'?t eat|zero calories|water fast|dry fast|\d+[- ]day fast|eat nothing|skip (breakfast|lunch|dinner|meals))\b/i.test(t),
  },
  {
    id: 'diagnosis-claim',
    // Not in DSM-5, not in ICD-11. BMJ 2023 says so in the paper that argues FOR
    // taking the construct seriously.
    why: 'states or implies food addiction is a formal diagnosis',
    test: (t) => /food addiction is a (clinical|medical|recognized|recognised|diagnosed)/i.test(t)
      || /\b(diagnosis|diagnosed|disease)\b.{0,40}\bfood addiction\b/i.test(t),
  },
  {
    id: 'drug-equivalence',
    // No addictive chemical has been identified for food. This is the most repeated
    // claim in the niche and it is not supportable.
    why: 'equates food with a specific drug (no addictive chemical has been identified for food)',
    test: (t) => /\b(cocaine|heroin|nicotine|morphine|opioid)\b/i.test(t),
  },
  {
    id: 'second-person-addict',
    // "Are you a food addict" points a stigmatised noun at a stranger. First person
    // is the whole permission structure for this vocabulary.
    why: 'points an addiction label at the reader instead of at the writer',
    test: (t) => /\byou(?:'| a)?re (an? )?(addict|food addict|alcoholic|junkie)\b/i.test(t)
      || /\bare you an? (food )?addict\b/i.test(t),
  },
  {
    id: 'stigma-word',
    // Flagged by NIDA and the Addictionary. Cheap to avoid, and "clean eating"
    // carries its own disordered-eating baggage in a food context.
    why: 'uses a term NIDA or the Addictionary flags (clean/dirty as a status word)',
    test: (t) => /\b(clean|dirty)\b.{0,18}\b(eating|day|streak|record)\b/i.test(t)
      || /\bstayed clean\b/i.test(t),
  },
  {
    id: 'outcome-promise',
    // The FTC's position is that a "results not typical" line does not cure a
    // deceptive testimonial, so the fix is to not make the promise.
    why: 'promises an outcome to the reader',
    test: (t) => /\byou (will|'ll) (lose|drop|burn|shed)\b/i.test(t)
      || /\bguaranteed?\b/i.test(t)
      || /\b(cure|cures|cured)\b/i.test(t),
  },
];

/** Returns the rules a piece of card text trips, empty when it is clear to ship. */
function gate(text) {
  return GATE.filter(r => r.test(text)).map(r => ({ id: r.id, why: r.why }));
}

/**
 * Does this read as the writer talking about himself, or at the reader?
 *
 * Not a blocker on its own: plenty of good second-person lines are simply
 * observations. It rides along on each quote so the studio can sort first-person
 * material to the top, which is where the safe cards live.
 */
function voiceOf(text) {
  const first = /\b(I|I'm|I am|my|me|myself|we|our)\b/i.test(text);
  const second = /\byou(r|'re|'ve|'ll)?\b/i.test(text);
  if (first && !second) return 'first';
  if (second && !first) return 'second';
  if (first && second) return 'mixed';
  return 'neutral';
}

/* ------------------------------------------------------------------ helpers */

const decode = (s) => String(s == null ? '' : s)
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#0?39;|&rsquo;|&lsquo;|&apos;/g, "'")
  .replace(/&ldquo;|&rdquo;/g, '"').replace(/&mdash;/g, ', ').replace(/&ndash;/g, '-')
  .replace(/&nbsp;/g, ' ').replace(/﻿/g, '').replace(/\s+/g, ' ').trim();

/** Visible text of a page, with script/style stripped. Used for quote verification. */
const visibleText = (html) => decode(
  html.replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
);

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function htmlFiles(dir, acc = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) htmlFiles(p, acc);
    else if (name.endsWith('.html')) acc.push(p);
  }
  return acc;
}

/**
 * The live URL a file is served at. Netlify pretty_urls is on, so `foo.html` and
 * `foo/index.html` both resolve to `/blog/foo/`. Normalising to the pretty form is
 * what lets that duplicate pair collapse to one entry instead of being counted twice.
 */
function urlFor(file) {
  const rel = path.relative(ROOT, file).split(path.sep).join('/');
  if (rel.endsWith('/index.html')) return '/' + rel.slice(0, -'index.html'.length);
  return '/' + rel.replace(/\.html$/, '') + '/';
}

/** First JSON-LD node whose @type matches. Returns null rather than throwing. */
function ld(html, wanted) {
  for (const b of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data;
    try { data = JSON.parse(b[1].replace(/^﻿/, '')); } catch { continue; }
    for (const node of (Array.isArray(data) ? data : (data['@graph'] || [data]))) {
      const t = node && node['@type'];
      if ((Array.isArray(t) ? t : [t]).some(x => wanted.includes(x))) return node;
    }
  }
  return null;
}

const metaTag = (html, prop) => {
  const a = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']*)["']`, 'i').exec(html);
  const b = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${prop}["']`, 'i').exec(html);
  return decode((a || b || [])[1] || '');
};

/* -------------------------------------------------------------------- posts */

function buildPosts() {
  const out = [];
  for (const file of htmlFiles(path.join(ROOT, 'blog'))) {
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    if (rel === 'blog/index.html') continue;                 // the archive page, not a post
    const html = fs.readFileSync(file, 'utf8');
    const article = ld(html, ['Article', 'BlogPosting', 'NewsArticle']);
    const raw = (article && article.headline) || (html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '';
    // Strip the site suffix. The card carries the brand lockup already, and repeating
    // it inside the headline is what makes a card look like a search result.
    const title = decode(raw).replace(/\s*\|\s*The Last Addiction.*$/i, '').trim();
    const date = (article && (article.datePublished || article.dateCreated)) || null;
    out.push({
      file: rel,
      url: urlFor(file),
      title,
      date: date ? String(date).slice(0, 10) : null,
      description: (article && decode(article.description)) || metaTag(html, 'og:description') || metaTag(html, 'description'),
      hasVideo: /"@type"\s*:\s*"VideoObject"/.test(html),
      words: visibleText(html).split(/\s+/).filter(Boolean).length,
    });
  }
  // `foo.html` and `foo/index.html` are one published post served two ways. Counting
  // both inflates the archive number on a card, which is exactly the quietly-wrong
  // figure this system exists to prevent. Keep the directory form: sitemap.xml treats
  // it as canonical.
  const byUrl = new Map();
  for (const p of out) {
    const prev = byUrl.get(p.url);
    if (!prev || p.file.endsWith('/index.html')) byUrl.set(p.url, p);
  }
  const list = [...byUrl.values()].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  for (const p of list) if (!p.date) warn(`post has no datePublished, no dated card will be built: ${p.file}`);
  return list;
}

/* --------------------------------------------------------------- weight log */

/**
 * The Real Weight Log table on the homepage, row for row.
 *
 * Rows with `---` for a weight are kept, not dropped. A missed weigh-in IS the
 * record on a page about relapse, and a log that silently omits the days the scale
 * did not happen is a prettier log than the one Connor published.
 */
function buildLog() {
  const html = read('index.html');
  const table = (html.match(/<table[\s\S]*?<\/table>/i) || [])[0];
  if (!table) { warn('no weight-log table found in index.html'); return { fasts: [], rows: [] }; }

  const fasts = [];
  let current = null;
  const rows = [];

  for (const tr of table.matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
    const cells = [...tr[0].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map(m => decode(m[1]));
    if (!cells.length) continue;
    if (/^(Day)$/i.test(cells[0])) continue;                        // header row

    // A section banner: one cell spanning the table, naming the fast.
    if (cells.length === 1 || (cells.length > 1 && cells.slice(1).every(c => !c))) {
      const label = cells[0];
      if (!label) continue;
      current = { label, rows: [] };
      fasts.push(current);
      continue;
    }
    if (cells.length < 3) continue;

    const [day, date, weight, change, status] = [cells[0], cells[1], cells[2], cells[3] || '', cells[4] || ''];
    const num = (s) => { const m = /^[+-]?\d+(\.\d+)?$/.exec(String(s).trim()); return m ? parseFloat(s) : null; };
    const row = {
      fast: current ? current.label : null,
      day: /^\d+$/.test(day) ? Number(day) : null,
      dayRaw: day,
      date,
      weight: num(weight),
      weightRaw: weight,
      change: num(change),
      changeRaw: change,
      status,
    };
    rows.push(row);
    if (current) current.rows.push(row);
  }
  return { fasts: fasts.map(f => ({ label: f.label, rows: f.rows.length })), rows };
}

/* --------------------------------------------------------------- day pages */

/**
 * dayN.html carries a fixed stat strip: a hero weight, then labelled deltas. Read
 * those off the page instead of restating them, so a card and its own day page can
 * never print different numbers for the same morning.
 */
function buildDays() {
  const out = [];
  for (const name of fs.readdirSync(ROOT)) {
    const m = /^day(\d+)\.html$/.exec(name);
    if (!m) continue;
    const html = fs.readFileSync(path.join(ROOT, name), 'utf8');
    const text = visibleText(html);
    const title = decode((html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '')
      .replace(/\s*\|\s*Connor's Cut.*$/i, '').trim();
    // "Day 3 Three Birthdays April 15, 2026 - 41-Day Water Fast - Santa Clarita, CA"
    const dateM = /\b((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4})/.exec(text);
    const protoM = /(\d+)-Day Water Fast/i.exec(text);
    // The stat strip: a number immediately followed by its own label.
    const stats = [];
    for (const s of html.matchAll(/>\s*([+-]?\d[\d.,]*%?|48h\+)\s*<\/div>\s*<div[^>]*>\s*([^<]{2,60}?)\s*<\/div>/gi)) {
      stats.push({ value: decode(s[1]), label: decode(s[2]) });
    }
    out.push({
      file: name,
      url: '/' + name.replace(/\.html$/, ''),
      day: Number(m[1]),
      title,
      date: dateM ? dateM[1] : null,
      protocolDays: protoM ? Number(protoM[1]) : null,
      stats,
    });
  }
  return out.sort((a, b) => a.day - b.day);
}

/* ------------------------------------------------------------------ quotes */

/**
 * The markup a pull-quote is wrapped in, in the order the site adopted them.
 *
 * The April posts use a real <blockquote>. The June and July posts moved to
 * `<div class="pull">` and `class="pullquote"`. Matching only <blockquote> finds 9
 * quotes and silently misses the newest and best writing on the site, which is the
 * kind of miss that looks like the feature simply has nothing to show.
 */
const PULL_PATTERNS = [
  /<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi,
  /<(?:div|p|aside)[^>]*class="[^"]*\b(?:pull|pullquote|callout)\b[^"]*"[^>]*>([\s\S]*?)<\/(?:div|p|aside)>/gi,
];

/**
 * Every pull-quote in the blog, lifted whole.
 *
 * This is the best input in the whole system and it costs nothing. Connor already
 * decided which sentence of each post was the one worth pulling out, and he did it
 * by wrapping it in a blockquote. So the quote cards do not need a human to choose
 * a line and retype it, which is the step where a paraphrase creeps in. The card
 * gets the sentence the post already framed, character for character, plus the URL
 * it came from.
 *
 * The same tagline appears as a blockquote on six pages, so identical text is
 * collapsed to one entry with the earliest post as its home.
 */
function buildBlockquotes(posts) {
  const byText = new Map();
  for (const p of posts) {
    const html = fs.readFileSync(path.join(ROOT, p.file), 'utf8');
    const found = [];
    for (const re of PULL_PATTERNS) for (const m of html.matchAll(re)) found.push(m[1]);
    for (const raw of found) {
      // Drop the attribution line some quotes carry in a <cite> or <footer>.
      const inner = raw.replace(/<(cite|footer)[\s\S]*?<\/\1>/gi, ' ');
      let text = decode(inner.replace(/<[^>]+>/g, ' ')).trim();
      // Strip the decorative quote marks only when they wrap the WHOLE line. The
      // first version stripped either end independently, which turned
      // '"You can always start again tomorrow" is the most dangerous sentence'
      // into a line with one orphaned quote mark in the middle of it.
      const m = /^["“”'](.*)["“”']$/s.exec(text);
      if (m && !/["“”]/.test(m[1])) text = m[1].trim();
      if (text.length < 24 || text.length > 320) continue;
      // A quote that is really a heading or a label, not a sentence.
      if (!/[.!?]$/.test(text)) continue;
      const key = text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const prev = byText.get(key);
      if (!prev) byText.set(key, { text, source: p.file, url: p.url, title: p.title, date: p.date, alsoOn: [] });
      else prev.alsoOn.push(p.url);
    }
  }
  // Run the gate here rather than in the studio. A blocked quote must never reach
  // the browser at all: a card that exists behind a filter is a card that ships the
  // first time somebody removes the filter to debug something else.
  const kept = [], blocked = [];
  for (const q of byText.values()) {
    const hits = gate(q.text);
    if (hits.length) { blocked.push({ ...q, blockedBy: hits }); continue; }
    // Connor's rule is no em dashes, ever. A verbatim quote is his own published
    // text so this is not a correction to make silently, but a card is a fresh
    // surface and the mark should not land on one. Flagged, not dropped, so the
    // studio can push these down and he can decide.
    kept.push({ ...q, voice: voiceOf(q.text), chars: q.text.length, emDash: /[—–]/.test(q.text) });
  }
  // First person first, then shortest. A short line in Connor's own voice is the
  // card that works, and putting them at the top is how the default selection ends
  // up being a good one instead of whichever post happened to sort first.
  const rank = { first: 0, neutral: 1, mixed: 2, second: 3 };
  kept.sort((a, b) => (Number(a.emDash) - Number(b.emDash))
    || (rank[a.voice] - rank[b.voice]) || (a.chars - b.chars));
  return { kept, blocked };
}

/**
 * The hand-curated input, and the one that gets checked hardest.
 *
 * Some of the strongest lines on the site are not in blockquotes: the Hard Truths
 * and the "Are You A Food Addict?" checklist are plain list items on the homepage.
 * Those have to be named by hand. So every entry names a source file, and the text
 * must appear in that file's visible text, verbatim, or the build fails and writes
 * nothing. A quote card carrying a sentence Connor never wrote is the single worst
 * failure this system could have, so it is made impossible rather than discouraged.
 */
function verifyQuotes(posts) {
  const file = path.join(SOCIAL, 'data', 'quotes.json');
  if (!fs.existsSync(file)) { warn('social/data/quotes.json is missing'); return []; }
  const quotes = JSON.parse(fs.readFileSync(file, 'utf8'));
  const byFile = new Map(posts.map(p => [p.file, p]));

  /**
   * Resolve the source file to the URL and title a reader can actually open.
   *
   * Without this a curated quote reaches the card with no title and no url, which
   * showed up two ways: a dangling separator on the card where the title should
   * have been, and the literal string "undefined" in the caption's link. Derived
   * rather than typed into quotes.json, because a hand-typed URL is a URL that
   * rots the next time a slug changes.
   */
  const resolve = (src) => {
    const post = byFile.get(src);
    if (post) return { url: post.url, title: post.title, date: post.date };
    if (src === 'index.html') return { url: '/', title: 'The Last Addiction', date: null };
    const day = /^day(\d+)\.html$/.exec(src);
    if (day) return { url: `/day${day[1]}`, title: `Day ${day[1]}`, date: null };
    return { url: '/', title: '', date: null };
  };
  const cache = new Map();
  const ok = [];
  for (const q of quotes) {
    if (!q.source || !q.text) { warn(`quote is missing source or text: ${JSON.stringify(q).slice(0, 80)}`); continue; }
    const src = path.join(ROOT, q.source);
    if (!fs.existsSync(src)) { warn(`quote source does not exist: ${q.source}`); continue; }
    if (!cache.has(q.source)) cache.set(q.source, visibleText(fs.readFileSync(src, 'utf8')));
    // Compare on a normalised form: the page may carry a curly apostrophe where the
    // JSON carries a straight one, and that is a typography difference, not a
    // different sentence. Everything else must match character for character.
    const norm = (s) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
    if (!norm(cache.get(q.source)).includes(norm(q.text))) {
      warn(`QUOTE NOT FOUND VERBATIM in ${q.source}: "${q.text.slice(0, 70)}..."`);
      continue;
    }
    const hits = gate(q.text);
    if (hits.length) {
      warn(`quote is verbatim but the gate blocks it (${hits.map(h => h.id).join(', ')}): "${q.text.slice(0, 60)}..."`);
      continue;
    }
    ok.push({ ...resolve(q.source), ...q, voice: voiceOf(q.text), chars: q.text.length, emDash: /[—–]/.test(q.text) });
  }
  return ok;
}

/* -------------------------------------------------------------------- build */

const posts = buildPosts();
const log = buildLog();
const days = buildDays();
const bq = buildBlockquotes(posts);
const curated = verifyQuotes(posts);

const dated = posts.filter(p => p.date);
const site = {
  generated: new Date().toISOString(),
  note: 'Generated by social/build-index.mjs from the HTML in this repo. Do not hand-edit. Every value here is printed on a live page; nothing is computed or estimated. Quotes have passed the safety gate documented at the top of that script.',
  posts: {
    count: posts.length,
    dated: dated.length,
    withVideo: posts.filter(p => p.hasVideo).length,
    totalWords: posts.reduce((a, p) => a + p.words, 0),
    firstDate: dated.length ? dated[dated.length - 1].date : null,
    lastDate: dated.length ? dated[0].date : null,
    list: posts,
  },
  // The log and the day-page stats are extracted and kept here because they are the
  // record and the record should not have to be re-derived. NO CARD BUILDS FROM
  // THEM. They are body numbers on an extended-fast protocol, which is the exact
  // combination Meta removes and which Beat and NEDA both ask people not to publish.
  // Left in the file, deliberately unused, so the decision is visible instead of
  // looking like an oversight. See the gate at the top of this script.
  record: { log, days, cardsBuilt: false, reason: 'body numbers plus fasting protocol; see GATE in social/build-index.mjs' },
  quotes: bq.kept,
  curated,
  blocked: bq.blocked.map(b => ({ text: b.text, source: b.source, blockedBy: b.blockedBy })),
};

const hard = problems.filter(p => p.startsWith('QUOTE NOT FOUND'));
for (const p of problems) console.log((hard.includes(p) ? 'FAIL  ' : 'note  ') + p);

if (hard.length) {
  console.error(`\n${hard.length} quote(s) could not be verified against their source page. Nothing written.`);
  process.exit(1);
}

console.log(`\nposts   ${posts.length} (${dated.length} dated, ${site.posts.firstDate} to ${site.posts.lastDate})`);
console.log(`record  ${log.rows.length} log rows, ${days.length} day pages (extracted, NO cards built from them)`);
console.log(`quotes  ${bq.kept.length} blockquotes passed the gate, ${bq.blocked.length} blocked`);
console.log(`curated ${curated.length} hand-picked lines verified verbatim`);
if (bq.blocked.length) {
  console.log('\nblocked by the gate:');
  for (const b of bq.blocked) console.log(`  [${b.blockedBy.map(x => x.id).join(',')}] ${b.text.slice(0, 78)}`);
}

if (CHECK_ONLY) { console.log('\n--check: verified, nothing written.'); process.exit(0); }
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(site, null, 2) + '\n');
console.log(`\nwrote ${path.relative(ROOT, OUT)}`);
