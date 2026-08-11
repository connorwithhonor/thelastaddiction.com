/**
 * MP4 export for the TheLastAddiction social cards.
 *
 * WHERE THIS CAME FROM
 * Ported from SCVoh02142026/src/lib/card-video.ts, which is the shipped engine
 * behind the Santa Clarita market cards. That file is TypeScript inside an Astro
 * project with a bundler. This site has no build step at all: netlify.toml
 * publishes the repo root as-is, with bundling and minification switched off. So
 * the port is a plain ES module with the types stripped and the two dependencies
 * vendored next to it, and it is loaded by the browser directly.
 *
 * That was the choice worth thinking about, so it is written down: sharing the .ts
 * file would have meant adding npm, a bundler and a build to a site whose entire
 * deploy topology is "push the folder". Adding a build step here is a bigger risk
 * than carrying a second copy, because this site is published by Netlify's native
 * git deploy with no guard: whatever is in the tree becomes the whole live site.
 * The structure below is kept deliberately close to the original so a diff between
 * the two is readable when either one changes.
 *
 * WHY MP4 AND NOT GIF
 * Instagram does not accept GIF uploads at all, and Facebook and TikTok convert any
 * GIF into video on their end. H.264 MP4 is the only container that reaches all
 * three intact.
 *
 * WHY IT IS BUILT IN LAYERS
 * The card arrives as two full renders plus a little geometry:
 *
 *   base  - the card with every [data-anim] element hidden
 *   full  - the card with everything visible. This is the PNG export, byte for byte.
 *
 * Anything that only needs to appear IN PLACE is drawn by painting `full` clipped to
 * that element's rect, so a revealed line carries its own background and rule with
 * no seam and no extra render. Anything that MOVES needs a real transparent sprite,
 * because a clipped rectangle drags the plate behind it.
 *
 * The last frames cross-fade to a straight draw of `full`, so the final frame of
 * every clip is pixel-identical to the PNG. That is a guarantee, not a hope.
 *
 * WHAT CHANGED FOR THIS BRAND, AND WHY
 * The market cards open on a broadcast signal-lock: tearing bands, chromatic
 * ghosting, a bleep and a thump. It earns its place there because that card's whole
 * claim is data pulled live this second, and a power-on says so literally.
 *
 * None of that belongs here. This is a recovery brand, and the cards get read at
 * two in the morning by somebody who is not doing well. A card that tears itself
 * apart before it resolves reads as alarm, and alarm is the opposite of what this
 * has to do. So the tear is replaced by a slow warm lift, the count-up ticks are
 * gone, and the sting is a quiet bed with one soft bell instead of a siren.
 *
 * The audio is still SYNTHESIZED from oscillators, exactly as in the original.
 * There is no track, so there is nothing to license, nothing to attribute, nothing
 * for a rights matcher to flag, and nothing to steal. Never introduce a real music
 * file here.
 */
import { Muxer, ArrayBufferTarget } from './vendor/mp4-muxer.mjs';

/**
 * @typedef {{w:number,h:number}} Fmt
 * @typedef {{x:number,y:number,w:number,h:number}} Rect
 * @typedef {Rect & {src:string,pad:number}} Sprite
 *   A transparent cut-out of one element plus where it belongs in card pixels.
 *   `pad` is the transparent margin baked in so a soft shadow is not clipped at the
 *   element's own box.
 * @typedef {{prefix:string,suffix:string,value:number,decimals:number,grouped:boolean}} NumSpec
 * @typedef {{font:string,color:string,letterSpacing:string,shadows:{color:string,dx:number,dy:number,blur:number}[],strokeColor:string|null,strokeWidth:number}} TextStyle
 * @typedef {{sprite:Sprite,num?:NumSpec|null,numRect?:Rect|null,style?:TextStyle|null}} MoveLayer
 * @typedef {{rect:Rect,num?:NumSpec|null,numRect?:Rect|null,style?:TextStyle|null}} RevealLayer
 */

