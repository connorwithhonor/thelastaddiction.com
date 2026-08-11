/**
 * The card studio.
 *
 * Ported from SCVoh02142026/src/pages/market-snapshot.astro, which is the shipped
 * version of this idea. The export machinery below (stageCard, liftLayers,
 * downloadCard, videoCard, the save sheet) is a close port on purpose, because
 * every one of those functions carries a fix for a real defect that took a while to
 * find. Where a comment says why something is the way it is, it is describing a bug
 * that happened, not a preference.
 *
 * WHAT IS DIFFERENT HERE IS THE SPINE.
 * The market cards are built on a live MLS feed: every card is a number pulled this
 * second, and the card cannot say anything the feed does not say. This site has no
 * feed. What it has is an archive of 31 published posts, and the pull-quotes inside
 * them. So data/site.json IS the feed, it is generated from the HTML on disk by
 * social/build-index.mjs, and every quote in it has been checked verbatim against
 * the page it came from and run through the safety gate documented in that script.
 *
 * The consequence is a much smaller card set than the market system's twenty-odd,
 * and that is the correct outcome rather than a shortfall. There is not twenty-odd
 * cards' worth of material here that can be put in front of somebody who is
 * struggling. There are four, and they are all true.
 */
import { renderCardMp4, deliverVideo, canRenderVideo, isMobileDevice, DEFAULT_SECONDS } from './card-video.js';
import { toPng } from './vendor/html-to-image.mjs';

const SITE = 'TheLastAddiction.com';
const ORIGIN = 'https://thelastaddiction.com';
/**
 * Printed on every card. This is the one thing the eating-disorder media guidelines
 * actually ask you to DO rather than avoid, and it is the line that makes the whole
 * set defensible if an account is ever reviewed. Both numbers are taken verbatim
 * from the disclaimer already published on the site's homepage.
 */
const SUPPORT = 'Eating disorder support: 1-866-662-1235 · Crisis Text Line: text HOME to 741741';
const MARK_SRC = '/favicon-180.png';

/* ------------------------------------------------------------------ palettes */

/**
 * Two palettes, and Paper is the default.
 *
 * The site is near-black with an ember red, and matching it exactly is the obvious
 * move. It is not the right default. Dark text on a light ground measures better
 * for reading, and the advantage grows as type gets smaller, which is precisely the
 * condition a feed thumbnail creates. The standing design rule on this account is
 * also to build for the person who has to act rather than for the look we like.
 *
 * Ink is here because brand continuity between a post and the page it lands on is
 * worth something real, and because the claim above should be tested rather than
 * asserted. Run both, see which gets read.
 *
 * `accent` is used for type, so it is a darkened ember on Paper: the site's #E8350A
 * on a near-white ground does not clear the 4.5:1 contrast bar and #C42B06 does.
 * `warm` is the RGB triplet the clip's light sweep uses.
 */
const PALETTES = {
  paper: {
    key: 'paper', label: 'Paper (default)',
    bg: '#F7F3EC', panel: '#FFFFFF', ink: '#16120E', dim: '#5E564C',
    accent: '#C42B06', rule: 'rgba(22,18,14,.14)', foot: '#6B6259',
    warm: '255,214,170',
  },
  ink: {
    key: 'ink', label: 'Ink (matches the site)',
    bg: '#0B0A09', panel: '#141210', ink: '#F2EDE4', dim: '#A79C8C',
    accent: '#F5A623', rule: 'rgba(242,237,228,.16)', foot: '#948A7C',
    warm: '255,196,120',
  },
};
let PAL = PALETTES.paper;

const FMTS = [
  { key: '1x1',  w: 1080, h: 1080, label: '1:1 — Instagram, Facebook, LinkedIn', disp: 460 },
  { key: '4x5',  w: 1080, h: 1350, label: '4:5 — Instagram feed, the tallest it allows', disp: 400 },
  { key: '9x16', w: 1080, h: 1920, label: '9:16 — Reels, Stories, Shorts, TikTok', disp: 320 },
  { key: '16x9', w: 1920, h: 1080, label: '16:9 — YouTube, X, landscape', disp: 840 },
  { key: '851',  w: 851,  h: 315,  label: '851×315 — Facebook cover', disp: 780 },
];
const fmtBy = (k) => FMTS.find(f => f.key === k) || FMTS[0];

/* -------------------------------------------------------------------- state */

let DATA = null;
let CLIPSECS = DEFAULT_SECONDS;
let CLIPSOUND = true;
let MARK = MARK_SRC;                       // replaced with a data URI by preloadMark()
const SEL = { quote: 0, quoteFmt: '1x1', postFmt: '1x1', archiveFmt: '1x1' };

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Inline the brand mark as a data URI BEFORE any card renders.
 *
 * html-to-image re-fetches every <img> at capture time to inline it. On iOS that
 * re-fetch races the rasterizer, which is what produces the classic "logo missing on
 * the first tap", and it can resolve a stale cached copy. Embedding the bytes up
 * front removes the fetch entirely so the export can never miss the mark or grab an
 * old one.
 */
