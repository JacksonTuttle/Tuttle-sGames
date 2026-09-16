#!/usr/bin/env node
/**
 * brief.mjs — writes the campaign brief from copy.mjs, twice: campaign.md
 * for the repo, and a phone-readable HTML page (with the banners inlined and
 * a Copy button on every block) for the owner to set the campaign up from.
 *
 *   node marketing/ads/brief.mjs            # campaign.md + brief.html
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SEARCH_AD_GROUPS, NEGATIVE_KEYWORDS, DISPLAY, FINAL_URL, BUSINESS_NAME, LIMITS,
} from './copy.mjs';
import { BANNERS } from './render.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT_HTML = process.env.BRIEF_OUT || path.join(HERE, 'brief.html');

/* ── the parts of the brief that are prose, not copy ─────────────────────── */

const SETTINGS = [
  ['Campaign type', 'Search (one campaign, three ad groups). Add the Display campaign only after Search has run a week.'],
  ['Goal', 'Website traffic. There is no conversion tag on the site (the privacy page promises no tracking), so bid for clicks.'],
  ['Bidding', 'Maximize clicks, with a maximum cost-per-click of $0.40. Raise it later only for the ad group that brings sign-ups.'],
  ['Daily budget', '$5 a day to start. That is about 12 to 20 clicks a day at these keywords, enough to see which ad group works within two weeks.'],
  ['Locations', 'United States only. The app keys its daily boards on US Central time, and the family who plays it is here.'],
  ['Languages', 'English.'],
  ['Networks', 'Google Search only. Untick "Search partners" and "Display Network" on the Search campaign.'],
  ['Devices', 'All, but expect nearly every click on mobile: the site is phone-first and the ads say so.'],
  ['Audience', 'None to start. Do not add "children" segments and do not tick any under-18 targeting: Google refuses ads aimed at minors, and the site has no age gate.'],
  ['Ad schedule', 'All day. The family plays evenings, but a US-wide campaign has evenings for four hours across the zones.'],
  ['Final URL', FINAL_URL],
  ['Display path', 'tuttlesgames.com / play  (the two 15-character path fields: "play" and "free")'],
];

const POLICY = [
  'The site includes play-money blackjack, craps, roulette and slots. Google calls that "social casino" content and restricts it: ads for it need a certification, and an ad that mentions those games gets disapproved. None of the copy here names them, the casino words are negative keywords, and the banners list the other games. The landing page (the sign-in screen) does not mention the casino either.',
  'If an ad is still disapproved for "Gambling and games", the reviewer has looked past the landing page at the site. The fix is either to apply for the social casino games certification in the Ads account (Policy manager, then "Gambling and games certification"), or to land the ad on a page that is only the non-casino games. Say which you would rather do and I will build the landing page.',
  'Google will ask for a business verification (advertiser verification) within a few weeks of the first spend. It wants a legal name and address and takes a few days; ads keep running while it is pending.',
];

const WALKTHROUGH = [
  ['What a click lands on', 'As found: the sign-in screen, with an email box, a password box, Sign in, Continue with Google, and "or Play as guest" below the fold on a small phone. Nothing on it said what the games were. FIXED in 2.116.0.0: the share image\'s pitch line and a chip per game sit above the form, and Play as guest is the first button.'],
  ['Guest access', 'As found: guests could play the card games and Grand Prix with no account; golf, Word Hunt, racing, the tycoon and warfare asked for one, and the ads promise mini golf first. FIXED in 2.116.0.0: golf\'s for-fun round is open to guests (Word Hunt\'s already was), with nothing saved and an account offered on the score screen. The daily, weekly and tournament golf, racing, the tycoon and warfare stay behind the account wall, which is where coins and leaderboards live.'],
  ['Share image', 'The OG image already carries the right pitch: the name, "A dozen games. One coin balance. Play against your friends." and the game chips. It shows when the link is pasted into a chat, but not on the page itself.'],
  ['Speed', 'The first load is 238 KB gzipped and the sign-in screen is in the entry chunk, so the page is on screen well inside the three seconds Google measures for landing-page experience.'],
  ['What changed before spending', 'The three landing-page changes shipped in 2.116.0.0: the pitch and chips above the form, Play as guest first, and golf for fun open to guests. The account wall stays on coins, friends and leaderboards, which is where it belongs.'],
];

