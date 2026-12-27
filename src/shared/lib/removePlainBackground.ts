const MAX_SIDE = 1200;

function distance(d: Uint8ClampedArray, i: number, r: number, g: number, b: number): number {
  const dr = (d[i] ?? 0) - r;
  const dg = (d[i + 1] ?? 0) - g;
  const db = (d[i + 2] ?? 0) - b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 255;
}

/**
 * Makes a plain studio-style background (white, grey or any single colour that touches the picture edge)
 * transparent, crops to the product and centres it on a square. Pictures with a busy background are
 * returned unchanged, so this is always safe to call.
 */
export async function removePlainBackground(file: File): Promise<File> {
  try {
    if (typeof createImageBitmap !== 'function') return file;
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, w, h);
    const image = ctx.getImageData(0, 0, w, h);
    const d = image.data;

    // The background colour is whatever most of the picture edge looks like.
    const edge: number[] = [];
    for (let x = 0; x < w; x += 1) edge.push((x) * 4, ((h - 1) * w + x) * 4);
    for (let y = 0; y < h; y += 1) edge.push((y * w) * 4, (y * w + (w - 1)) * 4);
    const r = median(edge.map((i) => d[i] ?? 0));
    const g = median(edge.map((i) => d[i + 1] ?? 0));
    const b = median(edge.map((i) => d[i + 2] ?? 0));
    // A pixel counts as backdrop when it is a bright neutral (white or light grey, also with soft
    // shadow gradients) or close to the colour found along the picture edge.
    const isBackdrop = (i: number): boolean => {
      const pr = d[i] ?? 0;
      const pg = d[i + 1] ?? 0;
      const pb = d[i + 2] ?? 0;
      const luma = 0.299 * pr + 0.587 * pg + 0.114 * pb;
      const chroma = Math.max(pr, pg, pb) - Math.min(pr, pg, pb);
      return (luma >= 150 && chroma <= 40) || distance(d, i, r, g, b) <= 30;
    };
    const similar = edge.filter((i) => isBackdrop(i)).length;
    if (similar / edge.length < 0.6) return file;

    // Flood fill from the edge. A step is allowed only when the next pixel is backdrop-like and
    // nearly the same colour as the pixel it came from, so gradients pass but product edges stop.
    const bg = new Uint8Array(w * h);
    const stack: number[] = [];
    const seed = (p: number) => {
      if (bg[p] === 0 && isBackdrop(p * 4)) {
        bg[p] = 1;
        stack.push(p);
      }
    };
    const step = (from: number, to: number) => {
      if (bg[to] !== 0) return;
      const fi = from * 4;
      const ti = to * 4;
      const dr = (d[fi] ?? 0) - (d[ti] ?? 0);
      const dg = (d[fi + 1] ?? 0) - (d[ti + 1] ?? 0);
      const db = (d[fi + 2] ?? 0) - (d[ti + 2] ?? 0);
      if (Math.sqrt(dr * dr + dg * dg + db * db) <= 14 && isBackdrop(ti)) {
        bg[to] = 1;
        stack.push(to);
      }
    };
    for (let x = 0; x < w; x += 1) {
      seed(x);
      seed((h - 1) * w + x);
    }
    for (let y = 0; y < h; y += 1) {
      seed(y * w);
      seed(y * w + (w - 1));
    }
    while (stack.length > 0) {
      const p = stack.pop() as number;
      const x = p % w;
      if (x > 0) step(p, p - 1);
      if (x < w - 1) step(p, p + 1);
      if (p >= w) step(p, p - w);
      if (p < w * (h - 1)) step(p, p + w);
    }

    let removed = 0;
    let minX = w;
    let minY = h;
    let maxX = 0;
    let maxY = 0;
    for (let p = 0; p < w * h; p += 1) {
      const i = p * 4;
      if (bg[p] === 1) {
        d[i + 3] = 0;
        removed += 1;
        continue;
      }
      const x = p % w;
      const y = Math.floor(p / w);
      const nextToBg =
        (x > 0 && bg[p - 1] === 1) ||
        (x < w - 1 && bg[p + 1] === 1) ||
        (y > 0 && bg[p - w] === 1) ||
        (y < h - 1 && bg[p + w] === 1);
      if (nextToBg) {
        const nb = bg[p - 1] === 1 && x > 0 ? p - 1 : x < w - 1 && bg[p + 1] === 1 ? p + 1 : y > 0 && bg[p - w] === 1 ? p - w : p + w;
        const ni = nb * 4;
        const dist = distance(d, i, d[ni] ?? 0, d[ni + 1] ?? 0, d[ni + 2] ?? 0);
        d[i + 3] = Math.max(0, Math.min(255, Math.round(((dist - 10) / 30) * 255)));
      }
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    // Nothing found, or almost the whole picture was background: leave it alone.
    if (removed < w * h * 0.04 || removed > w * h * 0.95 || maxX <= minX || maxY <= minY) return file;

    ctx.putImageData(image, 0, 0);
    const cw = maxX - minX + 1;
    const ch = maxY - minY + 1;
    const side = Math.round(Math.max(cw, ch) * 1.16);
    const out = document.createElement('canvas');
    out.width = side;
    out.height = side;
    const octx = out.getContext('2d');
    if (!octx) return file;
    octx.drawImage(canvas, minX, minY, cw, ch, Math.round((side - cw) / 2), Math.round((side - ch) / 2), cw, ch);
    const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/png'));
    if (!blob) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.png', { type: 'image/png' });
  } catch {
    return file;
  }
}