async function preloadMark() {
  try {
    const blob = await (await fetch(MARK_SRC, { cache: 'no-store' })).blob();
    MARK = await new Promise((res, rej) => {
      const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob);
    });
  } catch { /* keep the URL as a fallback */ }
}

/* ------------------------------------------------------------- card pieces */

/**
 * Every size on a card is expressed against `px`, the scale factor for this format,
 * so one builder serves a 315px-tall cover and a 1920px-tall story without a second
 * set of numbers to keep in sync.
 */
const scaleFor = (fmt) => Math.min(fmt.w, fmt.h) / 1080;

/** The pad every card breathes inside. Tighter on the cover, which has no room. */
const padFor = (fmt) => (fmt.key === '851' ? 26 : Math.round(78 * scaleFor(fmt)));

function shell(fmt, inner, opts = {}) {
  const px = scaleFor(fmt);
  const pad = padFor(fmt);
  return `<div class="card" style="position:relative;overflow:hidden;width:${fmt.w}px;height:${fmt.h}px;
      background:${PAL.bg};color:${PAL.ink};
      font-family:'Barlow Condensed',system-ui,Arial,sans-serif;
      display:flex;flex-direction:column;padding:${pad}px;
      ${opts.extra || ''}">
    <div style="position:absolute;left:0;top:0;width:100%;height:${Math.max(6, Math.round(10 * px))}px;background:${PAL.accent}"></div>
    ${inner}
  </div>`;
}

/** The lockup row: the shield, the wordmark, and a hairline under them. */
function lockup(fmt) {
  const px = scaleFor(fmt);
  const h = Math.round((fmt.key === '851' ? 44 : 62) * (fmt.key === '851' ? 1 : px));
  return `<div style="display:flex;align-items:center;gap:${Math.round(18 * px)}px;flex:none">
    <img data-anim="mark" src="${MARK}" alt="" style="width:${h}px;height:${h}px;object-fit:contain;display:block">
    <div style="font-family:'Bebas Neue',sans-serif;font-size:${Math.round((fmt.key === '851' ? 30 : 40) * (fmt.key === '851' ? 1 : px))}px;
                letter-spacing:.055em;line-height:1;color:${PAL.ink}">THE LAST ADDICTION</div>
  </div>`;
}

/**
 * The footer: the URL, then the support line.
 *
 * The support line is not optional and there is no card variant without it. It is
 * the one affirmative instruction in the eating-disorder media guidelines, and on a
 * brand about food and fasting it is the difference between a card that can be
 * defended and one that cannot.
 */
function footer(fmt) {
  const px = scaleFor(fmt);
  const big = Math.round((fmt.key === '851' ? 20 : 30) * (fmt.key === '851' ? 1 : px));
  const small = Math.round((fmt.key === '851' ? 12 : 20) * (fmt.key === '851' ? 1 : px));
  return `<div style="flex:none;margin-top:${Math.round(22 * px)}px">
    <div style="height:1px;background:${PAL.rule};margin-bottom:${Math.round(16 * px)}px"></div>
    <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:${Math.round(20 * px)}px">
      <div style="font-family:'Bebas Neue',sans-serif;font-size:${big}px;letter-spacing:.05em;line-height:1;color:${PAL.accent}">${SITE}</div>
      <div style="font-size:${small}px;line-height:1.35;color:${PAL.foot};text-align:right;max-width:62%">${SUPPORT}</div>
    </div>
  </div>`;
}

/**
 * Split a quote into the units the clip reveals one at a time.
 *
 * Sentences, not lines, and not words. A word-by-word reveal is a tiktok caption
 * effect and it makes a serious sentence look like a gimmick. A whole-block fade is
 * a poster switching on. Sentence by sentence is the rhythm the sentence was written
 * in, which is the point: it should arrive the way it would be said.
 */
/**
 * Trim to a length without cutting a word in half.
 *
 * A hard slice produced "How to spot the AI addiction nobod" on the post card,
 * which reads as a broken template rather than as an excerpt. Prefer ending on a
 * sentence; fall back to the last whole word and mark the cut.
 */
function clip(text, max) {
  const s = String(text || '').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const sentenceEnd = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  if (sentenceEnd > max * 0.55) return cut.slice(0, sentenceEnd + 1);
  const wordEnd = cut.lastIndexOf(' ');
  return (wordEnd > 0 ? cut.slice(0, wordEnd) : cut).replace(/[,;:]$/, '') + '…';
}

function sentences(text) {
  const out = String(text).match(/[^.!?]+[.!?]*\s*/g) || [text];
  return out.map(s => s.trim()).filter(Boolean);
}

/**
 * Pick a type size that actually fits, instead of trusting one constant.
 *
 * A 32-character line and a 272-character line cannot share a font size on a 1080
 * square. Without this the long quotes silently overflow the card and get clipped by
 * the export, which is invisible in the preview and obvious in the finished PNG.
 * The curve is measured against Barlow Condensed at these widths rather than derived.
 */
