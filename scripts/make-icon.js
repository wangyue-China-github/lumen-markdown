const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

// 流明 Lumen 图标：丁达尔效应·窗隙斜光（体积光束 + 亮芯 + 悬浮尘埃）
const html = `<!doctype html><html style="overflow:hidden"><body style="margin:0;background:transparent;overflow:hidden">
<canvas id="c" width="512" height="512" style="display:block"></canvas>
<script>
const S = 2;
function rrect(x, X, Y, W, H, R) {
  x.beginPath(); x.moveTo(X + R, Y);
  x.arcTo(X + W, Y, X + W, Y + H, R); x.arcTo(X + W, Y + H, X, Y + H, R);
  x.arcTo(X, Y + H, X, Y, R); x.arcTo(X, Y, X + W, Y, R); x.closePath();
}
function drawBase(x) {
  const g = x.createLinearGradient(20, 10, 236, 248);
  g.addColorStop(0, '#74acff'); g.addColorStop(0.38, '#3d82fb');
  g.addColorStop(0.72, '#2b6bf0'); g.addColorStop(1, '#1948c8');
  rrect(x, 6, 6, 244, 244, 56); x.fillStyle = g; x.fill();
  x.save(); rrect(x, 6, 6, 244, 244, 56); x.clip();
  const hl = x.createRadialGradient(86, 26, 6, 86, 26, 220);
  hl.addColorStop(0, 'rgba(255,255,255,.42)'); hl.addColorStop(.55, 'rgba(255,255,255,.08)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = hl; x.fillRect(0, 0, 256, 256);
  const sh = x.createRadialGradient(128, 262, 20, 128, 262, 170);
  sh.addColorStop(0, 'rgba(8,24,96,.38)'); sh.addColorStop(1, 'rgba(8,24,96,0)');
  x.fillStyle = sh; x.fillRect(0, 0, 256, 256);
  x.restore();
  rrect(x, 7.5, 7.5, 241, 241, 55);
  x.strokeStyle = 'rgba(255,255,255,.30)'; x.lineWidth = 3; x.stroke();
}
function shaft(x, ax, ay, ang, w0, w1, len, a0, a1, blur) {
  const dx = Math.cos(ang), dy = Math.sin(ang);
  const px = -dy, py = dx;
  const bx = ax + dx * len, by = ay + dy * len;
  x.save();
  x.filter = 'blur(' + (blur * S) + 'px)';
  x.beginPath();
  x.moveTo(ax + px * w0, ay + py * w0);
  x.lineTo(bx + px * w1, by + py * w1);
  x.lineTo(bx - px * w1, by - py * w1);
  x.lineTo(ax - px * w0, ay - py * w0);
  x.closePath();
  const g = x.createLinearGradient(ax, ay, bx, by);
  g.addColorStop(0, 'rgba(255,255,255,' + a0 + ')');
  g.addColorStop(.3, 'rgba(255,255,255,' + (a0 * .72 + a1 * .28) + ')');
  g.addColorStop(.65, 'rgba(255,255,255,' + (a0 * .3 + a1 * .7) + ')');
  g.addColorStop(1, 'rgba(255,255,255,' + a1 + ')');
  x.fillStyle = g;
  x.fill();
  x.restore();
}
function dust(x, cx, cy, r, a) {
  x.save();
  x.filter = 'blur(' + (0.7 * S) + 'px)';
  x.fillStyle = 'rgba(255,255,255,' + a + ')';
  x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();
  x.restore();
}
// 硬边光束芯：缩到 16–32px 时仍能读出斜光条
function core(x, ax, ay, ang, w0, w1, len, a, blur) {
  const dx = Math.cos(ang), dy = Math.sin(ang);
  const px = -dy, py = dx;
  const bx = ax + dx * len, by = ay + dy * len;
  x.save();
  x.filter = blur > 0 ? 'blur(' + (blur * S) + 'px)' : 'none';
  x.beginPath();
  x.moveTo(ax + px * w0, ay + py * w0);
  x.lineTo(bx + px * w1, by + py * w1);
  x.lineTo(bx - px * w1, by - py * w1);
  x.lineTo(ax - px * w0, ay - py * w0);
  x.closePath();
  x.fillStyle = 'rgba(255,255,255,' + a + ')';
  x.fill();
  x.restore();
}
const x = document.getElementById('c').getContext('2d');
x.scale(S, S);
drawBase(x);
x.save();
rrect(x, 6, 6, 244, 244, 56); x.clip();
const D = Math.PI / 180;
const hz = x.createRadialGradient(70, 64, 10, 140, 140, 250);
hz.addColorStop(0, 'rgba(255,255,255,.26)'); hz.addColorStop(.5, 'rgba(255,255,255,.09)'); hz.addColorStop(1, 'rgba(255,255,255,0)');
x.fillStyle = hz; x.fillRect(0, 0, 256, 256);
// 从左上方斜射入的宽光束
shaft(x, 6, 44, 45 * D, 5, 20, 290, .72, 0, 7);
shaft(x, 8, 16, 39 * D, 5, 23, 300, .64, 0, 8);
shaft(x, 10, 66, 53 * D, 4, 15, 250, .52, 0, 8);
shaft(x, 44, 4, 33 * D, 4, 15, 270, .46, 0, 7);
// 亮芯（柔）
shaft(x, 8, 38, 44 * D, 2.6, 6.5, 250, .80, 0, 1.6);
shaft(x, 10, 14, 38 * D, 2.4, 6.0, 260, .70, 0, 1.6);
shaft(x, 10, 58, 50 * D, 2.2, 5.0, 220, .58, 0, 1.6);
shaft(x, 44, 4, 33 * D, 2.0, 5.0, 250, .50, 0, 1.6);
// 光束芯（硬边，保证小尺寸可读）
core(x, 8, 36, 44 * D, 1.5, 3.4, 250, .92, 0.35);
core(x, 10, 12, 38 * D, 1.4, 3.2, 260, .84, 0.35);
core(x, 10, 57, 50 * D, 1.2, 2.6, 220, .70, 0.35);
core(x, 45, 5, 33 * D, 1.1, 2.4, 250, .60, 0.35);
// 光源入口辉光
const eg = x.createRadialGradient(12, 12, 0, 12, 12, 74);
eg.addColorStop(0, 'rgba(255,255,255,.72)'); eg.addColorStop(.4, 'rgba(255,255,255,.22)'); eg.addColorStop(1, 'rgba(255,255,255,0)');
x.fillStyle = eg; x.beginPath(); x.arc(12, 12, 74, 0, Math.PI * 2); x.fill();
// 悬浮尘埃
dust(x, 92, 98, 1.6, .75); dust(x, 128, 136, 2.0, .65); dust(x, 150, 118, 1.2, .60);
dust(x, 176, 174, 1.8, .55); dust(x, 70, 82, 1.1, .60); dust(x, 202, 140, 1.2, .45);
x.restore();
</script></body></html>`;

