// The run's state on disk (status.json) and a page that shows it (dashboard.html, refreshed every 5 s).
import fs from 'node:fs';
import path from 'node:path';
import { clip, readJson, stamp, writeJson } from './util.mjs';

const esc = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

export class Status {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'status.json');
    this.data = readJson(this.file, { run: {}, phases: {}, activity: [], limits: {} });
    this.lastRender = 0;
  }

  update(change) {
    change(this.data);
    this.data.run.updated = stamp();
    writeJson(this.file, this.data);
    this.render();
  }

  phase(n) {
    this.data.phases[n] ??= { status: 'pending', attempt: 0, cost: 0, gate: [], review: null };
    return this.data.phases[n];
  }

  log(kind, text) {
    this.data.activity.push({ at: stamp(), kind, text: clip(text, 400) });
    if (this.data.activity.length > 120) this.data.activity.splice(0, this.data.activity.length - 120);
  }

  render(force = false) {
    const now = Date.now();
    if (!force && now - this.lastRender < 1500) return;
    this.lastRender = now;
    fs.writeFileSync(path.join(this.dir, 'dashboard.html'), page(this.data, this.dir));
  }
}

function shots(dir, phase) {
  const folder = path.join(dir, 'shots', `phase-${phase}`);
  if (!fs.existsSync(folder)) return '';
  return fs
    .readdirSync(folder)
    .filter((name) => name.endsWith('.png'))
    .sort()
    .map(
      (name) =>
        `<a href="shots/phase-${esc(phase)}/${esc(name)}"><img src="shots/phase-${esc(phase)}/${esc(name)}" alt="${esc(name)}" title="${esc(name)}"></a>`,
    )
    .join('');
}

function gateItem(s) {
  const tail = s.ok ? '' : `<pre>${esc(clip(s.tail ?? '', 1500))}</pre>`;
  return `<li class="${s.ok ? 'ok' : 'bad'}">${s.ok ? '✓' : '✗'} ${esc(s.name)} <small>${esc(s.seconds ?? '')}s</small>${tail}</li>`;
}

function phaseCard(dir, [n, p]) {
  const gate = (p.gate ?? []).map(gateItem).join('');
  const review = p.review
    ? `<p><b>Reviewer:</b> ${esc(p.review.verdict)} — ${esc(p.review.summary ?? '')}</p><ul>${(
        p.review.issues ?? []
      )
        .map(
          (i) =>
            `<li class="${i.severity === 'minor' ? '' : 'bad'}"><b>${esc(i.severity)}</b> ${esc(i.where ?? '')}: ${esc(i.problem ?? '')}</li>`,
        )
        .join('')}</ul>`
    : '';
  return `<section class="card">
<h2>Phase ${esc(n)} <span class="pill ${esc(p.status)}">${esc(p.status)}</span></h2>
<p>${esc(p.title ?? '')}</p>
<p><small>try ${esc(p.attempt)} · $${Number(p.cost ?? 0).toFixed(2)} · ${esc(p.commits ?? 0)} commits · ${esc(p.diff ?? '')}</small></p>
${p.note ? `<p>${esc(p.note)}</p>` : ''}
${gate ? `<h3>Checks</h3><ul class="gate">${gate}</ul>` : ''}
${review}
<div class="shots">${shots(dir, n)}</div>
</section>`;
}

function page(data, dir) {
  const run = data.run ?? {};
  const limits = data.limits ?? {};
  const cards = Object.entries(data.phases)
    .map((entry) => phaseCard(dir, entry))
    .join('');
  const feed = [...(data.activity ?? [])]
    .reverse()
    .slice(0, 80)
    .map((a) => `<li class="${esc(a.kind)}"><time>${esc(a.at.slice(11, 19))}</time> ${esc(a.text)}</li>`)
    .join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="5">
<title>Aakar orchestrator: ${esc(run.state)}</title><style>
:root{color-scheme:light dark;--bg:#fafaf7;--fg:#1c1c1a;--mut:#6b6b66;--card:#fff;--line:#dedcd4;--ok:#1b7f3b;--bad:#b3261e;--work:#1d5fbf}
@media (prefers-color-scheme:dark){:root{--bg:#161614;--fg:#ecebe6;--mut:#9b9a93;--card:#1f1f1c;--line:#34332f;--ok:#58c27a;--bad:#ff8a80;--work:#7fb0ff}}
body{margin:0;font:15px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--fg)}
main{max-width:1100px;margin:0 auto;padding:24px}
header{display:flex;gap:16px;align-items:baseline;flex-wrap:wrap}
h1{margin:0;font-size:22px}
.state{font-weight:600}.running,.working,.gating,.reviewing{color:var(--work)}.passed,.done{color:var(--ok)}.failed,.stopped{color:var(--bad)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px;margin:20px 0}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 16px}
.card h2{margin:0 0 4px;font-size:17px}.card h3{font-size:14px;margin:12px 0 4px}
.pill{font-size:12px;border:1px solid currentColor;border-radius:99px;padding:1px 8px;margin-left:6px}
small,time{color:var(--mut)}ul{padding-left:18px;margin:4px 0}
.gate{list-style:none;padding:0}.ok{color:var(--ok)}.bad{color:var(--bad)}
pre{white-space:pre-wrap;font-size:12px;max-height:200px;overflow:auto;background:var(--bg);padding:8px;border-radius:6px}
.shots{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}.shots img{height:110px;border:1px solid var(--line);border-radius:6px}
.feed{list-style:none;padding:0;font:13px/1.45 ui-monospace,monospace}.feed li{padding:2px 0;border-bottom:1px solid var(--line)}
.feed .flag,.feed .error{color:var(--bad)}.feed .text{color:var(--mut)}
</style></head><body><main>
<header><h1>Aakar orchestrator</h1><span class="state ${esc(run.state)}">${esc(run.state)}</span><small>${esc(run.message ?? '')}</small></header>
<p><small>started ${esc(run.started ?? '')} · updated ${esc(run.updated ?? '')} · pid ${esc(run.pid ?? '')} · $${Number(run.cost ?? 0).toFixed(2)} spent${limits.sevenDay != null ? ` · weekly limit used ${Math.round(limits.sevenDay * 100)}%` : ''}${limits.fiveHour != null ? ` · 5-hour window ${Math.round(limits.fiveHour * 100)}%` : ''}</small></p>
<div class="grid">${cards}</div>
<h2>What it is doing</h2><ul class="feed">${feed}</ul>
</main></body></html>`;
}
