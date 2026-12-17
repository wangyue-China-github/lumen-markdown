const path = require('path');
const fs = require('fs');

module.exports = async function ({ win, app }) {
  const out = process.env.QMD_SHOT_OUT || path.join(process.cwd(), 'shots');
  fs.mkdirSync(out, { recursive: true });
  win.webContents.on('console-message', (_e, level, message, line, sourceId) => {
    console.log(`[renderer:${level}] ${message} (${sourceId || ''}:${line || ''})`);
  });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const exec = (js) => win.webContents.executeJavaScript(js, true);
  const shot = async (name) => {
    await sleep(400);
    const img = await win.webContents.capturePage();
    const file = path.join(out, name);
    fs.writeFileSync(file, img.toPNG());
    console.log('[shot]', file, img.getSize().width + 'x' + img.getSize().height);
  };

  for (let i = 0; i < 120; i++) {
    const ok = await exec('!!window.__appReady').catch(() => false);
    if (ok) break;
    await sleep(100);
  }

  const actions = process.env.QMD_ACTIONS;
  if (actions) {
    const fn = require(path.resolve(actions));
    await fn({ win, exec, shot, sleep, out, fs });
  } else {
    await shot('01-welcome.png');
  }
};
