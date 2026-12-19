const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [,, outDir, fps = "30", seconds = "10"] = process.argv; // optional 4th argument: the scene file
  fs.mkdirSync(outDir, { recursive: true });
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1080, height: 1350 } });
  await p.goto('file://' + require('path').resolve(process.argv[5] ?? __dirname + '/forklift-scene.html'));
  // The viewport follows the scene's own frame: 1080 × 1350, or 1080 × 1920 for a 9:16 clip (massage-scene.html#stones).
  await p.setViewportSize(await p.evaluate(() => {
    const box = document.getElementById('scene').getBoundingClientRect();
    return { width: Math.round(box.width), height: Math.round(box.height) };
  }));
  // Text in a scene (the pallet scene's EAN digits) waits for its font, so no frame shows a fallback.
  await p.evaluate(async () => { await document.fonts.load('15px "DM Mono"'); await document.fonts.ready; });
  const n = Number(fps) * Number(seconds);
  for (let i = 0; i < n; i++) {
    await p.evaluate((t) => window.render(t), i / Number(fps));
    await p.screenshot({ path: `${outDir}/${String(i).padStart(4, '0')}.png` });
  }
  await b.close();
  console.log('frames', n);
})();
