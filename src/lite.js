// Phone / tablet profile (index.html sets window.FR_LITE: 0 = full, 1 = phone, 2 = minimal, used after an earlier attempt on this device never finished loading).
//
// Why: the procedural world paints ~1 GB of full-size canvases (4096 x 4096 asphalt and grass, a 16384 x 1024 runway, 6144 px livery) and keeps every one of them
// alive as a texture. A desktop shrugs; a phone browser kills the tab (or loses the WebGL context) long before the loading bar ends.
//
// What: every canvas is still painted at full size (all the drawing code stays as it is), but the moment it becomes a texture its backing store is shrunk in place
// to a pixel budget, and the full-size bitmap is released. Only one full-size canvas is alive at a time, and the GPU never sees more than the budget.
(function () {
  var T = window.THREE, L = window.FR_LITE | 0;
  var lite = (window.FRLite = { level: L, budget: L >= 2 ? 1.1e6 : 2.4e6, maxTex: Math.min(window.FR_MAXTEX || 4096, 4096), shrunk: [], savedMB: 0 });
  if (!L || !T) return;
  var mk = function (w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

  // resize a canvas in place (the object stays, so closures holding it keep working) down to the budget, halving step by step for a clean filter
  function shrink(c) {
    if (!c || !c.getContext || !(c.width > 0) || !(c.height > 0)) return c;
    var w = c.width, h = c.height, k = 1;
    while (((w * h) / (k * k) > lite.budget || Math.max(w, h) / k > lite.maxTex) && Math.min(w, h) / (k * 2) >= 8) k *= 2;
    if (k === 1) return c;
    var src = c, cw = w, ch = h, tmp = null;
    while (cw / 2 >= w / k) {
      var nw = Math.max(1, Math.round(cw / 2)), nh = Math.max(1, Math.round(ch / 2)), t = mk(nw, nh), tx = t.getContext('2d');
      tx.imageSmoothingEnabled = true; tx.imageSmoothingQuality = 'high'; tx.drawImage(src, 0, 0, nw, nh);
      if (tmp) { tmp.width = tmp.height = 1; }
      tmp = t; src = t; cw = nw; ch = nh;
    }
    c.width = cw; c.height = ch;                 // resizing drops the full-size bitmap
    var cx = c.getContext('2d'); cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, cw, ch); cx.drawImage(src, 0, 0);
    if (tmp) tmp.width = tmp.height = 1;
    lite.shrunk.push([w, h, cw, ch]); lite.savedMB += ((w * h - cw * ch) * 4 * 1.33) / 1048576;
    return c;
  }
  lite.shrink = shrink;

  // every canvas texture in the game goes through this constructor (finish(), the open field, the car, the banners): shrink first, then hand over
  var Orig = T.CanvasTexture;
  function CanvasTexture() { var a = Array.prototype.slice.call(arguments); shrink(a[0]); return new (Function.prototype.bind.apply(Orig, [null].concat(a)))(); }
  CanvasTexture.prototype = Orig.prototype;
  T.CanvasTexture = CanvasTexture;
})();