// Multi-size ICO container with PNG-compressed entries (Vista+).
function buildIco(img) {
  const sizes = [256, 128, 64, 48, 32, 16];
  const pngs = sizes.map((s) => img.resize({ width: s, height: s, quality: 'best' }).toPNG());
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  const dir = Buffer.alloc(16 * sizes.length);
  let offset = 6 + 16 * sizes.length;
  sizes.forEach((s, i) => {
    const o = i * 16;
    dir.writeUInt8(s === 256 ? 0 : s, o);
    dir.writeUInt8(s === 256 ? 0 : s, o + 1);
    dir.writeUInt8(0, o + 2);
    dir.writeUInt8(0, o + 3);
    dir.writeUInt16LE(1, o + 4);
    dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(pngs[i].length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += pngs[i].length;
  });
  return Buffer.concat([header, dir].concat(pngs));
}

app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const tmpHtml = path.join(os.tmpdir(), 'lumen-icon-' + Date.now() + '.html');
  const win = new BrowserWindow({
    width: 512, height: 512, show: false, frame: false, transparent: true,
    backgroundColor: '#00000000', useContentSize: true,
    webPreferences: { offscreen: false }
  });
  fs.writeFileSync(tmpHtml, html, 'utf8');
  await win.loadFile(tmpHtml);
  await new Promise((r) => setTimeout(r, 700));
  let img = null;
  for (let i = 0; i < 8; i++) {
    try { img = await win.webContents.capturePage(); break; } catch (e) { await new Promise((r) => setTimeout(r, 400)); }
  }
  fs.unlinkSync(tmpHtml);
  if (!img || img.isEmpty()) {
    console.error('icon capture failed');
    app.exit(1);
    return;
  }

  const outDir = path.join(__dirname, '..', 'assets');
  fs.mkdirSync(outDir, { recursive: true });

  const png512 = img.resize({ width: 512, height: 512, quality: 'best' }).toPNG();
  const pngPath = path.join(outDir, 'icon.png');
  fs.writeFileSync(pngPath, png512);
  console.log('png saved', pngPath, img.getSize());

  const ico = buildIco(img);
  const icoPath = path.join(outDir, 'icon.ico');
  fs.writeFileSync(icoPath, ico);
  console.log('ico saved', icoPath, ico.length, 'bytes (256/128/64/48/32/16)');

  app.exit(0);
});