/**
 * Safari shipped VideoEncoder well after VideoDecoder, and an older iOS has
 * neither. Callers check this first so the button can explain itself instead of
 * throwing halfway through a render.
 */
export function canRenderVideo() {
  const g = globalThis;
  return typeof g.VideoEncoder === 'function' && typeof g.VideoFrame === 'function';
}

/**
 * Reels and TikTok both want at least 3 seconds, so nothing shorter is offered.
 * Seven is the default here rather than the market cards' six: these cards carry a
 * sentence to read rather than a number to watch land, and a sentence needs the
 * extra beat before the loop takes it away.
 */
export const DEFAULT_SECONDS = 7;

// Most-capable first. High@4.0 carries 1080x1920 comfortably; the Main and Baseline
// fallbacks exist for encoders that refuse High.
const CODECS = ['avc1.640028', 'avc1.4d0028', 'avc1.420028'];

async function pickCodec(width, height, framerate) {
  for (const codec of CODECS) {
    try {
      const { supported } = await globalThis.VideoEncoder.isConfigSupported({
        codec, width, height, framerate,
        bitrate: bitrateFor(width, height),
        avc: { format: 'avc' },
      });
      if (supported) return codec;
    } catch { /* try the next one */ }
  }
  return null;
}

function bitrateFor(w, h) {
  // Generous on purpose. These cards are large flat type on a flat ground, which is
  // exactly what shows blocking artifacts first, and every platform re-compresses
  // this anyway. Give their encoder a clean source.
  return Math.min(16_000_000, Math.max(6_000_000, Math.round(w * h * 0.9)));
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => (im.decode ? im.decode().then(() => resolve(im), () => resolve(im)) : resolve(im));
    im.onerror = () => reject(new Error('image failed to load'));
    im.src = src;
  });
}

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
/** Progress through a window, clamped. The workhorse of the whole timeline. */
const seg = (p, a, b) => Math.max(0, Math.min(1, (p - a) / (b - a)));

/**
 * The edit, as beat boundaries in clip fractions.
 *
 * A 9:16 plays full screen and can afford a slower entrance and a longer hold. A
 * feed square has about a second to land before a thumb decides. An 851x315 cover
 * is barely taller than its own type, and anything leisurely on it reads as broken.
 * Shipping one timing for all three is what makes a clip feel aimless.
 */
const BEATS = {
  tall: {
    plate: [0, .16], lift: [.02, .30],
    lineStart: .18, lineEach: .085, lineLen: .26,
    heroIn: [.24, .60], heroFade: [.56, .68],
    markIn: [.10, .34], band: [.80, .95], parity: [.93, 1],
  },
  wide: {
    plate: [0, .08], lift: [.01, .18],
    lineStart: .10, lineEach: .05, lineLen: .18,
    heroIn: [.12, .44], heroFade: [.40, .50],
    markIn: [.05, .22], band: [.70, .88], parity: [.90, 1],
  },
  square: {
    plate: [0, .12], lift: [.02, .24],
    lineStart: .14, lineEach: .07, lineLen: .22,
    heroIn: [.18, .54], heroFade: [.50, .62],
    markIn: [.08, .28], band: [.78, .93], parity: [.92, 1],
  },
};

function beatsFor(fmt) {
  if (fmt.h / fmt.w >= 1.5) return BEATS.tall;
  if (fmt.w / fmt.h >= 2.2) return BEATS.wide;
  return BEATS.square;
}

/** Format a counting value the way the card already formats the settled one. */
function countText(spec, t) {
  const v = spec.value * t;
  const body = spec.grouped
    ? v.toLocaleString('en-US', { minimumFractionDigits: spec.decimals, maximumFractionDigits: spec.decimals })
    : v.toFixed(spec.decimals);
  return spec.prefix + body + spec.suffix;
}

/**
 * Redraw a number on canvas so it can count. A bitmap of "31" cannot count, which
 * is the whole reason this function exists.
 *
 * The style is REPLAYED from the element's own computed text-shadow and stroke
 * rather than hard-coded, so when the card design changes the clip follows it
 * instead of quietly drifting into a flatter, cheaper-looking number. Each shadow
 * gets its own fill pass because canvas carries only one shadow at a time.
 */