const MEASUREMENT = [
  'There is no conversion tag, on purpose: the privacy page says "No analytics or tracking service", and adding Google\'s tag would make that untrue. Measure in two places instead.',
  'In Google Ads: clicks, cost per click and click-through rate per ad group and per keyword. After two weeks pause any keyword with more than 40 impressions and no click, and any ad group with a cost per click over $0.60.',
  'In the app: the daily users panel in Settings shows sign-ups per day. Compare the two weeks before the campaign with the two weeks in it. The campaign URL carries utm_campaign=launch, so the count of visits that came through it could be recorded on the account at sign-up if you want a per-source figure; that is a small change to the account-creation write and I would run it past the rule budget first.',
  'Expect the first week to be noisy. Judge on the second.',
];

const CHECKLIST = [
  'Landing page: done (2.116.0.0). Open tuttlesgames.com once on the phone and check the pitch, the chips and Play as guest are the first things you see.',
  'Open ads.google.com on the phone, sign in with the Firebase project\'s Google account, and skip the "Smart campaign" prompt: choose "Switch to Expert Mode" at the bottom, then "Create a campaign without a goal\'s guidance".',
  'Campaign settings as in the table. Untick both networks.',
  'Ad groups: create three, paste the keywords for each in phrase match (type each as "keyword" with the quotes).',
  'Negative keywords: Campaign, then Keywords, then Negative keywords, paste the list as one per line.',
  'Ads: one Responsive Search Ad per ad group. Paste the headlines and descriptions; pin the first headline to position 1.',
  'Final URL on every ad: the campaign URL in the table.',
  'Billing: the same card as the Firebase project, and set a monthly spend limit of $200 in Billing, Settings, so a mistake cannot run.',
  'After a week: a Display campaign with the Responsive Display Ad assets and the uploaded banners, at $3 a day.',
];

/* ── helpers ─────────────────────────────────────────────────────────────── */

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const count = (t, limit) => `${t.length}/${limit}`;
const banner = (b) => `data:image/png;base64,${fs.readFileSync(path.join(HERE, 'banners', `${b.name}.png`)).toString('base64')}`;
const UPLOAD = BANNERS.filter(b => !/^(marketing|logo)-/.test(b.name));
const RDA = BANNERS.filter(b => /^(marketing|logo)-/.test(b.name));

/* ── markdown ────────────────────────────────────────────────────────────── */