function quoteSize(fmt, chars) {
  const px = scaleFor(fmt);
  const area = (fmt.w * fmt.h) / (1080 * 1080);
  // Characters that comfortably fit at the base size, scaled by how much card there is.
  const base = 96 * px * Math.sqrt(area);
  const fitted = base * Math.sqrt(70 / Math.max(28, chars));
  return Math.max(Math.round(20 * px), Math.round(Math.min(base, fitted)));
}

/* ------------------------------------------------------------ card builders */

/**
 * The quote card. The core of the whole system.
 *
 * The text is a pull-quote the site already framed as a pull-quote, carried across
 * character for character, with the post it came from named underneath so it can be
 * checked. Nothing on this card is written by the studio.
 */
function buildQuote(fmt) {
  const q = DATA.allQuotes[SEL.quote];
  if (!q) return shell(fmt, '<div>No quote selected.</div>');
  const px = scaleFor(fmt);
  const wide = fmt.key === '851';
  const size = quoteSize(fmt, q.text.length);
  const parts = sentences(q.text);

  const body = parts.map(s => `<div data-anim="line" style="
      font-size:${size}px;font-weight:600;line-height:1.16;letter-spacing:-.005em;
      color:${PAL.ink};margin-bottom:${Math.round(size * 0.22)}px">${esc(s)}</div>`).join('');

  // Join only the parts that exist. Building this as a fixed
  // "label · title · date" string leaves a dangling separator whenever a quote has
  // no title, which is every curated line taken off the homepage.
  const bits = [q.label, q.title, q.date].filter(Boolean).map(esc);
  const attrib = bits.length ? `<div data-anim="line" style="margin-top:${Math.round(26 * px)}px;
      font-size:${Math.round((wide ? 15 : 23) * (wide ? 1 : px))}px;line-height:1.4;color:${PAL.dim}">
      <span style="color:${PAL.accent};font-weight:700">${bits[0]}</span>${bits.slice(1).map(b => ' &nbsp;·&nbsp; ' + b).join('')}
    </div>` : '';

  return shell(fmt, `
    ${lockup(fmt)}
    <div style="flex:1;display:flex;flex-direction:column;justify-content:center;padding:${Math.round(30 * px)}px 0">
      ${body}${attrib}
    </div>
    ${footer(fmt)}`);
}

/**
 * The new-post card. The workhorse for the daily cadence.
 *
 * Title, date, and the URL it lives at. No summary written for the occasion: the
 * description comes off the post's own meta tag, so this card cannot describe the
 * post as something the post does not say.
 */