function drawCountText(ctx, rect, text, st, finalText) {
  ctx.save();
  ctx.font = st.font;
  if ('letterSpacing' in ctx && st.letterSpacing) ctx.letterSpacing = st.letterSpacing;

  /**
   * Honour the element's own horizontal alignment.
   *
   * The market cards centre every hero number, so hard-coding 'center' here worked
   * there and is easy to copy across without noticing. It is wrong the moment a
   * hero is a left-aligned block: the sprite carries the glyph at the left edge of
   * its box, the canvas text gets drawn at the centre of the same box, and for the
   * length of the cross-fade the card shows the number TWICE, side by side, one
   * fading out and one fading in. Caught on the archive card, which is left aligned.
   */
  const align = st.textAlign === 'right' ? 'right' : st.textAlign === 'center' ? 'center' : 'left';
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';

  // Sit the glyph box in the middle of the element's box, measured off the FINAL
  // string. Measuring the current string would make the number bob as digits change
  // height, and the settle would land with a visible jump.
  const m = ctx.measureText(finalText);
  const asc = m.actualBoundingBoxAscent || 0, desc = m.actualBoundingBoxDescent || 0;
  const cx = align === 'center' ? rect.x + rect.w / 2 : align === 'right' ? rect.x + rect.w : rect.x;
  const by = rect.y + rect.h / 2 + (asc + desc) / 2 - desc;

  for (const s of st.shadows) {
    ctx.save();
    ctx.shadowColor = s.color; ctx.shadowBlur = s.blur;
    ctx.shadowOffsetX = s.dx; ctx.shadowOffsetY = s.dy;
    ctx.fillStyle = st.color;
    ctx.fillText(text, cx, by);
    ctx.restore();
  }
  if (st.strokeColor && st.strokeWidth > 0) {
    ctx.lineWidth = st.strokeWidth * 2;   // canvas strokes centred, CSS strokes outward
    ctx.strokeStyle = st.strokeColor;
    ctx.lineJoin = 'round';
    ctx.strokeText(text, cx, by);
  }
  ctx.fillStyle = st.color;
  ctx.fillText(text, cx, by);
  ctx.restore();
}

/**
 * Paint one element in place by clipping `full` to its rect.
 *
 * `wipe` under 1 reveals left to right, which is what makes a line of type read as
 * being said rather than switching on. `holes` punch regions out of the clip: a
 * number while it is still counting, so the settled version underneath cannot show
 * through the one being drawn on top of it.
 */
function revealFromFull(ctx, full, W, H, r, alpha, wipe, holes) {
  if (alpha <= 0 || wipe <= 0) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w * wipe, r.h);
  for (const h of holes) if (h) ctx.rect(h.x, h.y, h.w, h.h);
  ctx.clip('evenodd');
  ctx.drawImage(full, 0, 0, W, H);
  ctx.restore();
}

/**
 * The opening: a slow warm lift across the card, and nothing else.
 *
 * This replaces the market cards' signal-lock tear. See the header for why. What is
 * left is the part that was doing the useful work anyway, which is giving the eye
 * something in motion before the words arrive, so the card is not simply a static
 * poster that happens to be a video file.
 *
 * IT MUST NOT OWN FRAME ZERO. Every platform posters a clip on its first frame, so
 * anything happening at t=0 becomes the thumbnail in the feed. The lift window
 * starts a beat in, leaving frame zero the clean plate.
 *
 * `t` is 0..1 through the lift, and everything here decays to nothing by t=1.
 */
function drawLift(ctx, W, H, t, warm) {
  const heat = Math.sin(Math.min(1, t) * Math.PI);
  if (heat <= 0.002) return;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  // A soft horizontal band that travels down the card. Wide and low-contrast, so it
  // reads as light moving across paper rather than as a scanline.
  const y = H * (t * 1.25 - 0.12);
  const band = H * 0.30;
  const lg = ctx.createLinearGradient(0, y - band, 0, y + band);
  lg.addColorStop(0, `rgba(${warm},0)`);
  lg.addColorStop(0.5, `rgba(${warm},${(0.13 * heat).toFixed(3)})`);
  lg.addColorStop(1, `rgba(${warm},0)`);
  ctx.fillStyle = lg;
  ctx.fillRect(0, y - band, W, band * 2);
  ctx.restore();
}

