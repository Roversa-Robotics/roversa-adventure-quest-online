const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const pg = await b.newPage({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2 });
  await pg.goto('http://localhost:8123/index.html#code-quest');
  await pg.waitForTimeout(800);
  await pg.evaluate(() => localStorage.clear());
  await pg.reload(); await pg.waitForTimeout(800);
  await pg.addStyleTag({ content: `
    .mk-counts{display:inline-flex;flex-direction:column;gap:2px;font:700 11px 'Open Sans',sans-serif;color:#cfd3ea;margin:0 26px 0 16px;vertical-align:middle;line-height:1.25}
    .mk-counts b{color:#fff}
    .mk-branch{margin-top:10px;padding-left:10px;border-left:4px solid #1f9d8a;border-radius:2px}
    .mk-label{font:400 11px 'Press Start 2P',monospace;color:#7fe0cf;margin:0 0 6px;letter-spacing:.5px}
    .mk-dim{opacity:.4}
    .mk-wrap{position:relative;display:inline-block}
    .mk-tag{position:absolute;left:0;right:0;bottom:-15px;text-align:center;font:700 10px 'Press Start 2P',monospace;color:#7fe0cf;letter-spacing:.5px}
    #code-program{padding-bottom:18px}
    .mk-note{font:600 13px 'Open Sans',sans-serif;color:#ffd54a;margin:8px 0 0}
  `});
  const pieces = (text) => pg.evaluate((t) => { RoversaCode.loadText(t); return [...document.querySelectorAll('#code-program > .cpiece')].map((e) => e.outerHTML); }, text);
  const ifPiece = (t) => pg.evaluate((t) => { RoversaCode.loadText(t); return document.querySelector('#code-program .code-if .cpiece').outerHTML; }, t);
  const ifClap = await ifPiece('QC20 Z Z');
  const ifShadow = await ifPiece('QH20 Z Z');
  const [f1, w1, e1, f2, heart, b1, sad, l1, happy, r1] = await pieces('F1 W1 E1 F2 Pheart B1 Ssad L1 Shappy R1');
  const endPiece = await pg.evaluate(() => document.querySelector('#code-pool [data-add="END"]').outerHTML);
  await pg.evaluate(() => RoversaCode.loadText('F1'));
  const counts = (a, c) => `<span class="mk-counts"><span>If <b>${a}</b></span><span>Else <b>${c}</b></span></span>`;
  const sel = (h) => h.replace('class="piece cpiece"', 'class="piece cpiece said"');
  const branch = (label, items, cls = '', target = false) => `<div class="mk-branch ${cls}"><div class="mk-label">${label}</div><div class="code-row ${target ? 'target' : ''}">${items.join('')}</div></div>`;
  async function shot(name, main, extra) {
    await pg.evaluate(([main, extra]) => {
      document.querySelector('#code-program').innerHTML = main;
      document.querySelectorAll('.mk-extra').forEach((e) => e.remove());
      const d = document.createElement('div'); d.className = 'mk-extra'; d.innerHTML = extra;
      document.querySelector('#code-program').after(d);
      document.querySelector('#code-program').classList.remove('target');
    }, [main, extra]);
    await pg.waitForTimeout(200);
    await pg.locator('.code-controls > .panel').first().screenshot({ path: '/tmp/ifm/' + name + '.png' });
  }
  // A: editing, If selected, its branches open below; new pieces go into the If row.
  await shot('if-else-edit', f1 + sel(ifClap) + counts(2, 2) + e1,
    branch('If clap', [f2, heart], '', true) + branch('Else', [b1, sad]));
  // B: running: the If heard a clap, so its branch runs and Else is dimmed.
  const run = (h) => h.replace('class="piece cpiece"', 'class="piece cpiece running"');
  const done = (h) => h.replace('class="piece cpiece"', 'class="piece cpiece done"');
  await shot('if-else-run', done(f1) + done(ifClap) + counts(2, 2) + e1,
    branch('If clap', [done(f2), run(heart)]) + branch('Else', [b1, sad], 'mk-dim'));
  // C: two Ifs: only the selected one's branches show; the other shows its counts.
  await shot('if-else-two', f1 + ifClap + counts(1, 0) + w1 + sel(ifShadow) + counts(2, 1) + e1,
    branch('If shadow', [l1, happy], '', true) + branch('Else', [r1]));
  // D: if-then only: empty Else.
  await shot('if-then', f1 + sel(ifClap) + counts(2, 0) + e1,
    branch('If clap', [f2, heart], '', true) + branch('Else', []));
  // E: the alternative: bracket pieces in the main row, like Loop / Loop end.
  const teal = (h, tag) => '<span class="mk-wrap">' + h.replace(/fill="#a19f9f"/g, 'fill="#1f9d8a"').replace(/stroke="#575555"/g, 'stroke="#0b5449"').replace('class="piece', 'class="piece cpiece') + '<span class="mk-tag">' + tag + '</span></span>';
  await shot('alt-brackets', f1 + '<span class="mk-wrap">' + ifClap + '<span class="mk-tag">IF</span></span>' + f2 + heart + teal(endPiece, 'ELSE') + b1 + sad + teal(endPiece, 'END IF') + e1, '');
  await b.close();
})();
