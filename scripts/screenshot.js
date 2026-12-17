const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const electron = require('electron');

const root = path.join(__dirname, '..');
const actions = process.argv[2] ? path.resolve(process.argv[2]) : '';
const out = process.argv[3] ? path.resolve(process.argv[3]) : path.join(root, 'shots');
fs.mkdirSync(out, { recursive: true });

const env = Object.assign({}, process.env, {
  QMD_AUTOMATION: '1',
  QMD_SHOT: path.join(__dirname, 'shot-runner.js'),
  QMD_SHOT_OUT: out
});
if (actions) env.QMD_ACTIONS = actions;

const r = spawnSync(electron, ['.'], { cwd: root, env, stdio: 'inherit' });
process.exit(r.status || 0);