function drawSprite(ctx, img, s, dx, dy, scale, alpha) {
  if (alpha <= 0) return;
  const w = (s.w + s.pad * 2) * scale, h = (s.h + s.pad * 2) * scale;
  const cx = s.x + s.w / 2 + dx, cy = s.y + s.h / 2 + dy;
  ctx.save();
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
  ctx.restore();
}

/* ------------------------------------------------------------------------- *
 * SOUND
 *
 * Every sound is SYNTHESIZED here from oscillators and generated noise. That is a
 * licensing decision as much as a creative one: there is no track, so there is
 * nothing to license, nothing to attribute, nothing for an automated rights matcher
 * to flag, and nothing to steal.
 *
 * The market-card sting is a power-on: a fizz, three rising blips, a lock thump and
 * twenty ticks under a counting number. Wrong instrument entirely for this brand.
 * What is here instead is a low bed, one soft bell when the card has finished
 * saying its piece, and silence otherwise. It is written against the SAME beat
 * fractions the picture uses, so the bell lands on the settle whether the clip is
 * three seconds or seven.
 * ------------------------------------------------------------------------- */

/** One pitched tone. `f1` sweeps it. */
function tone(ctx, out, at, dur, gain, type, f0, f1) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, at);
  if (f1 != null) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), at + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, at);
  // A long attack, not the market card's 20ms. A slow swell is the difference
  // between a sound arriving and a sound startling.
  g.gain.linearRampToValueAtTime(gain, at + Math.min(0.09, dur * 0.35));
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g); g.connect(out);
  o.start(at); o.stop(at + dur);
}

/**
 * Render the sting offline. Offline rather than realtime because we need the
 * samples immediately, not in playback time: a seven-second bed would otherwise
 * cost seven seconds of wall clock on top of the encode.
 */
async function renderSting(seconds, B, sampleRate) {
  const OAC = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!OAC) return null;
  const ctx = new OAC(2, Math.ceil(seconds * sampleRate), sampleRate);

  // A limiter, then the gain. Measured on the market cards: without this the sting
  // peaked around -12 dBFS, which in a feed sounds broken next to everything else.
  // The level here is deliberately lower than that system's 3.0, because this one
  // should sit under a room rather than announce itself.
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.setValueAtTime(-8, 0);
  limiter.knee.setValueAtTime(0, 0);
  limiter.ratio.setValueAtTime(12, 0);
  limiter.attack.setValueAtTime(0.004, 0);
  limiter.release.setValueAtTime(0.18, 0);
  limiter.connect(ctx.destination);

  const LEVEL = 1.9;
  const master = ctx.createGain();
  master.gain.setValueAtTime(LEVEL, 0);
  // Fade the tail so the loop point does not click. A hard cut at the end of a
  // waveform is an audible pop on every repeat, which on a looping feed video is
  // the most annoying possible defect.
  master.gain.setValueAtTime(LEVEL, seconds * 0.88);
  master.gain.linearRampToValueAtTime(0, seconds);
  master.connect(limiter);

  // Bed: two low sines a fifth apart, in and out slowly. Quiet enough to sit under
  // a voiceover if one is ever added, present enough that the clip is not silence
  // with one noise in it.
  const bed = ctx.createGain();
  bed.gain.setValueAtTime(0, 0);
  bed.gain.linearRampToValueAtTime(0.06, Math.min(1.1, seconds * 0.28));
  bed.gain.setValueAtTime(0.06, seconds * 0.72);
  bed.gain.linearRampToValueAtTime(0, seconds * 0.94);
  bed.connect(master);
  tone(ctx, bed, 0, seconds, 0.5, 'sine', 58);
  tone(ctx, bed, 0, seconds, 0.26, 'sine', 87);

  // One bell, on the settle, as the card finishes arriving. Two partials so it has
  // a little body instead of reading as a test tone.
  const settle = B.heroIn[1] * seconds;
  tone(ctx, master, settle, 1.5, 0.10, 'sine', 528);
  tone(ctx, master, settle, 1.9, 0.045, 'sine', 792);

  return await ctx.startRendering();
}