function markdown() {
  const L = [];
  L.push(`# Tuttle's Games — Google Ads campaign`, '', `Generated from copy.mjs by brief.mjs. Edit the copy there; the test in src/__tests__/marketing checks it against Google's limits.`, '');
  L.push('## Before you start', '', ...POLICY.map(p => `- ${p}`), '');
  L.push('## Campaign settings', '', '| | |', '|---|---|', ...SETTINGS.map(([k, v]) => `| ${k} | ${v} |`), '');
  for (const g of SEARCH_AD_GROUPS) {
    L.push(`## Search ad group: ${g.name}`, '', '**Keywords (phrase match)**', '', ...g.keywords.map(k => `- "${k}"`), '');
    L.push(`**Headlines** (${LIMITS.headline} max)`, '', ...g.headlines.map(h => `- ${h.text}${h.pin ? `  _(pin to position ${h.pin})_` : ''}  \`${count(h.text, LIMITS.headline)}\``), '');
    L.push(`**Descriptions** (${LIMITS.description} max)`, '', ...g.descriptions.map(d => `- ${d.text}  \`${count(d.text, LIMITS.description)}\``), '');
  }
  L.push('## Negative keywords (campaign level)', '', NEGATIVE_KEYWORDS.map(k => `- ${k}`).join('\n'), '');
  L.push('## Display campaign', '', `Business name: ${BUSINESS_NAME}  \`${count(BUSINESS_NAME, LIMITS.businessName)}\``, '',
    `Long headline: ${DISPLAY.longHeadline}  \`${count(DISPLAY.longHeadline, LIMITS.longHeadline)}\``, '',
    '**Headlines**', '', ...DISPLAY.headlines.map(h => `- ${h}  \`${count(h, LIMITS.headline)}\``), '',
    '**Descriptions**', '', ...DISPLAY.descriptions.map(d => `- ${d}  \`${count(d, LIMITS.description)}\``), '',
    `Call to action: ${DISPLAY.callToAction}`, '',
    '**Responsive Display Ad images** (banners/)', '', ...RDA.map(b => `- ${b.name}.png`), '',
    '**Uploaded image ads** (banners/, each under 150 KB)', '', ...UPLOAD.map(b => `- ${b.name}.png`), '',
    'Re-render after any change with `node marketing/ads/render.mjs`.', '');
  L.push('## The stranger walk-through', '', ...WALKTHROUGH.map(([k, v]) => `**${k}.** ${v}\n`), '');
  L.push('## Measuring it', '', ...MEASUREMENT.map(m => `- ${m}`), '');
  L.push('## Launch checklist', '', ...CHECKLIST.map((c, i) => `${i + 1}. ${c}`), '');
  return L.join('\n');
}

/* ── html ────────────────────────────────────────────────────────────────── */

function copyBlock(label, text) {
  return `<div class="block"><div class="block-head"><span class="eyebrow">${esc(label)}</span><button class="copy" type="button" data-copy="${esc(text).replace(/"/g, '&quot;')}">Copy</button></div><pre>${esc(text)}</pre></div>`;
}

function lines(items, limit) {
  return `<ul class="lines">${items.map(({ text, note }) => `<li><span>${esc(text)}</span><span class="meta">${note ? `<em>${esc(note)}</em>` : ''}<code class="${text.length > limit ? 'over' : ''}">${count(text, limit)}</code></span></li>`).join('')}</ul>`;
}

