// Rehearsal demo: opens the mic on a tap and shows the input level. No pitch detection on purpose.
document.getElementById('start').addEventListener('click', async () => {
  const status = document.getElementById('status');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const ctx = new AudioContext();
    await ctx.resume();
    const an = ctx.createAnalyser();
    an.fftSize = 2048;
    ctx.createMediaStreamSource(stream).connect(an);
    status.textContent = `Mikrofoni toimii ✓ (${ctx.sampleRate} Hz)`;
    const buf = new Float32Array(an.fftSize);
    (function tick() {
      an.getFloatTimeDomainData(buf);
      let s = 0; for (const v of buf) s += v * v;
      const db = 10 * Math.log10(s / buf.length + 1e-12);
      document.getElementById('level').textContent = db.toFixed(0);
      document.getElementById('fill').style.width = `${Math.max(0, Math.min(100, (db + 80) * 1.25))}%`;
      requestAnimationFrame(tick);
    })();
  } catch (e) {
    status.textContent = `Mikrofonia ei saatu: ${e.message}`;
  }
});