/** Encode an already-rendered sting to AAC and hand the chunks to the muxer. */
async function encodeSting(muxer, buf, sampleRate) {
  let encodeError = null;
  const enc = new globalThis.AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (e) => { encodeError = e; },
  });
  enc.configure({ codec: 'mp4a.40.2', sampleRate, numberOfChannels: 2, bitrate: 128_000 });

  const ch0 = buf.getChannelData(0), ch1 = buf.getChannelData(1);
  const BLOCK = 1024;
  try {
    for (let off = 0; off < buf.length; off += BLOCK) {
      if (encodeError) throw encodeError;
      const n = Math.min(BLOCK, buf.length - off);
      // f32-planar wants the channels end to end, not interleaved.
      const data = new Float32Array(n * 2);
      data.set(ch0.subarray(off, off + n), 0);
      data.set(ch1.subarray(off, off + n), n);
      const frame = new globalThis.AudioData({
        format: 'f32-planar', sampleRate, numberOfFrames: n, numberOfChannels: 2,
        timestamp: Math.round((off / sampleRate) * 1_000_000), data,
      });
      enc.encode(frame);
      frame.close();
    }
    await enc.flush();
    if (encodeError) throw encodeError;
  } finally {
    try { enc.close(); } catch { /* already closed on the error path */ }
  }
}

/** Can this browser encode the sting at all? Checked before the muxer is built,
 *  because the audio track has to be declared at construction time. */
async function canEncodeAac(sampleRate) {
  if (typeof globalThis.AudioEncoder !== 'function' || typeof globalThis.AudioData !== 'function') return false;
  try {
    const s = await globalThis.AudioEncoder.isConfigSupported({
      codec: 'mp4a.40.2', sampleRate, numberOfChannels: 2, bitrate: 128_000,
    });
    return !!(s && s.supported);
  } catch { return false; }
}

/** A tile of monochrome noise, generated once and reused for every frame. */
function makeGrain() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const d = g.createImageData(128, 128);
  for (let i = 0; i < d.data.length; i += 4) {
    const v = Math.random() * 255;
    d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
    // Half the market cards' alpha. Those are gold on near-black, where grain reads
    // as texture. A light card shows the same grain as dirt.
    d.data[i + 3] = 10;
  }
  g.putImageData(d, 0, 0);
  return c;
}

/**
 * Draws one frame. `p` is 0..1 through the clip.
 *
 * Reveals only ever move forward, so a layer that has finished is merged once into
 * an accumulator canvas and never clipped again. Without that, a card with twelve
 * lines would blit a full 1080x1920 image twelve times per frame for the back half
 * of the clip, which is what turns a seven-second render into a minute.
 */