function buildPost(fmt) {
  const p = DATA.latest;
  if (!p) return shell(fmt, '<div>No dated post found.</div>');
  const px = scaleFor(fmt);
  const wide = fmt.key === '851';
  const size = quoteSize(fmt, Math.max(40, p.title.length)) * 0.92;
  const dateTxt = p.date ? new Date(p.date + 'T12:00:00').toLocaleDateString('en-US',
    { month: 'long', day: 'numeric', year: 'numeric' }) : '';

  return shell(fmt, `
    ${lockup(fmt)}
    <div style="flex:1;display:flex;flex-direction:column;justify-content:center;padding:${Math.round(30 * px)}px 0">
      <div data-anim="line" style="font-family:'Bebas Neue',sans-serif;font-size:${Math.round((wide ? 20 : 34) * (wide ? 1 : px))}px;
           letter-spacing:.10em;color:${PAL.accent};margin-bottom:${Math.round(20 * px)}px">NEW ON THE WAR JOURNAL</div>
      <div data-anim="line" style="font-size:${Math.round(size)}px;font-weight:700;line-height:1.12;letter-spacing:-.008em;color:${PAL.ink}">${esc(p.title)}</div>
      ${p.description && !wide ? `<div data-anim="line" style="margin-top:${Math.round(24 * px)}px;font-size:${Math.round(26 * px)}px;
           line-height:1.42;color:${PAL.dim}">${esc(clip(p.description, 190))}</div>` : ''}
      <div data-anim="line" style="margin-top:${Math.round(26 * px)}px;font-family:'DM Mono',monospace;
           font-size:${Math.round((wide ? 14 : 21) * (wide ? 1 : px))}px;color:${PAL.dim}">${esc(dateTxt)}&nbsp; ${esc(ORIGIN + p.url)}</div>
    </div>
    ${footer(fmt)}`);
}

/**
 * The archive card.
 *
 * The one counting number in the set, and it is deliberately a count of writing
 * rather than a count of anything about a body. A counter that only ever goes up is
 * also the safe shape: a public streak that resets to zero on a bad day is a
 * machine for turning one bad day into a worse week, which is the abstinence
 * violation effect with a number attached. This one cannot reset.
 */
function buildArchive(fmt) {
  const px = scaleFor(fmt);
  const wide = fmt.key === '851';
  const a = DATA.archive;
  const fmtDate = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

  return shell(fmt, `
    ${lockup(fmt)}
    <div style="flex:1;display:flex;flex-direction:column;justify-content:center;padding:${Math.round(24 * px)}px 0">
      <div data-anim="hero" style="font-family:'Bebas Neue',sans-serif;font-size:${Math.round((wide ? 120 : 300) * (wide ? 1 : px))}px;
           line-height:.86;letter-spacing:-.01em;color:${PAL.accent}">${a.count}</div>
      <div data-anim="line" style="font-family:'Bebas Neue',sans-serif;font-size:${Math.round((wide ? 26 : 56) * (wide ? 1 : px))}px;
           letter-spacing:.06em;color:${PAL.ink};margin-top:${Math.round(10 * px)}px">POSTS, WRITTEN IN PUBLIC</div>
      <div data-anim="line" style="margin-top:${Math.round(18 * px)}px;font-size:${Math.round((wide ? 15 : 27) * (wide ? 1 : px))}px;
           line-height:1.4;color:${PAL.dim}">${esc(fmtDate(a.firstDate))} to ${esc(fmtDate(a.lastDate))}.<br>Every one of them still up.</div>
    </div>
    ${footer(fmt)}`);
}

/** The Facebook cover. Lockup, the thesis line, the URL. Nothing else fits. */
function buildCover(fmt) {
  return shell(fmt, `
    <div style="flex:1;display:flex;flex-direction:column;justify-content:center">
      ${lockup(fmt)}
      <div data-anim="line" style="margin-top:16px;font-size:26px;font-weight:600;line-height:1.2;color:${PAL.ink};max-width:66%">
        Food is the one addiction where you cannot simply abstain.</div>
    </div>
    ${footer(fmt)}`);
}

const CARDS = [
  { key: 'quote',   title: 'Quote', build: buildQuote,
    blurb: 'A pull-quote the site already framed as a pull-quote, carried across word for word, with the post it came from named on the card.' },
  { key: 'post',    title: 'New Post', build: buildPost,
    blurb: 'The most recent dated post. Title and description come off the post\'s own markup, so this cannot describe it as something it is not.' },
  { key: 'archive', title: 'The Archive', build: buildArchive,
    blurb: 'A count of writing, not of anything about a body, and a number that only ever goes up.' },
  { key: 'cover',   title: 'Facebook Cover', build: buildCover, fixed: '851',
    blurb: 'The lockup and the thesis line, at Facebook\'s cover size.' },
];

/* ---------------------------------------------------------------- captions */

/**
 * The caption that ships with the card.
 *
 * It always ends with the support line and a plain statement that this is one
 * person's experience. Not because a disclaimer cures anything, it does not, but
 * because the caption is where the context that a card cannot carry has to live.
 */
function captionFor(key) {
  const tail = `\n\nThis is one man's experience, written down as it happened. It is not medical advice and it is not a plan for you.\n\n${SUPPORT}\n\n${ORIGIN}`;
  if (key === 'quote') {
    const q = DATA.allQuotes[SEL.quote];
    return `"${q.text}"\n\nFrom: ${q.title || 'The War Journal'}${q.date ? ' (' + q.date + ')' : ''}\n${ORIGIN}${q.url || '/'}${tail}`;
  }
  if (key === 'post') {
    const p = DATA.latest;
    return `New: ${p.title}\n\n${p.description || ''}\n\n${ORIGIN}${p.url}${tail}`;
  }
  if (key === 'archive') {
    const a = DATA.archive;
    return `${a.count} posts, written in public, from ${a.firstDate} to ${a.lastDate}. Every one of them still up.\n\nNothing has been taken down, including the parts that did not go well.${tail}`;
  }
  return `The Last Addiction. Food is the one addiction where you cannot simply abstain.${tail}`;
}

/* -------------------------------------------------------------------- chips */

function chipRow(id, items, current, onPick) {
  const box = document.getElementById(id);
  if (!box) return;
  box.innerHTML = items.map(([v, label]) =>
    `<button class="chip${String(v) === String(current) ? ' on' : ''}" data-v="${esc(String(v))}">${esc(label)}</button>`).join('');
  box.querySelectorAll('.chip').forEach(b =>
    b.addEventListener('click', () => onPick(b.getAttribute('data-v'))));
}

function renderControls() {
  chipRow('pal', Object.values(PALETTES).map(p => [p.key, p.label]), PAL.key,
    v => { PAL = PALETTES[v]; renderControls(); render(); });
  chipRow('secs', [[7, '7 sec'], [3, '3 sec']], CLIPSECS,
    v => { CLIPSECS = Number(v); renderControls(); });
  chipRow('snd', [['on', 'Sound on'], ['off', 'Silent']], CLIPSOUND ? 'on' : 'off',
    v => { CLIPSOUND = v === 'on'; renderControls(); });
}

/* -------------------------------------------------------------------- render */

/**
 * Preview width. Shrinks the on-screen box to fit a narrow phone. Never touches the
 * export, which always renders at true fmt.w by fmt.h.
 */
const dispFor = (fmt) => Math.min(fmt.disp, Math.max(220, window.innerWidth - 44));
const dlLabel = () => isMobileDevice() ? 'Save Image' : 'Download PNG';
const mp4Label = () => isMobileDevice() ? 'Share MP4' : 'Download MP4';

function fmtKeyFor(card) {
  if (card.fixed) return card.fixed;
  return SEL[card.key + 'Fmt'] || '1x1';
}

function render() {
  const wrap = document.getElementById('wrap');
  wrap.innerHTML = CARDS.map(card => {
    const fmt = fmtBy(fmtKeyFor(card));
    const disp = dispFor(fmt);
    const scale = disp / fmt.w;
    const picker = card.key === 'quote' ? `<div class="qpick" id="qpick"></div>` : '';
    const fmtChips = card.fixed ? '' : `<div class="chips" id="fmt-${card.key}"></div>`;
    return `<div class="block">
      <div class="blabel">
        <div class="t">${esc(card.title)} &nbsp;<span style="color:#7d7468;font-weight:400">${esc(fmt.label)}</span></div>
        <div class="btns">
          <button class="dl" data-dl="${card.key}">${dlLabel()}</button>
          <button class="mp4" data-mp4="${card.key}">${mp4Label()}</button>
        </div>
      </div>
      <p class="sub" style="margin:0 0 10px">${esc(card.blurb)}</p>
      ${fmtChips}${picker}
      <div class="stage">
        <div class="scaledbox" style="width:${disp}px;height:${Math.round(fmt.h * scale)}px">
          <div id="card-${card.key}" style="position:absolute;left:0;top:0;transform:scale(${scale});transform-origin:top left">
            ${card.build(fmt)}
          </div>
        </div>
      </div>
      <div class="cap">
        <div class="caphead">
          <span class="capttl">Caption</span>
          <button class="copy" data-copy="${card.key}">Copy</button>
          <span class="capcount" id="cc-${card.key}"></span>
        </div>
        <textarea class="capbox" id="cap-${card.key}">${esc(captionFor(card.key))}</textarea>
      </div>
    </div>`;
  }).join('');

  // Format chips per card.
  for (const card of CARDS) {
    if (card.fixed) continue;
    chipRow('fmt-' + card.key, FMTS.map(f => [f.key, f.label.split(' — ')[0]]), fmtKeyFor(card),
      v => { SEL[card.key + 'Fmt'] = v; render(); });
  }

  // Quote picker.
  const pick = document.getElementById('qpick');
  if (pick) {
    pick.innerHTML = DATA.allQuotes.map((q, i) =>
      `<button class="qrow${i === SEL.quote ? ' on' : ''}" data-q="${i}">${esc(q.text)}
        <span class="meta">${esc(q.label || q.title || '')}${q.emDash ? '  ·  contains an em dash' : ''}  ·  ${q.chars} chars</span>
      </button>`).join('');
    pick.querySelectorAll('.qrow').forEach(b => b.addEventListener('click', () => {
      SEL.quote = Number(b.getAttribute('data-q')); render();
      document.getElementById('qpick').scrollTop = b.offsetTop - 90;
    }));
  }

  wrap.querySelectorAll('[data-dl]').forEach(b => b.addEventListener('click', () => downloadCard(b.getAttribute('data-dl'), b)));
  wrap.querySelectorAll('[data-mp4]').forEach(b => b.addEventListener('click', () => videoCard(b.getAttribute('data-mp4'), b)));
  wrap.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', async () => {
    const k = b.getAttribute('data-copy');
    try { await navigator.clipboard.writeText(document.getElementById('cap-' + k).value); b.textContent = 'Copied'; }
    catch { b.textContent = 'Select and copy'; }
    setTimeout(() => { b.textContent = 'Copy'; }, 1800);
  }));
  for (const card of CARDS) {
    const ta = document.getElementById('cap-' + card.key), cc = document.getElementById('cc-' + card.key);
    const upd = () => { cc.textContent = ta.value.length + ' chars'; };
    ta.addEventListener('input', upd); upd();
  }
}

