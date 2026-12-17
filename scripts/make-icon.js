const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const html = `<!doctype html><html style="overflow:hidden"><body style="margin:0;background:transparent;overflow:hidden">
<canvas id="c" width="256" height="256" style="display:block"></canvas>
<script>
const c = document.getElementById('c');
const x = c.getContext('2d');
// rounded square background
const r = 58;
x.beginPath();
x.moveTo(r + 6, 6);
x.arcTo(250, 6, 250, 250, r);
x.arcTo(250, 250, 6, 250, r);
x.arcTo(6, 250, 6, 6, r);
x.arcTo(6, 6, 250, 6, r);
x.closePath();
const g = x.createLinearGradient(20, 10, 240, 250);
g.addColorStop(0, '#6aa2ff');
g.addColorStop(0.5, '#2f72f5');
g.addColorStop(1, '#1a4fd0');
x.fillStyle = g;
x.fill();
// inner top highlight
x.save();
x.clip();
const hl = x.createRadialGradient(90, 30, 10, 90, 30, 220);
hl.addColorStop(0, 'rgba(255,255,255,.34)');
hl.addColorStop(1, 'rgba(255,255,255,0)');
x.fillStyle = hl;
x.fillRect(0, 0, 256, 140);
x.restore();
// Lumen mark
x.strokeStyle = '#ffffff';
x.lineWidth = 20;
x.lineCap = 'round';
x.lineJoin = 'round';
x.beginPath();
x.moveTo(62, 196);
x.lineTo(128, 52);
x.lineTo(194, 196);
x.stroke();
x.beginPath();
x.moveTo(92, 146);
x.lineTo(164, 146);
x.stroke();
// glow dot
const dg = x.createRadialGradient(128, 56, 0, 128, 56, 34);
dg.addColorStop(0, 'rgba(255,255,255,.9)');
dg.addColorStop(1, 'rgba(255,255,255,0)');
x.fillStyle = dg;
x.beginPath();
x.arc(128, 56, 34, 0, Math.PI * 2);
x.fill();
</script></body></html>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 256, height: 256, show: false, frame: false, transparent: true,
    webPreferences: { offscreen: false }
  });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  await new Promise((r) => setTimeout(r, 500));
  const img = await win.webContents.capturePage();
  const outDir = path.join(__dirname, '..', 'assets');
  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, 'icon.png');
  fs.writeFileSync(out, img.toPNG());
  console.log('icon saved', out, img.getSize());

  // 256px PNG wrapped in an ICO container (Vista+ PNG-compressed icon)
  const png = img.resize({ width: 256, height: 256, quality: 'best' }).toPNG();
  const ico = Buffer.alloc(6 + 16);
  ico.writeUInt16LE(0, 0);            // reserved
  ico.writeUInt16LE(1, 2);            // type: icon
  ico.writeUInt16LE(1, 4);            // image count
  ico.writeUInt8(0, 6);               // width 0 => 256
  ico.writeUInt8(0, 7);               // height 0 => 256
  ico.writeUInt8(0, 8);               // palette
  ico.writeUInt8(0, 9);               // reserved
  ico.writeUInt16LE(1, 10);           // planes
  ico.writeUInt16LE(32, 12);          // bit count
  ico.writeUInt32LE(png.length, 14);  // image bytes
  ico.writeUInt32LE(22, 18);          // image offset
  const icoPath = path.join(outDir, 'icon.ico');
  fs.writeFileSync(icoPath, Buffer.concat([ico, png]));
  console.log('ico saved', icoPath);

  app.exit(0);
});