function drawFrame(ctx, f, opts, B, W, H, p) {
  const lines = opts.lines || [];

  /**
   * Fit the stagger to the number of lines, in BOTH directions.
   *
   * The market-card version only ever compresses, because a twelve-row table with a
   * fixed stagger would start its last row after the clip ended. That half is still
   * needed. But a quote card is usually two or three lines, and with a fixed stagger
   * those finish about a third of the way in and the remaining two thirds is a
   * static image. Measured on the first build: everything had landed by frame 33 of
   * 90, so 63% of the clip was a still.
   *
   * So aim the LAST line to finish at a fixed point in the clip and derive the
   * stagger from that, which spreads three lines out and packs twelve in.
   */
  const endBy = B.parity[0] - 0.06;                    // leave room for the hold
  const span = Math.max(0.05, endBy - B.lineLen - B.lineStart);
  const each = lines.length > 1
    ? Math.min(0.30, Math.max(0.010, span / (lines.length - 1)))
    : B.lineEach;

  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = opts.bg || '#ffffff';
  ctx.fillRect(0, 0, W, H);

  // The plate settles down from 1.02. Gentler than the market cards' 1.03, and with
  // no drift oscillation: a card that breathes for seven seconds under a sentence
  // about relapse is a card fidgeting while somebody reads.
  const settle = easeOutCubic(seg(p, B.plate[0], B.plate[1]));
  const plateScale = 1.02 - 0.02 * settle;

  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(plateScale, plateScale);
  ctx.translate(-W / 2, -H / 2);
  // Frame zero is the cover image, so the plate starts near-opaque and the arrival
  // is carried by the scale, not by a fade up from nothing. A feed showing an empty
  // rectangle as the poster frame is a scroll.
  ctx.globalAlpha = 0.80 + 0.20 * settle;
  ctx.drawImage(f.acc, 0, 0, W, H);
  ctx.globalAlpha = 1;
  drawLift(ctx, W, H, seg(p, B.lift[0], B.lift[1]), opts.warm || '255,232,200');

  // --- the lines of the quote, or the rows of a list. Left-to-right wipe,
  // staggered, so the sentence arrives the way it would be spoken.
  lines.forEach((r, i) => {
    if (f.merged[i]) return;
    const start = B.lineStart + i * each;
    const w = easeOutCubic(seg(p, start, start + B.lineLen));
    if (w <= 0) return;
    const counting = !!(r.num && r.numRect && r.style) && w < 1;
    revealFromFull(ctx, f.full, W, H, r.rect, 1, w, [counting ? r.numRect : null]);
    if (counting) {
      drawCountText(ctx, r.numRect, countText(r.num, easeOutExpo(w)), r.style, countText(r.num, 1));
    }
    if (w >= 1) {
      f.accCtx.save();
      f.accCtx.beginPath(); f.accCtx.rect(r.rect.x, r.rect.y, r.rect.w, r.rect.h); f.accCtx.clip();
      f.accCtx.drawImage(f.full, 0, 0, W, H);
      f.accCtx.restore();
      f.merged[i] = true;
    }
  });

  // --- the hero figure, where a card has one. Counts on canvas, then cross-fades to
  // the real sprite so the settled figure carries its true weight rather than an
  // imitation of it.
  //
  // Nothing that counts here is ever a body number. That is enforced upstream in
  // social/build-index.mjs, not here, because a filter in the renderer is a filter
  // somebody removes while debugging the renderer.
  if (opts.hero && f.hero) {
    const h = opts.hero;
    const cnt = seg(p, B.heroIn[0], B.heroIn[1]);
    const fade = seg(p, B.heroFade[0], B.heroFade[1]);
    const scale = 1 + 0.04 * (1 - easeOutCubic(cnt));
    if (h.num && h.numRect && h.style && fade < 1) {
      ctx.globalAlpha = Math.min(1, cnt * 4) * (1 - fade);
      drawCountText(ctx, h.numRect, countText(h.num, easeOutExpo(cnt)), h.style, countText(h.num, 1));
      ctx.globalAlpha = 1;
    }
    drawSprite(ctx, f.hero, h.sprite, 0, 0, scale, h.num ? fade : easeOutCubic(cnt));
  }

  // --- the brand mark. Rises rather than overshooting: the market cards use an
  // easeOutBack so a portrait lands with weight, and a bouncing logo on this card
  // would be the one flippant thing in it. Drawn inside the plate transform so it
  // settles with the card rather than sliding against it.
  if (opts.mark && f.mark) {
    const sp = opts.mark;
    const t = easeOutCubic(seg(p, B.markIn[0], B.markIn[1]));
    drawSprite(ctx, f.mark, sp, 0, (1 - t) * sp.h * 0.35, 1, t);
  }
  ctx.restore();

  // --- the footer catches the light once, near the end, so the URL is the last
  // thing the eye lands on before the loop.
  const bandT = seg(p, B.band[0], B.band[1]);
  if (bandT > 0 && bandT < 1) {
    const glow = Math.sin(bandT * Math.PI) * 0.10;
    const g = ctx.createLinearGradient(0, H * 0.88, 0, H);
    g.addColorStop(0, `rgba(${opts.warm || '255,232,200'},0)`);
    g.addColorStop(1, `rgba(${opts.warm || '255,232,200'},${glow.toFixed(3)})`);
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = g;
    ctx.fillRect(0, H * 0.88, W, H * 0.12);
    ctx.globalCompositeOperation = 'source-over';
  }

  // --- grain. The cheapest thing on this list and the one that stops the clip
  // reading as a screenshot. Fades out before the end so the final frame is clean.
  const clean = seg(p, B.parity[0], B.parity[1]);
  const tex = 1 - clean;
  if (tex > 0) {
    ctx.save();
    ctx.globalAlpha = 0.20 * tex;
    ctx.drawImage(f.grain, -Math.round(Math.random() * 120), -Math.round(Math.random() * 120), W + 128, H + 128);
    ctx.restore();
  }

  // --- parity. The clip ends on a straight draw of `full`, which IS the PNG. Any
  // drift accumulated by the canvas text, the sprites or the grain resolves here, so
  // the last frame and the still export are the same image.
  if (clean > 0) {
    ctx.globalAlpha = clean;
    ctx.drawImage(f.full, 0, 0, W, H);
    ctx.globalAlpha = 1;
  }
}

