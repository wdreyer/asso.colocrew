// Relève sur le rendu de la page la couleur du fond (pour masquer) et celle du texte (pour réécrire).

const RING = 4;

function distance(r1, g1, b1, r2, g2, b2) {
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}

function readRegion(ctx, scale, rect) {
  const x = Math.max(0, Math.floor(rect.x * scale) - RING);
  const y = Math.max(0, Math.floor(rect.y * scale) - RING);
  const right = Math.min(ctx.canvas.width, Math.ceil((rect.x + rect.w) * scale) + RING);
  const bottom = Math.min(ctx.canvas.height, Math.ceil((rect.y + rect.h) * scale) + RING);
  if (right <= x || bottom <= y) return null;
  return { x, y, w: right - x, h: bottom - y, data: ctx.getImageData(x, y, right - x, bottom - y).data };
}

// Couleur la plus fréquente sur le pourtour d'une zone.
export function sampleBackground(ctx, scale, rect) {
  const region = readRegion(ctx, scale, rect);
  if (!region) return [1, 1, 1];
  const buckets = new Map();
  const { data, w, h } = region;
  for (let row = 0; row < h; row += 1) {
    for (let col = 0; col < w; col += 1) {
      if (row >= RING && row < h - RING && col >= RING && col < w - RING) continue;
      const offset = (row * w + col) * 4;
      if (data[offset + 3] === 0) continue;
      const key = (data[offset] >> 3) << 10 | (data[offset + 1] >> 3) << 5 | (data[offset + 2] >> 3);
      const bucket = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
      bucket.n += 1; bucket.r += data[offset]; bucket.g += data[offset + 1]; bucket.b += data[offset + 2];
      buckets.set(key, bucket);
    }
  }
  const best = [...buckets.values()].sort((a, b) => b.n - a.n)[0];
  return best ? [best.r / best.n / 255, best.g / best.n / 255, best.b / best.n / 255] : [1, 1, 1];
}

// Couleur du texte : les pixels les plus éloignés du fond (le cœur des lettres, sans l'anticrénelage).
export function sampleInk(ctx, scale, rects, background) {
  const [br, bg, bb] = background.map((value) => value * 255);
  const pixels = [];
  for (const rect of rects) {
    const region = readRegion(ctx, scale, rect);
    if (!region) continue;
    const { data } = region;
    for (let offset = 0; offset < data.length; offset += 4) {
      const d = distance(data[offset], data[offset + 1], data[offset + 2], br, bg, bb);
      if (d > 40) pixels.push([d, data[offset], data[offset + 1], data[offset + 2]]);
    }
  }
  if (!pixels.length) return [0, 0, 0];
  pixels.sort((a, b) => b[0] - a[0]);
  const core = pixels.slice(0, Math.max(1, Math.ceil(pixels.length * 0.2)));
  const sum = core.reduce((acc, [, r, g, b]) => [acc[0] + r, acc[1] + g, acc[2] + b], [0, 0, 0]);
  return sum.map((value) => value / core.length / 255);
}

export function toHex(color) {
  return "#" + color.map((value) => Math.round(Math.min(1, Math.max(0, value)) * 255).toString(16).padStart(2, "0")).join("");
}

export function fromHex(hex) {
  const value = hex.replace("#", "");
  return [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16) / 255);
}

export function cssColor(color) {
  return "rgb(" + color.map((value) => Math.round(value * 255)).join(",") + ")";
}