/* ------------------------------------------------------------------ exports */

/**
 * Clone a card off-screen at true pixel size.
 *
 * Extracted so the video path cannot drift from the still path: same clone, same
 * font wait, same image decode, same warm-up render. The on-screen card lives inside
 * a scaled preview box, so it has to be lifted out of that transform before capture
 * or the export inherits the scale.
 */
async function stageCard(key, fmt) {
  const node = document.getElementById('card-' + key);
  if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch {} }
  const clone = node.cloneNode(true);
  clone.style.transform = 'none'; clone.style.position = 'static';
  clone.style.top = ''; clone.style.left = ''; clone.style.margin = '0';
  const holder = document.createElement('div');
  holder.style.cssText = `position:fixed;left:-100000px;top:0;width:${fmt.w}px;height:${fmt.h}px;overflow:visible;background:${PAL.bg};`;
  holder.appendChild(clone);
  document.body.appendChild(holder);
  await new Promise(r => setTimeout(r, 60));
  // Wait for every image to load AND decode before capture. This is the
  // deterministic fix for "mark missing on the first tap": iOS Safari would
  // rasterize the foreignObject before the PNG finished decoding.
  await Promise.all([...clone.querySelectorAll('img')].map(im => {
    const loaded = im.complete ? Promise.resolve() : new Promise(res => { im.onload = res; im.onerror = res; });
    return loaded.then(() => im.decode ? im.decode().catch(() => {}) : null);
  }));
  return { holder, clone };
}