function html() {
  const groups = SEARCH_AD_GROUPS.map(g => `
    <section class="group">
      <h3>${esc(g.name)}</h3>
      <h4>Keywords, phrase match</h4>
      ${copyBlock('paste into the ad group', g.keywords.map(k => `"${k}"`).join('\n'))}
      <h4>Headlines <span class="dim">${LIMITS.headline} characters each</span></h4>
      ${lines(g.headlines.map(h => ({ text: h.text, note: h.pin ? `pin to position ${h.pin}` : '' })), LIMITS.headline)}
      ${copyBlock('all headlines, one per line', g.headlines.map(h => h.text).join('\n'))}
      <h4>Descriptions <span class="dim">${LIMITS.description} characters each</span></h4>
      ${lines(g.descriptions.map(d => ({ text: d.text })), LIMITS.description)}
      ${copyBlock('all descriptions, one per line', g.descriptions.map(d => d.text).join('\n'))}
    </section>`).join('');

  return `<title>Advertising Tuttle's Games</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,700&family=Manrope:wght@500;700;800&display=swap">
<style>
:root{--bg:#f3efe6;--ink:#1d2a22;--muted:#5d6b62;--panel:#fbf9f3;--line:#d9d2c1;--felt:#0e3b2e;--gold:#b8893d;--gold-ink:#7a5a22;--chip:#e8e1cf;--bad:#b3362a}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#0b1a13;--ink:#f4ecd8;--muted:#a8b3aa;--panel:#122b21;--line:#24463a;--felt:#0e3b2e;--gold:#d4af6a;--gold-ink:#e8d5a9;--chip:#1b3a2e;--bad:#f28b7e}}
:root[data-theme=dark]{--bg:#0b1a13;--ink:#f4ecd8;--muted:#a8b3aa;--panel:#122b21;--line:#24463a;--felt:#0e3b2e;--gold:#d4af6a;--gold-ink:#e8d5a9;--chip:#1b3a2e;--bad:#f28b7e}
*{box-sizing:border-box}
body{background:var(--bg);color:var(--ink);font-family:Manrope,system-ui,sans-serif;font-size:16px;line-height:1.55;margin:0}
.wrap{max-width:760px;margin:0 auto;padding-block:28px 64px;padding-inline:16px}
h1,h2,h3{font-family:Fraunces,Georgia,serif;font-weight:700;color:var(--gold-ink);text-wrap:balance;line-height:1.1}
h1{font-size:2.2rem;margin:0 0 6px}
.lede{color:var(--muted);margin:0 0 28px;max-width:60ch}
h2{font-size:1.5rem;margin:40px 0 12px;padding-top:12px;border-top:2px solid var(--line)}
h3{font-size:1.2rem;margin:26px 0 8px}
h4{font-size:.8rem;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);margin:18px 0 8px;font-weight:800}
.dim{font-weight:500;letter-spacing:0;text-transform:none;color:var(--muted)}
p,li{max-width:68ch}
.eyebrow{font-size:.72rem;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);font-weight:800}
table{border-collapse:collapse;width:100%;font-size:.95rem;table-layout:fixed}
td{padding:8px 10px;border-top:1px solid var(--line);vertical-align:top;overflow-wrap:anywhere}
td:first-child{font-weight:700;color:var(--gold-ink);width:31%}
.lines{list-style:none;padding:0;margin:0 0 10px;border:1px solid var(--line);border-radius:10px;overflow:hidden}
.lines li{display:flex;justify-content:space-between;gap:12px;padding:8px 12px;border-top:1px solid var(--line);background:var(--panel)}
.lines li:first-child{border-top:0}
.meta{display:flex;gap:8px;align-items:center;white-space:nowrap}
.meta em{color:var(--gold);font-style:normal;font-size:.8rem;font-weight:700}
code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.78rem;color:var(--muted);font-variant-numeric:tabular-nums}
code.over{color:var(--bad);font-weight:700}
.block{border:1px solid var(--line);border-radius:10px;background:var(--panel);margin:8px 0 14px;overflow:hidden}
.block-head{display:flex;justify-content:space-between;align-items:center;padding:6px 10px 6px 12px;border-bottom:1px solid var(--line)}
.copy{font:inherit;font-weight:800;font-size:.8rem;background:var(--felt);color:#f4ecd8;border:0;border-radius:6px;padding:6px 12px;cursor:pointer}
.copy:focus-visible{outline:2px solid var(--gold);outline-offset:2px}
.copy.done{background:var(--gold);color:#0b1a13}
pre{margin:0;padding:12px;white-space:pre-wrap;word-break:break-word;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.85rem;line-height:1.5;color:var(--ink)}
.policy{border-left:4px solid var(--gold);padding:4px 0 4px 14px;margin:10px 0}
.policy p{margin:0 0 10px}
.walk dt{font-weight:800;color:var(--gold-ink);margin-top:14px}
.walk dd{margin:4px 0 0}
ol.check{padding-left:22px}
ol.check li{margin:8px 0}
.banners{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:14px;align-items:start}
.banner{display:flex;flex-direction:column;gap:6px}
.banner img{max-width:100%;height:auto;border:1px solid var(--line);border-radius:6px;background:#0b1a13;image-rendering:auto}
.banner span{font-size:.78rem;color:var(--muted)}
.wide{grid-column:1/-1}
.note{font-size:.9rem;color:var(--muted)}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
</style>
<div class="wrap">
  <h1>Advertising Tuttle's Games</h1>
  <p class="lede">The Google Ads launch campaign, ready to paste from a phone: settings, three search ad groups with keywords and copy, negative keywords, display assets, and what a stranger sees when they click.</p>

  <h2>Before you start</h2>
  <div class="policy">${POLICY.map(p => `<p>${esc(p)}</p>`).join('')}</div>

  <h2>Campaign settings</h2>
  <table>${SETTINGS.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>
  ${copyBlock('final URL', FINAL_URL)}

  <h2>Search ads</h2>
  <p class="note">One Responsive Search Ad per ad group. Google shows three headlines and two descriptions at a time and picks the mix; the first headline is pinned so the name always shows. Every line is counted against Google's limit.</p>
  ${groups}

  <h2>Negative keywords</h2>
  <p class="note">Campaign level. The casino words are policy (see above); the rest are searches this site cannot satisfy.</p>
  ${copyBlock('one per line', NEGATIVE_KEYWORDS.join('\n'))}

  <h2>Display campaign</h2>
  <p class="note">For the second week. A Responsive Display Ad takes the text below plus the two marketing images and two logos; the uploaded image ads take the nine banners, each under 150 KB. All of them are in the repo at marketing/ads/banners and re-render with one command.</p>
  <h4>Business name <span class="dim">${LIMITS.businessName} max</span></h4>
  ${lines([{ text: BUSINESS_NAME }], LIMITS.businessName)}
  <h4>Long headline <span class="dim">${LIMITS.longHeadline} max</span></h4>
  ${lines([{ text: DISPLAY.longHeadline }], LIMITS.longHeadline)}
  <h4>Headlines</h4>
  ${lines(DISPLAY.headlines.map(text => ({ text })), LIMITS.headline)}
  ${copyBlock('headlines', DISPLAY.headlines.join('\n'))}
  <h4>Descriptions</h4>
  ${lines(DISPLAY.descriptions.map(text => ({ text })), LIMITS.description)}
  ${copyBlock('descriptions', DISPLAY.descriptions.join('\n'))}
  <p>Call to action: <strong>${esc(DISPLAY.callToAction)}</strong></p>
  <h4>Responsive Display Ad images</h4>
  <div class="banners">
    ${RDA.map(b => `<div class="banner ${b.w > 600 && b.h < 700 ? 'wide' : ''}"><img src="${banner(b)}" alt="${b.name}"><span>${b.name}</span></div>`).join('')}
  </div>
  <h4>Uploaded image ads</h4>
  <div class="banners">
    ${UPLOAD.map(b => `<div class="banner ${b.w > 400 ? 'wide' : ''}"><img src="${banner(b)}" alt="${b.name}" style="max-width:${b.w}px"><span>${b.name}</span></div>`).join('')}
  </div>

  <h2>The stranger walk-through</h2>
  <dl class="walk">${WALKTHROUGH.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>

  <h2>Measuring it</h2>
  <ul>${MEASUREMENT.map(m => `<li>${esc(m)}</li>`).join('')}</ul>

  <h2>Launch checklist</h2>
  <ol class="check">${CHECKLIST.map(c => `<li>${esc(c)}</li>`).join('')}</ol>
</div>
<script>
document.querySelectorAll('.copy').forEach(function (b) {
  b.addEventListener('click', function () {
    var text = b.getAttribute('data-copy');
    var done = function () { b.textContent = 'Copied'; b.classList.add('done'); setTimeout(function () { b.textContent = 'Copy'; b.classList.remove('done'); }, 1500); };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(done, function () { fallback(); }); return; }
    } catch (e) { /* fall through */ }
    fallback();
    function fallback() {
      var pre = b.closest('.block').querySelector('pre');
      var r = document.createRange(); r.selectNodeContents(pre);
      var s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
      try { document.execCommand('copy'); done(); } catch (e) { b.textContent = 'Select and copy'; }
    }
  });
});
</script>`;
}

fs.writeFileSync(path.join(HERE, 'campaign.md'), markdown());
fs.writeFileSync(OUT_HTML, html());
console.log(`wrote campaign.md and ${OUT_HTML}`);