/**
 * @param {{base:string,full:string,hero?:MoveLayer|null,mark?:Sprite|null,lines?:RevealLayer[],
 *          fmt:Fmt,seconds?:number,fps?:number,bg?:string,warm?:string,sound?:boolean,
 *          onProgress?:(f:number)=>void}} opts
 *
 * `sound` defaults on. Turn it OFF for Instagram and TikTok: those platforms favour
 * audio picked inside the app, and a clip arriving with its own track cannot be
 * attached to a trending sound. Leave it ON for YouTube Shorts, LinkedIn, Facebook,
 * the site and email.
 */
export async function renderCardMp4(opts) {
  if (!canRenderVideo()) throw new Error('This browser cannot encode MP4 (needs WebCodecs).');

  const fps = opts.fps ?? 30;
  const seconds = Math.max(3, opts.seconds ?? DEFAULT_SECONDS);
  // H.264 requires even dimensions. Every card format here is already even, but a
  // custom size could land odd and the encoder would reject the whole clip.
  const W = opts.fmt.w - (opts.fmt.w % 2);
  const H = opts.fmt.h - (opts.fmt.h % 2);
  const total = Math.round(fps * seconds);
  const B = beatsFor(opts.fmt);

  const codec = await pickCodec(W, H, fps);
  if (!codec) throw new Error(`No H.264 encoder available for ${W}x${H}.`);

  const [baseImg, fullImg, heroImg, markImg] = await Promise.all([
    loadImage(opts.base),
    loadImage(opts.full),
    opts.hero ? loadImage(opts.hero.sprite.src) : Promise.resolve(null),
    opts.mark ? loadImage(opts.mark.src) : Promise.resolve(null),
  ]);

  const acc = document.createElement('canvas');
  acc.width = W; acc.height = H;
  const accCtx = acc.getContext('2d', { alpha: false });
  accCtx.drawImage(baseImg, 0, 0, W, H);

  const frames = {
    base: baseImg, full: fullImg, hero: heroImg, mark: markImg,
    grain: makeGrain(), acc, accCtx,
    merged: new Array(opts.lines?.length || 0).fill(false),
  };

  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false });

  // The audio track has to be DECLARED when the muxer is built, and a declared track
  // with no chunks in it is a malformed file. So the sting is rendered first: if
  // anything about it fails we build a muxer with no audio track and ship a silent
  // clip, which is a real outcome on an older iOS rather than a theoretical one.
  const SAMPLE_RATE = 48_000;
  let sting = null;
  if (opts.sound !== false && await canEncodeAac(SAMPLE_RATE)) {
    try { sting = await renderSting(seconds, B, SAMPLE_RATE); } catch { sting = null; }
  }
  const withSound = !!sting;

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    // fastStart puts the moov atom at the front. Without it iOS will not preview the
    // file in the share sheet and some uploaders reject it outright.
    fastStart: 'in-memory',
    video: { codec: 'avc', width: W, height: H, frameRate: fps },
    ...(withSound ? { audio: { codec: 'aac', numberOfChannels: 2, sampleRate: SAMPLE_RATE } } : {}),
  });

  // Encode the sting up front. Milliseconds of work next to the video, and the muxer
  // buffers, so the ordering does not matter to the container.
  if (sting) await encodeSting(muxer, sting, SAMPLE_RATE);

  let encodeError = null;
  const encoder = new globalThis.VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => { encodeError = e; },
  });
  encoder.configure({
    codec, width: W, height: H, framerate: fps,
    bitrate: bitrateFor(W, H),
    avc: { format: 'avc' },
  });

  try {
    for (let i = 0; i < total; i++) {
      if (encodeError) throw encodeError;
      drawFrame(ctx, frames, opts, B, W, H, i / (total - 1));

      const frame = new globalThis.VideoFrame(canvas, {
        timestamp: Math.round((i / fps) * 1_000_000),
        duration: Math.round(1_000_000 / fps),
      });
      // One keyframe a second. Platforms re-cut these clips and a sparse GOP is what
      // makes a re-encode smear the first second.
      encoder.encode(frame, { keyFrame: i % fps === 0 });
      frame.close();

      // Backpressure. Without this the queue grows unbounded and a phone runs out of
      // memory around the 1080x1920 mark. The error check inside the wait is not
      // optional: a dead encoder never drains its queue, so waiting on it without
      // re-checking is an infinite spin that swallows the real error.
      if (encoder.encodeQueueSize > 8) {
        const until = Date.now() + 15_000;
        while (encoder.encodeQueueSize > 4) {
          if (encodeError) throw encodeError;
          if (Date.now() > until) throw new Error('Encoder stalled with a full queue.');
          await new Promise(r => setTimeout(r, 4));
        }
      } else if (i % 4 === 0) {
        // Yield even when the queue is shallow. The draw-and-encode loop is otherwise
        // fully synchronous, which freezes the tab for the whole render and on iOS
        // gets the page killed as unresponsive before it finishes.
        await new Promise(r => setTimeout(r, 0));
      }
      if (opts.onProgress && i % 5 === 0) opts.onProgress(i / total);
    }

    await encoder.flush();
    if (encodeError) throw encodeError;
    muxer.finalize();
  } finally {
    try { encoder.close(); } catch { /* already closed on the error path */ }
  }

  opts.onProgress?.(1);
  const { buffer } = muxer.target;
  return new Blob([buffer], { type: 'video/mp4' });
}