/* ---- MP4 layer lift ----------------------------------------------------- */

// "31" / "$412" / "68%". Anything that is not a number at heart returns null and
// simply reveals in place instead of counting.
const NUM_RE = /^\s*([^\d-]*?)\s*(-?[\d,]+(?:\.\d+)?)\s*([^\d]*?)\s*$/;
function parseNum(txt) {
  const m = NUM_RE.exec(String(txt == null ? '' : txt).replace(/ /g, ' ').trim());
  if (!m) return null;
  const raw = m[2], value = parseFloat(raw.replace(/,/g, ''));
  if (!isFinite(value)) return null;
  const dot = raw.indexOf('.');
  return { prefix: m[1] || '', suffix: m[3] || '', value, decimals: dot < 0 ? 0 : raw.length - dot - 1, grouped: raw.indexOf(',') >= 0 };
}

// text-shadow is comma separated, but so is rgba(), so a plain split breaks every
// shadow on the card. Track paren depth instead.
function splitShadows(s) {
  const out = []; let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(') depth++; else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

/**
 * Read the type styling off the element rather than hard-coding it, so when the card
 * design changes the counting number follows it. Hard-coding here is how a count-up
 * quietly ends up looking flatter and cheaper than the still it is standing in for.
 */
function computedTextStyle(el) {
  const cs = getComputedStyle(el), shadows = [];
  if (cs.textShadow && cs.textShadow !== 'none') {
    for (const part of splitShadows(cs.textShadow)) {
      const col = /(rgba?\([^)]*\)|#[0-9a-f]{3,8})/i.exec(part);
      const nums = (part.replace(/rgba?\([^)]*\)/ig, '').match(/-?[\d.]+px/g) || []).map(parseFloat);
      shadows.push({ color: col ? col[1] : 'rgba(0,0,0,.4)', dx: nums[0] || 0, dy: nums[1] || 0, blur: nums[2] || 0 });
    }
  }
  const sw = parseFloat(cs.webkitTextStrokeWidth || '0') || 0;
  return {
    font: `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize}/${cs.fontSize} ${cs.fontFamily}`,
    color: cs.color,
    letterSpacing: cs.letterSpacing === 'normal' ? '' : cs.letterSpacing,
    // Read across so the counting number lands where the sprite lands. Without it a
    // left-aligned hero draws its count centred and the cross-fade shows the figure
    // in two places at once. `start` and `end` are the logical-property spellings
    // Chrome reports for a default-aligned block.
    textAlign: (cs.textAlign === 'start' || cs.textAlign === 'end') ? 'left' : cs.textAlign,
    shadows,
    strokeColor: sw > 0 ? (cs.webkitTextStrokeColor || null) : null,
    strokeWidth: sw,
  };
}

const rectIn = (el, base) => {
  const r = el.getBoundingClientRect();
  return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height };
};

// Inherited properties do not survive being lifted out of the card, so they get
// copied onto the sprite clone explicitly. Miss textAlign and a centred number
// renders hard left in its own sprite.
const SPRITE_INHERIT = ['textAlign', 'color', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle',
  'lineHeight', 'letterSpacing', 'textTransform', 'whiteSpace', 'fontVariantNumeric'];

/**
 * A transparent cut-out of one element. The padding matters: an element with a soft
 * shadow rendered at its own box size gets the shadow sheared off at the edges.
 *
 * THE CAPTURED BOX MUST NOT BE THE OFF-SCREEN ONE.
 * html-to-image rasterizes by wrapping the node in an SVG foreignObject, and it
 * carries the node's own positioning across. So capturing a box that is itself
 * `position:fixed; left:-100000px` positions it 100000px outside the foreignObject's
 * viewport, and every sprite comes back fully transparent. Measured: 0.0% opaque
 * pixels before this split, 18.6% after, on the same element.
 *
 * The symptom is quiet and easy to miss, which is why this comment is long. Nothing
 * throws. The still export is perfect, because that path captures the card rather
 * than its holder. Only the clip is wrong, and only in that the moving layer is
 * invisible for the whole animation and then pops in at the end when the parity
 * frame draws the real PNG over the top. It reads as an intentional late reveal.
 *
 * So: `outer` carries the off-screen positioning, `box` is static and is what gets
 * captured.
 */
async function spriteFor(el, rect, pad) {
  const cs = getComputedStyle(el);
  const clone = el.cloneNode(true);
  SPRITE_INHERIT.forEach(p => { try { clone.style[p] = cs[p]; } catch {} });
  clone.style.margin = '0'; clone.style.position = 'static';
  clone.style.width = rect.w + 'px'; clone.style.height = rect.h + 'px';

  const box = document.createElement('div');
  box.style.cssText = 'position:static;box-sizing:content-box;overflow:visible;background:transparent;'
    + `padding:${pad}px;width:${rect.w}px;height:${rect.h}px;`;
  box.appendChild(clone);
  const outer = document.createElement('div');
  outer.style.cssText = 'position:fixed;left:-100000px;top:0;width:0;height:0;overflow:visible;';
  outer.appendChild(box);
  document.body.appendChild(outer);

  await new Promise(r => setTimeout(r, 20));
  await Promise.all([...box.querySelectorAll('img')].map(im =>
    im.complete ? Promise.resolve() : new Promise(res => { im.onload = res; im.onerror = res; })));
  let url = null;
  try { url = await toPng(box, { width: rect.w + pad * 2, height: rect.h + pad * 2, pixelRatio: 1, cacheBust: false }); } catch {}
  outer.remove();
  return url;
}

