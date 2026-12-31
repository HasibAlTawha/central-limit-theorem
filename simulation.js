(() => {
  const TAU = Math.PI * 2;
  const SCATTER = 90;
  const canvas = document.getElementById("scene");
  const ctx = canvas.getContext("2d");
  const themeBtn = document.getElementById("themeBtn");
  const speedSlider = document.getElementById("speedSlider");
  const speedVal = document.getElementById("speedVal");
  const pauseBtn = document.getElementById("pauseBtn");
  const resetBtn = document.getElementById("resetBtn");

  function rng(seed) {
    let a = seed | 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  class Batch {
    constructor() { this.b = new Map(); }
    add(color, alpha, x, y, r, ptr) {
      if (alpha <= 0.02 || r <= 0.2) return;
      if (ptr.k > 0) {
        const dx = x - ptr.x, dy = y - ptr.y, d2 = dx * dx + dy * dy;
        if (d2 < SCATTER * SCATTER) {
          const d = Math.sqrt(d2) || 1;
          const f = (1 - d / SCATTER) ** 2 * 24 * ptr.k;
          x += (dx / d) * f;
          y += (dy / d) * f;
        }
      }
      const key = color + "|" + Math.round(Math.min(1, alpha) * 20) / 20;
      let arr = this.b.get(key);
      if (!arr) this.b.set(key, (arr = []));
      arr.push(x, y, r);
    }
    flush(c) {
      for (const [key, arr] of this.b) {
        const [color, a] = key.split("|");
        c.globalAlpha = Number(a);
        c.fillStyle = color;
        c.beginPath();
        for (let i = 0; i < arr.length; i += 3) {
          c.moveTo(arr[i] + arr[i + 2], arr[i + 1]);
          c.arc(arr[i], arr[i + 1], arr[i + 2], 0, TAU);
        }
        c.fill();
      }
      c.globalAlpha = 1;
      this.b.clear();
    }
  }

  const inLens = (x, y, g, pad = 1.0) => (x - g.px) ** 2 + (y - g.py) ** 2 < (g.R * pad) ** 2;
  const inCardZone = (x, y, g) => g.w >= 640 && x < g.w * 0.34 && y > g.h * 0.56;
  function drawHudText(c, text, x, y, color, alpha = 0.85, align = "left") {
    c.save();
    c.globalAlpha = alpha;
    c.fillStyle = color;
    c.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    c.textAlign = align;
    c.textBaseline = "top";
    c.fillText(text, x, y);
    c.restore();
  }

  function clt() {
  const bins = 28;
  const heights = Array.from({ length: bins }, (_, i) => {
    const z = (i - (bins - 1) / 2) / 5.6;
    return Math.round(2 + 12 * Math.exp(-0.5 * z * z));
  });
  const batch = new Batch();
  return {
    build() {},
    draw(ctx, geo, col, t, ptr) {
      const { w, h, px, py, R, g } = geo;
      // Skewed source bars top-left
      const sx = w * 0.06, sy = h * 0.34;
      for (let b = 0; b < 6; b++) {
        const cnt = 6 - b;
        for (let r = 0; r < cnt; r++) batch.add(col.dot, 0.48, sx + b * g * 0.9, sy - r * g * 0.85, g * 0.18, ptr);
      }
      // Streaming sample means arcing across the top toward the Normal bell
      for (let i = 0; i < 48; i++) {
        const u = (i / 48 + t * 0.18) % 1;
        const x = w * 0.13 + u * (px - w * 0.13);
        const y = h * 0.25 - Math.sin(u * Math.PI) * h * 0.11 + Math.sin(i * 1.9 + t * 2) * g * 0.8;
        batch.add(col.accent, Math.sin(u * Math.PI) * 0.85, x, y, g * 0.14, ptr);
      }
      // Normal bell histogram rising beneath the lens
      const span = Math.min(w * 0.56, R * 4.4);
      const startX = Math.max(w * 0.34, px - span * 0.5);
      const stepX = span / bins;
      const baseY = h * 0.93;
      const grow = 0.65 + 0.35 * (0.5 + 0.5 * Math.sin(t * 0.9));
      for (let b = 0; b < bins; b++) {
        const cnt = Math.max(1, Math.round(heights[b] * grow));
        for (let r = 0; r < cnt; r++) {
          const x = startX + b * stepX;
          const y = baseY - r * g * 0.72;
          if (inLens(x, y, geo, 1.03)) continue;
          batch.add(col.accent, 0.78, x, y, g * 0.17, ptr);
        }
      }
      batch.flush(ctx);
      const gutter = w >= 1024 ? 96 : w >= 768 ? 64 : 24;
      if (h > 260) drawHudText(ctx, `X̄ₙ → N(μ, σ²/n) · n = 30`, gutter, 28, col.accent, 0.84);
    },
  };
}

  const scene = clt();
  let geo = { w: 0, h: 0, px: 0, py: 0, R: 80, g: 12 };
  let speed = 1.0, paused = false, simTime = 2.4, lastNow = performance.now();
  const ptr = { x: -1e4, y: -1e4, k: 0, inside: false };

  const getColors = () => {
    const cs = getComputedStyle(document.documentElement);
    return {
      dot: cs.getPropertyValue("--chalk").trim(),
      accent: cs.getPropertyValue("--signal").trim(),
      dim: cs.getPropertyValue("--rule").trim(),
    };
  };

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const w = rect.width, h = rect.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const desktop = w >= 720;
    geo = {
      w, h,
      px: desktop ? w * 0.62 : w * 0.5,
      py: desktop ? h * 0.5 : h * 0.42,
      R: Math.min(w, h) * (desktop ? 0.17 : 0.19),
      g: Math.max(10, Math.min(15, Math.min(w, h) / 46)),
    };
    scene.build(geo);
  };

  const frame = (now) => {
    const dt = Math.min(0.05, (now - lastNow) / 1000);
    lastNow = now;
    if (!paused) simTime += dt * speed;
    ptr.k += ((ptr.inside ? 1 : 0) - ptr.k) * 0.12;
    const col = getColors();
    ctx.clearRect(0, 0, geo.w, geo.h);

    ctx.save();
    ctx.strokeStyle = col.dim;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(geo.px, geo.py, geo.R, 0, TAU);
    ctx.stroke();
    ctx.restore();

    scene.draw(ctx, geo, col, simTime, ptr);
    ctx.save();
    ctx.fillStyle = col.accent;
    ctx.beginPath();
    ctx.arc(geo.px, geo.py, 3.2, 0, TAU);
    ctx.fill();
    ctx.restore();

    requestAnimationFrame(frame);
  };

  speedSlider.addEventListener("input", () => {
    speed = Number(speedSlider.value);
    speedVal.textContent = speed.toFixed(1) + "×";
  });
  pauseBtn.addEventListener("click", () => {
    paused = !paused;
    pauseBtn.textContent = paused ? "Resume" : "Pause";
  });
  resetBtn.addEventListener("click", () => {
    speed = 1.0;
    speedSlider.value = "1.0";
    speedVal.textContent = "1.0×";
    simTime = 2.4;
    scene.build(geo);
  });
  themeBtn.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "day" ? "night" : "day";
    document.documentElement.dataset.theme = next;
    themeBtn.textContent = next === "day" ? "Night mode" : "Day mode";
  });
  canvas.addEventListener("pointermove", (e) => {
    const r = canvas.getBoundingClientRect();
    ptr.x = e.clientX - r.left;
    ptr.y = e.clientY - r.top;
    ptr.inside = true;
  });
  canvas.addEventListener("pointerleave", () => { ptr.inside = false; });

  window.addEventListener("resize", resize);
  resize();
  requestAnimationFrame(frame);
})();