/**
 * Real mobile, not just a small window. iPad reports itself as a Mac, so the
 * touch-point count has to back up the UA string. Mirrors the identical check the
 * PNG export uses, and it has to stay in sync with it.
 */
export function isMobileDevice() {
  return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
    || (navigator.maxTouchPoints > 1 && /Mac/i.test(navigator.platform));
}

/**
 * Hand the file off. On iPhone the share sheet is the whole point: it puts TikTok,
 * Instagram and Save Video one tap away, and it sidesteps the reason the PNG path
 * needs a save sheet at all, which is that iOS will not honour a download from a
 * blob or data URL.
 *
 * DESKTOP MUST NEVER TAKE THE SHARE PATH. Chrome on Windows and macOS both answer
 * true to canShare({files}), so an unconditional check sends desktop into the OS
 * share sheet, and that sheet has no "save to disk" target. The file encodes fine
 * and then has nowhere to land, which reads as the button doing nothing.
 */
export async function deliverVideo(blob, filename) {
  const file = new File([blob], filename, { type: 'video/mp4' });
  if (isMobileDevice() && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (e) {
      // AbortError just means the sheet was dismissed. Anything else falls through
      // to a download so the render is never wasted.
      if (e && e.name === 'AbortError') return 'shared';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return 'downloaded';
}