/**
 * Returns the layers plus the elements to hide for the base plate.
 *
 * Hiding is `visibility`, NOT `display`. display:none collapses the flex column
 * these sit in and reflows the whole card, so the base would no longer line up with
 * the full render and every reveal would land in the wrong place.
 */
async function liftLayers(clone, fmt) {
  const base = clone.getBoundingClientRect();
  const out = { hero: null, mark: null, lines: [], hide: [] };
  const pad = Math.round(Math.max(24, fmt.h * 0.05));

  let heroEl = null, heroArea = 0;
  clone.querySelectorAll('[data-anim="hero"]').forEach(el => {
    const r = el.getBoundingClientRect(), a = r.width * r.height;
    if (a > heroArea) { heroArea = a; heroEl = el; }
  });
  if (heroEl && heroArea > 16) {
    const rect = rectIn(heroEl, base);
    const src = await spriteFor(heroEl, rect, pad);
    if (src) {
      out.hero = { sprite: { ...rect, src, pad }, num: parseNum(heroEl.textContent), numRect: rect, style: computedTextStyle(heroEl) };
      out.hide.push(heroEl);
    }
  }

  // The mark is baked into the card art, so it has to come out before it can be
  // animated, otherwise the clip shows it twice.
  const markEl = clone.querySelector('[data-anim="mark"]');
  if (markEl) {
    const rect = rectIn(markEl, base);
    if (rect.w > 4) {
      const p = Math.round(Math.max(12, fmt.h * 0.02));
      const src = await spriteFor(markEl, rect, p);
      // Falling back to the raw image loses nothing but the padding, and never the clip.
      out.mark = { ...rect, src: src || markEl.src, pad: src ? p : 0 };
      out.hide.push(markEl);
    }
  }

  clone.querySelectorAll('[data-anim="line"]').forEach(el => {
    const rect = rectIn(el, base);
    if (rect.w < 4 || rect.h < 4) return;
    out.lines.push({ rect });
    out.hide.push(el);
  });

  return out;
}

/* ---- filenames ---------------------------------------------------------- */

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const stamp = () => new Date().toISOString().slice(0, 10);

function fileBase(key) {
  const fmt = fmtBy(fmtKeyFor(CARDS.find(c => c.key === key)));
  const parts = ['tla', key];
  if (key === 'quote') parts.push(slug(DATA.allQuotes[SEL.quote].text));
  if (key === 'post') parts.push(slug(DATA.latest.title));
  if (key === 'archive') parts.push(String(DATA.archive.count) + '-posts');
  parts.push(PAL.key, fmt.key, stamp());
  return parts.filter(Boolean).join('-');
}

/* ---- save sheet --------------------------------------------------------- */

/**
 * Mobile save sheet. Desktop never sees this: it gets the normal instant download.
 * The primary path hands the real PNG file to the OS share sheet, which on iOS and
 * Android exposes a genuine "Save Image" action. That is far more reliable than
 * long-press on a data-URI <img>, which modern iOS often refuses to save.
 */
function showSaveSheet(dataUrl, filename) {
  let ov = document.getElementById('savesheet');
  if (!ov) { ov = document.createElement('div'); ov.id = 'savesheet'; document.body.appendChild(ov); }
  ov.hidden = false;
  ov.innerHTML = `<div class="ss-bar">
      <div class="ss-hint">Tap <b>Save Image</b>. If a share sheet opens, choose <b>Save Image</b>. Or press and hold the picture.</div>
      <button class="ss-close" id="ss-close">Close</button></div>
    <div class="ss-actions"><button class="ss-save" id="ss-save">Save Image</button></div>
    <div class="ss-imgwrap"><img src="${dataUrl}" alt="${esc(filename)}"></div>`;
  document.getElementById('ss-close').addEventListener('click', () => { ov.hidden = true; ov.innerHTML = ''; });
  const saveBtn = document.getElementById('ss-save');
  saveBtn.addEventListener('click', async () => {
    const prev = saveBtn.textContent; saveBtn.textContent = 'Preparing…'; saveBtn.disabled = true;
    try {
      const blob = await (await fetch(dataUrl)).blob();
      const file = new File([blob], filename, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file] });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = url; a.download = filename;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }
    } catch { /* cancelled, or unsupported: the press-and-hold image is the fallback */ }
    finally { saveBtn.textContent = prev; saveBtn.disabled = false; }
  });
}

/* ---- the two buttons ---------------------------------------------------- */

