/* Canonical welcome screenshot: light theme, outline tab, no hover-only UI. */
module.exports = async function ({ exec, shot, sleep }) {
  await exec(`(async () => {
    const app = window.__app;
    if (app.state.theme === 'dark') app.toggleTheme();
    if (app.state.mode !== 'wysiwyg') app.setMode('wysiwyg');
    app.setSideTab('outline', false);
    const s = document.createElement('style');
    s.id = 'shot-no-hover';
    s.textContent = '.table-tools{opacity:0!important;pointer-events:none!important}';
    document.head.appendChild(s);
    app.els.scroll.scrollTop = 0;
    app.els.editor.blur();
    return true;
  })()`);
  await sleep(250);
  await shot('01-welcome.png');
};