async function downloadCard(key, btn) {
  const fmt = fmtBy(fmtKeyFor(CARDS.find(c => c.key === key)));
  const old = btn.textContent; btn.textContent = 'Rendering…'; btn.disabled = true;
  let holder = null;
  try {
    const staged = await stageCard(key, fmt);
    holder = staged.holder;
    // One throwaway warm-up render. iOS Safari's FIRST foreignObject rasterize can
    // still drop an image even after decode; the second call is reliable. This makes
    // the first tap behave like a second tap. cacheBust is OFF: the mark is already
    // an inline data URI and appending "?t=..." to a data URI corrupts it.
    try { await toPng(staged.clone, { width: fmt.w, height: fmt.h, pixelRatio: 1, backgroundColor: PAL.bg, cacheBust: false }); } catch {}
    // pixelRatio 2 exports at double resolution. Platforms downscale it and the
    // result stays crisp on a retina screen.
    const dataUrl = await toPng(staged.clone, { width: fmt.w, height: fmt.h, pixelRatio: 2, backgroundColor: PAL.bg, cacheBust: false });
    const filename = fileBase(key) + '.png';
    if (isMobileDevice()) showSaveSheet(dataUrl, filename);
    else { const a = document.createElement('a'); a.download = filename; a.href = dataUrl; a.click(); }
  } catch (e) {
    alert('Could not render this card: ' + (e && e.message || e));
  } finally { holder?.remove(); btn.textContent = old; btn.disabled = false; }
}

async function videoCard(key, btn) {
  if (!canRenderVideo()) {
    alert('This browser cannot make MP4s yet. Safari 17+, iOS 17+ or Chrome will work.');
    return;
  }
  const fmt = fmtBy(fmtKeyFor(CARDS.find(c => c.key === key)));
  const old = btn.textContent; btn.disabled = true; btn.textContent = '0%';
  let holder = null;
  try {
    const staged = await stageCard(key, fmt);
    holder = staged.holder;
    // pixelRatio 1: the clip is encoded at card size, so a 2x plate would just be
    // downscaled again and cost a phone the memory for nothing.
    const shot = () => toPng(staged.clone, { width: fmt.w, height: fmt.h, pixelRatio: 1, backgroundColor: PAL.bg, cacheBust: false });
    // The first call is thrown away on purpose: html-to-image needs one pass to prime
    // fonts and images or the real one renders half-dressed.
    try { await shot(); } catch {}
    // FULL first, with everything visible. This is the same image the PNG button
    // exports, and the clip ends on it, so the last frame of the video and the still
    // are the same picture.
    const full = await shot();
    btn.textContent = '2%';
    const L = await liftLayers(staged.clone, fmt);
    L.hide.forEach(el => { el.style.visibility = 'hidden'; });
    const base = await shot();

    const blob = await renderCardMp4({
      base, full, hero: L.hero, mark: L.mark, lines: L.lines,
      fmt, seconds: CLIPSECS, sound: CLIPSOUND, bg: PAL.bg, warm: PAL.warm,
      onProgress: (f) => { btn.textContent = Math.round(f * 100) + '%'; },
    });
    btn.textContent = 'Saving…';
    const how = await deliverVideo(blob, `${fileBase(key)}-${CLIPSECS}s${CLIPSOUND ? '' : '-silent'}.mp4`);
    btn.textContent = how === 'shared' ? 'Shared' : 'Saved';
    setTimeout(() => { btn.textContent = old; }, 2600);
  } catch (e) {
    alert('Could not make the video: ' + (e && e.message || e));
    btn.textContent = old;
  } finally { holder?.remove(); btn.disabled = false; }
}

/* --------------------------------------------------------------------- boot */

/**
 * The whole page is a view over data/site.json and nothing else. If that file is
 * missing or stale the page says so rather than rendering a card built on whatever
 * happened to be in memory.
 */
async function boot() {
  renderControls();
  let site;
  try {
    site = await (await fetch('./data/site.json', { cache: 'no-store' })).json();
  } catch {
    document.getElementById('wrap').innerHTML =
      '<div class="loading">Could not load <code>social/data/site.json</code>. Run <code>node social/build-index.mjs</code> from the repo root, then reload.</div>';
    return;
  }

  const dated = site.posts.list.filter(p => p.date);
  DATA = {
    // Curated first: those are the lines chosen for this job, and the blockquotes
    // behind them are the long tail. Both have cleared the same gate.
    allQuotes: [...site.curated, ...site.quotes],
    latest: dated[0],
    archive: { count: site.posts.count, firstDate: site.posts.firstDate, lastDate: site.posts.lastDate },
    generated: site.generated,
  };
  await preloadMark();
  render();

  // Re-fit preview widths on rotation and resize. Debounced, since resize fires
  // continuously mid-drag on desktop.
  let t = null;
  window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => DATA && render(), 250); });
}

boot();

// Exposed so the verification harness can drive the exact same code path the buttons
// do, rather than a reimplementation of it that could pass while the buttons fail.
window.__studio = { get DATA() { return DATA; }, get PAL() { return PAL; }, PALETTES,
  FMTS, CARDS, SEL, stageCard, liftLayers, fileBase, captionFor, render,
  setPalette: (k) => { PAL = PALETTES[k]; }, toPng };
