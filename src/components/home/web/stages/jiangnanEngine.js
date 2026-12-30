import { clamp, mulberry32, getChapters, getChapterMetrics, chapterFloat, clearStageVars } from '../stageUtils';

/** 江南烟雨舞台引擎：按 doc/资料/江南/index.html 画布分层移植，由 JiangnanStage.tsx 驱动生命周期 */
export function createJiangnanStage(options) {
  const { root, scroller, onActiveChapterChange, densityScale = 1, ambient = false } = options;
  const desktop = !!ambient;
  const lowDensity = densityScale < 1;
  const dprCap = lowDensity ? 1.25 : 2;
  const scrollTop = () => (scroller ? scroller.scrollTop : window.scrollY);
  const scrollHeight = () => (scroller ? scroller.scrollHeight : document.documentElement.scrollHeight);
  const viewHeight = () => (scroller ? scroller.clientHeight : window.innerHeight);
  let lastActive = -1;
  let tickingRaf = 0;
  let disposed = false;
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var $ = function (s, c) { return (c || root).querySelector(s); };
  var reducedMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  var reduced = reducedMQ.matches;

  /* 固定种子 PRNG + 稳定哈希：刷新后山形/建筑稳定，粒子不随帧闪烁 */
  function hash01(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function ss(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function mixRgb(a, b, t) {
    return [Math.round(lerp(a[0], b[0], t)), Math.round(lerp(a[1], b[1], t)), Math.round(lerp(a[2], b[2], t))];
  }
  /* 值噪声 + FBM：远山起伏与水墨云霭（借鉴 wukong-animation 水墨山体晕染思路） */
  function vnoise(x, y) {
    var xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    var u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    var a = hash01(xi * 127.1 + yi * 311.7), b = hash01((xi + 1) * 127.1 + yi * 311.7);
    var c = hash01(xi * 127.1 + (yi + 1) * 311.7), d = hash01((xi + 1) * 127.1 + (yi + 1) * 311.7);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, y, oct) {
    var s = 0, amp = .5, f = 1, norm = 0;
    for (var i = 0; i < oct; i++) { s += vnoise(x * f, y * f) * amp; norm += amp; f *= 2; amp *= .5; }
    return s / norm;
  }

  /* =========================================================
     1. 色带令牌：烟雨天色随章节演进（清润 → 深烟雨 → 暮色灯火）
     ========================================================= */
  var SKY = [
    [[184,204,204], [214,226,222], [241,238,228]],  /* 序章：烟雨初起 */
    [[176,198,200], [208,222,218], [238,234,224]],  /* 第一章：入巷青石 */
    [[168,192,196], [200,216,214], [236,232,222]],  /* 第二章：枕水拱桥 */
    [[180,202,200], [212,224,218], [240,236,224]],  /* 第三章：拂岸荷风 */
    [[128,150,158], [174,188,190], [226,214,196]]   /* 终章：归舟暮色 */
  ];
  var rainAmt = 1, duskAmt = 0, lastPaletteKey = '';
  function setPalette(c) {
    var i = clamp(Math.floor(c), 0, SKY.length - 1), j = clamp(i + 1, 0, SKY.length - 1), f = clamp(c - i, 0, 1);
    rainAmt = c < 3.1 ? (1 - c * .08) : clamp(1 - (c - 3.1) * .48, .33, 1);
    duskAmt = clamp((c - 3.0) / 1.0, 0, 1);
    var rainStr = rainAmt.toFixed(3), duskStr = duskAmt.toFixed(3), skyStr = [];
    for (var k = 0; k < 3; k++) skyStr.push('rgb(' + mixRgb(SKY[i][k], SKY[j][k], f).join(',') + ')');
    var key = rainStr + '|' + duskStr + '|' + skyStr.join('|');
    if (key === lastPaletteKey) return;
    lastPaletteKey = key;
    for (var k2 = 0; k2 < 3; k2++) root.style.setProperty('--lf-sky-' + (k2 + 1), skyStr[k2]);
    root.style.setProperty('--lf-rain', rainStr);
    root.style.setProperty('--lf-dusk', duskStr);
  }

  /* =========================================================
     2. 远山层：三层晕染黛山（山脚入雾 + 干笔山脊）+ 烟雨云霭 + 天光
        借鉴 shin4/inkpond「山水」与 wukong-animation「wk.ink.mountain」
     ========================================================= */
  var faCanvas = $('.jn-far'), fctx = faCanvas.getContext('2d');
  var fw = 0, fh = 0, fdpr = 1, ridges = [], farCaches = [], farBandY = 0, farBandH = 0;
  function buildFar() {
    ridges = [];
    var rnd = mulberry32(20261);
    /* 四层黛山：远淡近浓，主次峰错落，山脊有陡缓与山坳 */
    var cfg = [
      { base: .475, amp: .128, col: [136,158,160], alpha: .34, freq: 2.0, ph: 1.1, np: 4, shade: .10 },
      { base: .535, amp: .100, col: [112,140,144], alpha: .44, freq: 2.9, ph: 3.3, np: 5, shade: .13 },
      { base: .595, amp: .074, col: [88,120,126],  alpha: .54, freq: 3.9, ph: 5.1, np: 6, shade: .16 },
      { base: .655, amp: .048, col: [68,100,108],  alpha: .62, freq: 5.0, ph: 7.4, np: 7, shade: .19 }
    ];
    if (lowDensity) cfg = [cfg[0], cfg[3]];
    for (var r = 0; r < cfg.length; r++) {
      var C = cfg[r], pts = [], n = 220;
      /* 高斯主峰包络：错落主次峰与山坳，摒弃均匀正弦波 */
      var peaks = [];
      for (var k = 0; k < C.np; k++) {
        peaks.push({
          cx: (k + .28 + rnd() * .55) / C.np * 1.24 - .12,
          h: .38 + rnd() * .62,
          w: .052 + rnd() * .082
        });
      }
      for (var i = 0; i <= n; i++) {
        var u = i / n, x = u * 1.24 - .12;
        var env = 0;
        for (var pk = 0; pk < peaks.length; pk++) {
          var d = (x - peaks[pk].cx) / peaks[pk].w;
          env += peaks[pk].h * Math.exp(-d * d * 1.15);
        }
        /* 多频 FBM 山体细起伏 + 山脊锐化（ridge noise）勾出峰峦骨感 */
        var relief = env * .56
                   + (fbm(u * C.freq + C.ph, C.ph, 5) - .48) * .62
                   + (.5 - Math.abs(2 * fbm(u * C.freq * 2.7 + C.ph * 1.7, C.ph + 4, 3) - 1)) * .16;
        pts.push({ x: x, y: C.base - relief * C.amp * 2.0 });
      }
      ridges.push({ cfg: C, pts: pts });
    }
    buildFarCaches();
  }
  /* 离屏逐层烘培山体：渐变晕染 + 向背明暗 + 披麻皴 + 干笔山脊 + 山脚入雾，零逐帧开销 */
  function buildFarCaches() {
    farCaches = [];
    farBandY = Math.floor(fh * .26);
    farBandH = Math.ceil(fh * .54);
    var cdpr = Math.min(fdpr, 1.5);
    for (var r = 0; r < ridges.length; r++) {
      var H = ridges[r], C = H.cfg;
      var c = document.createElement('canvas');
      c.width = Math.ceil(fw * cdpr); c.height = Math.ceil(farBandH * cdpr);
      var g = c.getContext('2d');
      g.setTransform(cdpr, 0, 0, cdpr, 0, -farBandY * cdpr);
      var mountainPath = function () {
        g.beginPath();
        g.moveTo(H.pts[0].x * fw, H.pts[0].y * fh);
        for (var i = 1; i < H.pts.length; i++) g.lineTo(H.pts[i].x * fw, H.pts[i].y * fh);
        g.lineTo(H.pts[H.pts.length - 1].x * fw, fh * (C.base + .16));
        g.lineTo(H.pts[0].x * fw, fh * (C.base + .16));
        g.closePath();
      };
      var dark = mixRgb(C.col, [42,64,70], .5);
      /* 山体渐变：脊浓、脚淡入雾 */
      var gr = g.createLinearGradient(0, fh * (C.base - C.amp * 2.0), 0, fh * (C.base + .11));
      gr.addColorStop(0, 'rgba(' + C.col.join(',') + ',' + C.alpha.toFixed(3) + ')');
      gr.addColorStop(.55, 'rgba(' + C.col.join(',') + ',' + (C.alpha * .72).toFixed(3) + ')');
      gr.addColorStop(1, 'rgba(' + C.col.join(',') + ',0)');
      g.fillStyle = gr; mountainPath(); g.fill();
      /* 山体内皴染：向背明暗 + 披麻皴短墨线，近脊密浓、入雾渐隐 */
      g.save(); mountainPath(); g.clip();
      var sh = g.createLinearGradient(fw * .18, fh * (C.base - C.amp * 1.6), fw * .86, fh * (C.base + .08));
      sh.addColorStop(0, 'rgba(250,250,244,' + (C.shade * .52).toFixed(3) + ')');
      sh.addColorStop(.48, 'rgba(' + dark.join(',') + ',0)');
      sh.addColorStop(1, 'rgba(' + dark.join(',') + ',' + (C.shade * .78).toFixed(3) + ')');
      g.fillStyle = sh; g.fillRect(-fw * .2, farBandY, fw * 1.4, farBandH);
      var crnd = mulberry32(4100 + r * 137);
      var nStroke = 110 + r * 30;
      for (var s = 0; s < nStroke; s++) {
        var idx = Math.floor(crnd() * (H.pts.length - 1));
        var P = H.pts[idx];
        var sx = P.x * fw + (crnd() - .5) * 16;
        var sy = P.y * fh + crnd() * fh * .085;
        var len = (16 + crnd() * 58) * (1 - r * .07);
        var slope = (crnd() - .34) * .72 + (r % 2 ? .22 : -.16);
        var alpha = (.045 + crnd() * .085) * (1 - (sy - P.y * fh) / (fh * .13));
        if (alpha <= .005) continue;
        g.strokeStyle = 'rgba(' + dark.join(',') + ',' + alpha.toFixed(3) + ')';
        g.lineWidth = .5 + crnd() * .7;
        g.beginPath(); g.moveTo(sx, sy);
        g.quadraticCurveTo(sx + slope * len * .5, sy + len * .55, sx + slope * len, sy + len);
        g.stroke();
      }
      g.restore();
      /* 干笔山脊：断续淡墨线，勾出峰峦骨感 */
      g.strokeStyle = 'rgba(' + dark.join(',') + ',' + (C.alpha * .60).toFixed(3) + ')';
      g.lineWidth = .8 + r * .28; g.lineCap = 'round';
      g.beginPath();
      for (var j = 0; j < H.pts.length; j++) {
        if (j % 13 === 6 || j % 13 === 7) { g.moveTo(H.pts[j].x * fw, H.pts[j].y * fh); continue; }
        if (j === 0) g.moveTo(H.pts[j].x * fw, H.pts[j].y * fh);
        else g.lineTo(H.pts[j].x * fw, H.pts[j].y * fh);
      }
      g.stroke();
      /* 山脚溶入烟岚的柔化带 */
      var fm = g.createLinearGradient(0, fh * (C.base + .02), 0, fh * (C.base + .16));
      fm.addColorStop(0, 'rgba(232,238,234,0)');
      fm.addColorStop(1, 'rgba(232,238,234,.40)');
      g.fillStyle = fm; g.fillRect(-fw * .2, fh * (C.base + .02), fw * 1.4, fh * .16);
      farCaches.push(c);
    }
  }
  function sizeFar() {
    fw = window.innerWidth; fh = window.innerHeight;
    fdpr = Math.min(window.devicePixelRatio || 1, dprCap);
    faCanvas.width = fw * fdpr; faCanvas.height = fh * fdpr;
    fctx.setTransform(fdpr, 0, 0, fdpr, 0, 0);
    buildFar();
  }
  function drawFar(t, sp) {
    var py = -sp * fh * .04;
    /* 天光：偏右上柔光，终章染上淡暮暖；以 copy 合成覆盖全屏，兼作清屏 */
    var sunX = fw * (.74 + Math.sin(t * .04) * .012), sunY = fh * (.20 - duskAmt * .04);
    var sunR = Math.min(fw, fh) * (.52 + duskAmt * .10);
    var sg = fctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunR);
    sg.addColorStop(0, 'rgba(252,248,236,' + (.34 - duskAmt * .14).toFixed(3) + ')');
    sg.addColorStop(.45, 'rgba(236,240,234,' + (.14 - duskAmt * .04).toFixed(3) + ')');
    sg.addColorStop(1, 'rgba(220,230,228,0)');
    fctx.globalCompositeOperation = 'copy';
    fctx.fillStyle = sg; fctx.fillRect(0, 0, fw, fh);
    fctx.globalCompositeOperation = 'source-over';
    /* 四层黛山：各层独立视差，山体含皴染纹理与入雾山脚 */
    for (var r = 0; r < farCaches.length; r++) {
      var shiftY = -sp * fh * (.02 + r * .018);
      var shiftX = -(ptx * (r + 1) * fw * .002);
      fctx.drawImage(farCaches[r], shiftX, farBandY + shiftY, fw, farBandH);
    }
    /* 山腰烟雨云霭：横向缓移的柔和淡雾带 */
    for (var m = 0; m < 4; m++) {
      var mx = fw * (.10 + m * .28) + Math.sin(t * (.05 + m * .015) + m * 1.7) * fw * .10;
      var my = fh * (.46 + m * .055) + py;
      var rx = fw * (.30 + m * .04), ry = fh * (.045 + m * .008);
      var a = (.10 + rainAmt * .10) * (1 - m * .08);
      var mg = fctx.createRadialGradient(mx, my, 0, mx, my, rx);
      mg.addColorStop(0, 'rgba(248,248,242,' + a.toFixed(3) + ')');
      mg.addColorStop(1, 'rgba(240,244,240,0)');
      fctx.fillStyle = mg;
      fctx.save(); fctx.translate(mx, my); fctx.scale(1, ry / rx);
      fctx.beginPath(); fctx.arc(0, 0, rx, 0, 6.283); fctx.fill(); fctx.restore();
    }
    /* 终章暮色染山：一层暖青薄霭覆盖山带 */
    if (duskAmt > .01) {
      var dg = fctx.createLinearGradient(0, fh * .34, 0, fh * .74);
      dg.addColorStop(0, 'rgba(116,122,130,' + (duskAmt * .16).toFixed(3) + ')');
      dg.addColorStop(1, 'rgba(186,166,146,' + (duskAmt * .10).toFixed(3) + ')');
      fctx.fillStyle = dg; fctx.fillRect(0, fh * .34, fw, fh * .40);
    }
  }

  /* =========================================================
     3. 水乡建筑层：白墙黛瓦马头墙 + 石拱桥 + 水中倒影（离屏缓存）
        静态部分缓存，动态窗灯与檐滴每帧叠加，借鉴水墨「小舟/屋舍」写意笔法
     ========================================================= */
  var toCanvas = $('.jn-town'), tctx = toCanvas.getContext('2d');
  var tw = 0, th = 0, tdpr = 1, townCache = null, reflectCache = null;
  var bankY = 0, windows = [], eaveDrips = [], lanterns = [];
  function buildTown() {
    bankY = th * .72;
    windows = []; eaveDrips = []; lanterns = [];
    var c = document.createElement('canvas');
    c.width = tw * tdpr; c.height = th * tdpr;
    var g = c.getContext('2d');
    g.setTransform(tdpr, 0, 0, tdpr, 0, 0);
    var rnd = mulberry32(5217);
    /* 临水民居：左侧主建筑群 + 中景衬屋 + 右侧小水阁，右中留白给石拱桥 */
    var houses = [
      { x: -.03, w: .135, h: .150, mt: 1, st: 1 },
      { x: .095, w: .115, h: .126, mt: 0, st: 0 },
      { x: .202, w: .100, h: .108, mt: 1, st: 0 },
      { x: .295, w: .088, h: .086, mt: 0, st: 0 },
      { x: .965, w: .090, h: .128, mt: 1, st: 1 }
    ];
    for (var hi = 0; hi < houses.length; hi++) {
      var H = houses[hi];
      var x = H.x * tw, w = H.w * tw, h = H.h * th, y = bankY;
      var top = y - h;
      /* 白墙：宣纸米白 + 竖向淡墨雨痕 + 墙脚返潮青渍 */
      var wg = g.createLinearGradient(x, top, x, y);
      wg.addColorStop(0, 'rgba(246,242,233,.97)');
      wg.addColorStop(.78, 'rgba(232,229,219,.96)');
      wg.addColorStop(1, 'rgba(216,218,208,.96)');
      g.fillStyle = wg; g.fillRect(x, top, w, h);
      g.strokeStyle = 'rgba(150,158,150,.16)'; g.lineWidth = 1;
      for (var rs = 1; rs < 6; rs++) {
        var rx0 = x + w * rs / 6;
        g.beginPath(); g.moveTo(rx0, top + h * .10); g.lineTo(rx0, y - h * .04); g.stroke();
      }
      var damp = g.createLinearGradient(0, y - h * .18, 0, y);
      damp.addColorStop(0, 'rgba(96,118,112,0)');
      damp.addColorStop(1, 'rgba(84,110,104,.24)');
      g.fillStyle = damp; g.fillRect(x, y - h * .18, w, h * .18);
      var eaveY = top - h * .04, ridgeY = top - h * .17;
      /* 檐下柔影：让屋檐浮出墙面，增强立体感 */
      var es = g.createLinearGradient(0, eaveY, 0, eaveY + h * .11);
      es.addColorStop(0, 'rgba(58,72,74,.30)');
      es.addColorStop(1, 'rgba(58,72,74,0)');
      g.fillStyle = es; g.fillRect(x, eaveY, w, h * .11);
      /* 黛瓦双坡顶：屋脊两端微翘（江南飞檐）+ 明暗渐变 + 瓦垄细线 */
      var rg2 = g.createLinearGradient(0, ridgeY, 0, eaveY + h * .045);
      rg2.addColorStop(0, 'rgba(70,88,92,.97)');
      rg2.addColorStop(1, 'rgba(36,50,54,.98)');
      g.fillStyle = rg2;
      g.beginPath();
      g.moveTo(x - w * .06, eaveY);
      g.quadraticCurveTo(x + w * .04, eaveY - h * .02, x + w * .10, ridgeY);
      g.lineTo(x + w * .90, ridgeY);
      g.quadraticCurveTo(x + w * .96, eaveY - h * .02, x + w * 1.06, eaveY);
      g.quadraticCurveTo(x + w * .50, eaveY + h * .045, x - w * .06, eaveY);
      g.closePath(); g.fill();
      g.strokeStyle = 'rgba(24,38,42,.42)'; g.lineWidth = .8;
      for (var k = 1; k < 13; k++) {
        var kx = x + w * k / 13;
        g.beginPath(); g.moveTo(kx, ridgeY + h * .01); g.lineTo(kx + (kx - (x + w * .5)) * .06, eaveY + h * .01); g.stroke();
      }
      g.strokeStyle = 'rgba(168,180,178,.42)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x + w * .10, ridgeY); g.lineTo(x + w * .90, ridgeY); g.stroke();
      g.strokeStyle = 'rgba(30,44,48,.78)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x - w * .06, eaveY); g.quadraticCurveTo(x + w * .5, eaveY + h * .045, x + w * 1.06, eaveY); g.stroke();
      /* 马头墙：山墙高出屋面呈三级阶梯，黛瓦压顶 + 小翘角 */
      if (H.mt) {
        var ends = [x, x + w - w * .095];
        for (var e = 0; e < ends.length; e++) {
          var ex = ends[e], ew = w * .095, dir = e === 0 ? 1 : -1;
          for (var s = 0; s < 3; s++) {
            var sx = ex + (dir > 0 ? s * ew * .55 : (2 - s) * ew * .55);
            var sh = (3 - s) * h * .072;
            g.fillStyle = 'rgba(242,238,228,.98)';
            g.fillRect(sx, top - sh, ew * .72, sh + h * .06);
            g.fillStyle = 'rgba(48,64,68,.94)';
            g.fillRect(sx - 1, top - sh - 3, ew * .72 + 2, 3.5);
          }
        }
      }
      /* 竖向木格长窗：细木棂 + 窗台石线，记录坐标供暮色灯影 */
      var cols = Math.max(2, Math.floor(w / (tw * .048)));
      for (var wy = 0; wy < 2; wy++) {
        for (var wx = 0; wx < cols; wx++) {
          var ww = w * .085, wh = h * .21;
          var px = x + w * (.15 + wx * (.70 / Math.max(1, cols - 1))) - ww / 2;
          var py = top + h * (.16 + wy * .40);
          g.fillStyle = 'rgba(58,54,48,.88)'; g.fillRect(px, py, ww, wh);
          g.strokeStyle = 'rgba(228,220,204,.52)'; g.lineWidth = .6;
          for (var gx = 1; gx < 3; gx++) {
            g.beginPath(); g.moveTo(px + ww * gx / 3, py); g.lineTo(px + ww * gx / 3, py + wh); g.stroke();
          }
          for (var gy = 1; gy < 5; gy++) {
            g.beginPath(); g.moveTo(px, py + wh * gy / 5); g.lineTo(px + ww, py + wh * gy / 5); g.stroke();
          }
          g.fillStyle = 'rgba(196,194,184,.82)'; g.fillRect(px - 1.5, py + wh, ww + 3, 2);
          if (rnd() < .72) windows.push({ x: px, y: py, w: ww, h: wh, ph: rnd() * 6.283, lit: rnd() });
        }
      }
      /* 石库门 + 木门 + 门楣小瓦檐 */
      var dw = w * .19, dh = h * .30, dx = x + w * .405, dy = y - dh;
      g.fillStyle = 'rgba(146,148,140,.90)'; g.fillRect(dx - 2, dy - 2, dw + 4, dh + 2);
      g.fillStyle = 'rgba(82,66,54,.90)'; g.fillRect(dx, dy, dw, dh);
      g.strokeStyle = 'rgba(48,64,68,.80)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(dx - 4, dy - 4); g.lineTo(dx + dw + 4, dy - 4); g.stroke();
      /* 临水木柱与美人靠栏杆 */
      if (H.st) {
        g.strokeStyle = 'rgba(84,68,54,.82)'; g.lineWidth = 2.2;
        for (var cp = 0; cp < 4; cp++) {
          var cpx = x + w * (.10 + cp * .27);
          g.beginPath(); g.moveTo(cpx, y - h * .16); g.lineTo(cpx, y + th * .028); g.stroke();
        }
        g.strokeStyle = 'rgba(96,78,60,.80)'; g.lineWidth = 1.8;
        g.beginPath(); g.moveTo(x + w * .08, y - h * .16); g.lineTo(x + w * .92, y - h * .16); g.stroke();
      }
      /* 檐滴发射点 */
      for (var d = 0; d < 3; d++) eaveDrips.push({ x: x + w * (.12 + rnd() * .76), y: eaveY + h * .03, ph: rnd() * 6.283, rate: .5 + rnd() * .8 });
    }
    /* 石拱桥：落在右侧卡片外(.74~.95)，厚实实体桥身 + 幽深桥洞 + 拱券楔石 + 砌石错缝 + 栏板望柱 */
    var bx = tw * .74, bw = tw * .21, by = bankY;
    var cx = bx + bw * .5, archR = bw * .30, archCy = by + th * .006;
    var footY = by + th * .018;
    var crownY = by - th * .104;
    var deckCtrl = 2 * crownY - footY; /* 桥面二次贝塞尔控制点：两端落 footY、中央达 crownY */
    var railH = 13, railCtrl = deckCtrl - railH;
    /* 桥洞内景：透过拱洞的天光水色，顶部受桥腹遮阴，与水中倒影合成一轮水月 */
    var hgr = g.createLinearGradient(0, archCy - archR, 0, archCy);
    hgr.addColorStop(0, 'rgba(88,110,114,.80)');
    hgr.addColorStop(.45, 'rgba(122,154,156,.88)');
    hgr.addColorStop(1, 'rgba(122,156,156,.96)');
    g.fillStyle = hgr;
    g.beginPath(); g.arc(cx, archCy, archR - .5, Math.PI, 0); g.closePath(); g.fill();
    /* 桥身实体：一条连续弧面从两岸平缓起拱到中央，下缘齐岸线、挖去半圆拱洞 */
    var bgr = g.createLinearGradient(0, crownY - th * .02, 0, footY + 6);
    bgr.addColorStop(0, 'rgba(234,229,216,.99)');
    bgr.addColorStop(.50, 'rgba(206,202,190,.99)');
    bgr.addColorStop(1, 'rgba(160,164,156,.99)');
    g.fillStyle = bgr;
    g.beginPath();
    g.moveTo(bx, footY);
    g.quadraticCurveTo(cx, deckCtrl, bx + bw, footY);
    g.lineTo(cx + archR, footY);
    g.lineTo(cx + archR, archCy);
    g.arc(cx, archCy, archR, 0, Math.PI, true);
    g.lineTo(cx - archR, footY);
    g.closePath(); g.fill();
    g.save();
    /* 桥洞内壁厚度：拱弧内侧暗影 + 外缘亮边，营造拱深 */
    g.strokeStyle = 'rgba(70,90,92,.46)'; g.lineWidth = 6;
    g.beginPath(); g.arc(cx, archCy, archR + 3, Math.PI, 0); g.stroke();
    g.strokeStyle = 'rgba(236,232,220,.72)'; g.lineWidth = 1.8;
    g.beginPath(); g.arc(cx, archCy, archR + 1, Math.PI, 0); g.stroke();
    /* 拱券楔石：放射石缝 + 外圈券线 */
    g.strokeStyle = 'rgba(118,124,116,.56)'; g.lineWidth = 1;
    for (var v0 = 1; v0 < 13; v0++) {
      var av = Math.PI + v0 / 13 * Math.PI;
      g.beginPath();
      g.moveTo(cx + Math.cos(av) * (archR + 2), archCy + Math.sin(av) * (archR + 2));
      g.lineTo(cx + Math.cos(av) * (archR + 12), archCy + Math.sin(av) * (archR + 12));
      g.stroke();
    }
    g.strokeStyle = 'rgba(130,136,126,.52)'; g.lineWidth = 1.1;
    g.beginPath(); g.arc(cx, archCy, archR + 12, Math.PI, 0); g.stroke();
    /* 桥身砌石错缝：按拱洞边界裁剪，绝不让石缝穿过拱洞 */
    g.save();
    g.beginPath();
    g.moveTo(bx, footY);
    g.quadraticCurveTo(cx, deckCtrl, bx + bw, footY);
    g.lineTo(cx + archR, footY);
    g.lineTo(cx + archR, archCy);
    g.arc(cx, archCy, archR, 0, Math.PI, true);
    g.lineTo(cx - archR, footY);
    g.closePath(); g.clip();
    g.strokeStyle = 'rgba(122,128,120,.24)'; g.lineWidth = .7;
    for (var row = 1; row <= 4; row++) {
      var ry2 = crownY + (footY - crownY) * row / 5;
      g.beginPath(); g.moveTo(bx, ry2); g.lineTo(bx + bw, ry2); g.stroke();
      for (var col = 0; col < 9; col++) {
        var jx = bx + bw * (col + (row % 2 ? .5 : 0)) / 9;
        g.beginPath(); g.moveTo(jx, ry2); g.lineTo(jx, ry2 + (footY - crownY) / 5); g.stroke();
      }
    }
    g.restore();
    /* 桥栏板：矮石栏 + 望柱带柱头，严格跟随同一条桥面弧线起落 */
    g.strokeStyle = 'rgba(228,223,210,.99)'; g.lineWidth = 5; g.lineCap = 'round';
    g.beginPath();
    g.moveTo(bx + bw * .02, footY - railH);
    g.quadraticCurveTo(cx, railCtrl, bx + bw * .98, footY - railH);
    g.stroke();
    g.strokeStyle = 'rgba(122,128,120,.42)'; g.lineWidth = 1;
    g.beginPath();
    g.moveTo(bx + bw * .02, footY - railH + 3);
    g.quadraticCurveTo(cx, railCtrl + 3, bx + bw * .98, footY - railH + 3);
    g.stroke();
    for (var p = 0; p <= 8; p++) {
      var u = p / 8, px = bx + bw * (.02 + u * .96);
      var py = (footY - railH) * (1 - u) * (1 - u) + railCtrl * 2 * u * (1 - u) + (footY - railH) * u * u;
      g.fillStyle = 'rgba(226,221,208,.99)'; g.fillRect(px - 2.3, py - 8, 4.6, 10);
      g.fillStyle = 'rgba(196,192,180,.99)'; g.fillRect(px - 3.2, py - 10, 6.4, 2.4);
    }
    g.restore();
    /* 河岸青石堤：压住建筑与桥的根部 */
    var bg = g.createLinearGradient(0, bankY - 4, 0, bankY + 12);
    bg.addColorStop(0, 'rgba(132,138,130,.92)');
    bg.addColorStop(1, 'rgba(96,112,112,.94)');
    g.fillStyle = bg; g.fillRect(-4, bankY - 4, tw + 8, 12);
    g.strokeStyle = 'rgba(78,94,94,.55)'; g.lineWidth = 1;
    for (var sx3 = 0; sx3 < tw; sx3 += 28) {
      g.beginPath(); g.moveTo(sx3, bankY - 4); g.lineTo(sx3, bankY + 8); g.stroke();
    }
    /* 岸边灯笼：终章点亮 */
    var lu1 = .12, lu2 = .88;
    var ly1 = (footY - railH) * (1 - lu1) * (1 - lu1) + railCtrl * 2 * lu1 * (1 - lu1) + (footY - railH) * lu1 * lu1;
    var ly2 = (footY - railH) * (1 - lu2) * (1 - lu2) + railCtrl * 2 * lu2 * (1 - lu2) + (footY - railH) * lu2 * lu2;
    lanterns.push({ x: bx + bw * (.02 + lu1 * .96), y: ly1 - 2, ph: 1.1 });
    lanterns.push({ x: bx + bw * (.02 + lu2 * .96), y: ly2 - 2, ph: 3.4 });
    lanterns.push({ x: tw * .16, y: bankY - th * .055, ph: 2.2 });
    lanterns.push({ x: tw * .985, y: bankY - th * .060, ph: 4.7 });
    townCache = c;
    /* 倒影缓存：垂直翻转 + 柔和压暗，绘制时逐行水波扭曲 */
    var rc = document.createElement('canvas');
    rc.width = tw * tdpr; rc.height = th * tdpr;
    var rg = rc.getContext('2d');
    rg.setTransform(tdpr, 0, 0, tdpr, 0, 0);
    rg.save();
    rg.translate(0, bankY * 2);
    rg.scale(1, -1);
    rg.globalAlpha = .48;
    rg.drawImage(c, 0, 0, tw, th);
    rg.restore();
    reflectCache = rc;
  }
  function sizeTown() {
    tw = window.innerWidth; th = window.innerHeight;
    tdpr = Math.min(window.devicePixelRatio || 1, dprCap);
    toCanvas.width = tw * tdpr; toCanvas.height = th * tdpr;
    tctx.setTransform(tdpr, 0, 0, tdpr, 0, 0);
    buildTown();
  }
  function drawTown(t, dt, sp) {
    tctx.clearRect(0, 0, tw, th);
    var py = -sp * th * .12;
    var px = -(ptx * 2 * tw * .004);
    /* 建筑与拱桥本体（倒影改由 #water 层在水面之上绘制，避免被不透明水面遮盖） */
    if (townCache) tctx.drawImage(townCache, px, py, tw, th);
    /* 窗棂灯火：终章渐亮，暖黄微呼吸 */
    if (duskAmt > .01) {
      for (var i = 0; i < windows.length; i++) {
        var W = windows[i];
        if (W.lit < .25) continue;
        var a = duskAmt * (.45 + .45 * W.lit) * (.88 + .12 * Math.sin(t * 1.4 + W.ph));
        tctx.fillStyle = 'rgba(255,206,128,' + a.toFixed(3) + ')';
        tctx.fillRect(px + W.x + 1, py + W.y + 1, W.w - 2, W.h - 2);
      }
      /* 灯笼暖晕 */
      for (var l = 0; l < lanterns.length; l++) {
        var L = lanterns[l], lx = px + L.x, ly = py + L.y;
        var la = duskAmt * (.72 + .12 * Math.sin(t * 1.8 + L.ph));
        tctx.fillStyle = 'rgba(198,72,48,' + (la * .85).toFixed(3) + ')';
        tctx.beginPath(); tctx.ellipse(lx, ly, 4, 5.5, 0, 0, 6.283); tctx.fill();
        var lg = tctx.createRadialGradient(lx, ly, 0, lx, ly, 26);
        lg.addColorStop(0, 'rgba(255,196,112,' + (la * .42).toFixed(3) + ')');
        lg.addColorStop(1, 'rgba(255,176,96,0)');
        tctx.fillStyle = lg;
        tctx.beginPath(); tctx.arc(lx, ly, 26, 0, 6.283); tctx.fill();
      }
    }
    /* 檐滴：细雨沿瓦当凝成水珠滴落 */
    if (!reduced && rainAmt > .35) {
      for (var d = 0; d < eaveDrips.length; d++) {
        var D = eaveDrips[d];
        var phase = (t * D.rate + D.ph) % 1.6;
        if (phase < 1) {
          var dy = py + D.y + phase * phase * th * .24;
          tctx.fillStyle = 'rgba(226,238,240,' + (rainAmt * .55 * (1 - phase * .4)).toFixed(3) + ')';
          tctx.beginPath(); tctx.ellipse(px + D.x, dy, .9, 2.4, 0, 0, 6.283); tctx.fill();
        }
      }
    }
  }
  /* =========================================================
     4. 枕水层：碧波水纹 + 雨落涟漪 + 乌篷船摇橹 + 锦鲤（借鉴 inkpond 水波与 ink.boat）
     ========================================================= */
  var waCanvas = $('.jn-water'), wctx = waCanvas.getContext('2d');
  var ww = 0, wh = 0, wdpr = 1, ripples = [], boats = [], kois = [], schools = [], waterLines = [];
  function addRipple(x, y, strength) {
    if (ripples.length > (lowDensity ? 32 : 64)) ripples.shift();
    ripples.push({ x: x, y: y, r: 1.5, life: 1, s: strength || 1 });
  }
  function buildWater() {
    var rnd = mulberry32(6311), i;
    waterLines = [];
    for (i = 0; i < 46; i++) waterLines.push({
      x: rnd() * ww, y: bankY + rnd() * (wh - bankY),
      len: 22 + rnd() * 96, ph: rnd() * 6.283, sp: .10 + rnd() * .22, a: .08 + rnd() * .14
    });
    boats = [];
    for (i = 0; i < 2; i++) boats.push({
      x: (i === 0 ? .28 : .74) * ww,
      y: bankY + (i === 0 ? .085 : .055) * (wh - bankY),
      scale: i === 0 ? 1.0 : .72,
      dir: i === 0 ? 1 : -1,
      speed: (i === 0 ? 9 : 7) * (ww / 1440 + .4),
      ph: rnd() * 6.283, oarPh: rnd() * 6.283,
      pushVel: 0, rock: 0, rockVel: 0, oarBoost: 0, rippleCd: 0
    });
    kois = [];
    var kcols = [[212,92,66], [238,164,96], [242,236,224], [196,74,62]];
    var koiCount = Math.round((6 + Math.floor(rnd() * 7)) * (lowDensity ? .5 : 1));
    for (i = 0; i < koiCount; i++) {
      var depth = (.24 + rnd() * .58), cruise = 8 + rnd() * 8;
      kois.push({
        x: rnd() * ww, y: depth * (wh - bankY),
        size: (9 + rnd() * 7) * (ww / 1440 + .5),
        col: kcols[i % kcols.length],
        /* 连续航向角 + 随机行为：cruise 巡游 / dart 急窜 / turn 转向 / dive 潜入深水渐隐 / gone 待重新游入 */
        heading: rnd() * 6.283, targetH: rnd() * 6.283,
        sp: cruise, cruiseSp: cruise, dartSp: 34 + rnd() * 28,
        state: 'cruise', timer: .8 + rnd() * 3.2,
        ph: rnd() * 6.283, wanderPh: rnd() * 6.283, rippleCd: 0,
        alpha: 1, diveT: 0
      });
    }
    /* 随机数量的小鱼群：成群巡游、受惊散开后回聚 */
    schools = [];
    var scCount = Math.round((2 + Math.floor(rnd() * 3)) * (lowDensity ? .6 : 1));
    for (i = 0; i < scCount; i++) {
      var fishN = 4 + Math.floor(rnd() * 6);
      if (lowDensity) fishN = Math.max(3, Math.round(fishN * .65));
      var members = [];
      for (var m = 0; m < fishN; m++) members.push({
        ox: (rnd() - .5) * 54, oy: (rnd() - .5) * 26,
        sx: 0, sy: 0, ph: rnd() * 6.283,
        size: (3.0 + rnd() * 2.2) * (ww / 1440 + .55), shade: rnd()
      });
      var baseSp = 14 + rnd() * 10;
      schools.push({
        x: rnd() * ww, y: (.18 + rnd() * .52) * Math.max(1, wh - bankY),
        heading: rnd() * 6.283, targetH: rnd() * 6.283,
        sp: baseSp, baseSp: baseSp, timer: 1.2 + rnd() * 2.4,
        ph: rnd() * 6.283, alarm: 0, rippleCd: 0, members: members
      });
    }
    ripples = [];
  }
  /* 锦鲤重新入场：随机从画面外游入，或从荷叶下方钻出，带入水涟漪与渐显 */
  function spawnKoi(K, top) {
    var rnd = Math.random, span = Math.max(1, wh - top);
    var yLo = span * .14, yHi = span * .82;
    if (lotus.length && rnd() < .48) {
      var L = lotus[Math.floor(rnd() * lotus.length)];
      K.x = L.x + (rnd() - .5) * L.r * .7;
      K.y = L.y - top;
      K.heading = (K.x < ww * .5 ? -.35 : Math.PI + .35) + (rnd() - .5) * .7;
      addRipple(K.x, top + K.y, .24);
    } else {
      var side = Math.floor(rnd() * 3);
      if (side === 0) { K.x = -28; K.y = yLo + rnd() * (yHi - yLo); K.heading = (rnd() - .5) * .5; }
      else if (side === 1) { K.x = ww + 28; K.y = yLo + rnd() * (yHi - yLo); K.heading = Math.PI + (rnd() - .5) * .5; }
      else { K.x = rnd() * ww; K.y = span + 22; K.heading = -Math.PI * .5 + (rnd() - .5) * .9; }
    }
    K.targetH = K.heading;
    K.alpha = .01;
    K.state = 'enter';
    K.timer = 1.0 + rnd() * 1.8;
    K.sp = K.cruiseSp * (.8 + rnd() * .3);
    K.rippleCd = 0;
    K.ph = rnd() * 6.283;
  }
  function sizeWater() {
    ww = window.innerWidth; wh = window.innerHeight;
    wdpr = Math.min(window.devicePixelRatio || 1, dprCap);
    waCanvas.width = ww * wdpr; waCanvas.height = wh * wdpr;
    wctx.setTransform(wdpr, 0, 0, wdpr, 0, 0);
    buildWater();
  }
  function drawBoat(ctx, B, t, dusk) {
    var S = B.scale * (ww / 1440 + .45);
    var L = 152 * S, H = 20 * S;
    var bob = Math.sin(t * 1.45 + B.ph) * 1.8 * S + Math.abs(B.rock) * 14 * S;
    var tilt = Math.sin(t * .92 + B.ph) * .015 + B.rock;
    /* 船舷上缘曲线：两端微翘、中段平缓吃水；船篷脚与船娘立足点均以此为准，保证严密衔接 */
    function gy(x) {
      var u = (x + L * .50) / (L * 1.02);
      return (1 - u) * (1 - u) * (-H * .30) + 2 * u * (1 - u) * (H * .06) + u * u * (-H * .34);
    }
    ctx.save();
    ctx.translate(B.x, B.y + bob);
    ctx.rotate(tilt);
    ctx.scale(B.dir, 1);
    /* 船尾柔波尾迹：双层弧形散开 */
    ctx.strokeStyle = 'rgba(226,238,236,.26)'; ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-L * .48, H * .40); ctx.quadraticCurveTo(-L * .74, H * .68, -L * 1.02, H * .82);
    ctx.moveTo(-L * .48, H * .40); ctx.quadraticCurveTo(-L * .78, H * .30, -L * 1.06, H * .16);
    ctx.stroke();
    /* 船体水下倒影：扁椭圆暗影 + 船沿水线 */
    ctx.fillStyle = 'rgba(26,54,58,.20)';
    ctx.beginPath(); ctx.ellipse(0, H * .44, L * .48, H * .26, 0, 0, 6.283); ctx.fill();
    ctx.strokeStyle = 'rgba(232,242,238,.30)'; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-L * .48, H * .30); ctx.quadraticCurveTo(0, H * .56, L * .50, H * .26);
    ctx.stroke();
    /* 船体：饱满实体弯月，船舷沿 gy(x)，船底圆弧收拢，木色渐变 + 船板横纹 */
    var hull = ctx.createLinearGradient(0, -H * .40, 0, H * .62);
    hull.addColorStop(0, 'rgba(120,98,74,.98)');
    hull.addColorStop(.45, 'rgba(82,66,50,.98)');
    hull.addColorStop(1, 'rgba(44,36,30,.99)');
    ctx.fillStyle = hull;
    ctx.beginPath();
    ctx.moveTo(-L * .50, gy(-L * .50));
    for (var hs = 1; hs <= 16; hs++) {
      var hx = -L * .50 + L * 1.02 * hs / 16;
      ctx.lineTo(hx, gy(hx));
    }
    ctx.quadraticCurveTo(L * .44, H * .46, 0, H * .62);
    ctx.quadraticCurveTo(-L * .40, H * .48, -L * .50, gy(-L * .50));
    ctx.closePath(); ctx.fill();
    /* 船舷上沿木色高光（与船篷脚共线）+ 船板横向纹理 */
    ctx.strokeStyle = 'rgba(198,174,142,.60)'; ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (var h2 = 0; h2 <= 16; h2++) {
      var hx2 = -L * .50 + L * 1.02 * h2 / 16;
      if (h2 === 0) ctx.moveTo(hx2, gy(hx2)); else ctx.lineTo(hx2, gy(hx2));
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(34,28,24,.32)'; ctx.lineWidth = .8;
    ctx.beginPath(); ctx.moveTo(-L * .38, H * .24); ctx.quadraticCurveTo(0, H * .44, L * .38, H * .22); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-L * .30, H * .42); ctx.quadraticCurveTo(0, H * .56, L * .30, H * .40); ctx.stroke();
    /* 乌篷：低矮舒展的竹篾拱篷，篷脚沿船舷 gy(x) 严密落脚，与细长船体比例协调 */
    var hoodX0 = -L * .10, hoodX1 = L * .30, hoodW = hoodX1 - hoodX0, hoodMid = (hoodX0 + hoodX1) * .5;
    var hoodRise = H * 1.02; /* 拱高约为篷宽的 1/3，扁平舒展而非半球 */
    function arch(x) { var q = (x - hoodMid) / (hoodW * .5); return Math.pow(Math.max(0, 1 - q * q), .50); }
    function topY(x) { return gy(x) - hoodRise * arch(x); }
    /* 篷体渐变：竹青灰，左上受天光、右下略暗 */
    var hood = ctx.createLinearGradient(hoodX0, topY(hoodMid), hoodX1, gy(hoodX1));
    hood.addColorStop(0, 'rgba(74,88,86,.98)');
    hood.addColorStop(.5, 'rgba(50,64,64,.98)');
    hood.addColorStop(1, 'rgba(32,44,44,.98)');
    ctx.fillStyle = hood;
    ctx.beginPath();
    for (var c1 = 0; c1 <= 24; c1++) {
      var cx = hoodX0 + hoodW * c1 / 24;
      if (c1 === 0) ctx.moveTo(cx, topY(cx)); else ctx.lineTo(cx, topY(cx));
    }
    for (var c2 = 24; c2 >= 0; c2--) {
      var cx2 = hoodX0 + hoodW * c2 / 24;
      ctx.lineTo(cx2, gy(cx2));
    }
    ctx.closePath(); ctx.fill();
    /* 篷内竹篾编织纹理：横向细篾 + 竖向拱肋，均贴合篷顶轮廓 */
    ctx.save();
    ctx.beginPath();
    for (var cl = 0; cl <= 24; cl++) { var clx = hoodX0 + hoodW * cl / 24; if (cl === 0) ctx.moveTo(clx, topY(clx)); else ctx.lineTo(clx, topY(clx)); }
    for (var cl2 = 24; cl2 >= 0; cl2--) ctx.lineTo(hoodX0 + hoodW * cl2 / 24, gy(hoodX0 + hoodW * cl2 / 24));
    ctx.closePath(); ctx.clip();
    ctx.strokeStyle = 'rgba(158,156,140,.20)'; ctx.lineWidth = .55;
    for (var m = 1; m <= 2; m++) {
      var f = m / 3;
      ctx.beginPath();
      for (var mk = 0; mk <= 24; mk++) {
        var mx = hoodX0 + hoodW * mk / 24;
        var my = gy(mx) + (topY(mx) - gy(mx)) * f;
        if (mk === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
      }
      ctx.stroke();
    }
    /* 竖向拱肋：沿 x 等距排布，顶部向篷中微收、贴合篷顶 */
    ctx.strokeStyle = 'rgba(158,166,156,.46)'; ctx.lineWidth = .85;
    for (var r = 1; r <= 9; r++) {
      var rx = hoodX0 + hoodW * r / 10;
      var ryb = gy(rx), ryt = topY(rx);
      ctx.beginPath(); ctx.moveTo(rx, ryb);
      ctx.quadraticCurveTo(rx + (hoodMid - rx) * .05, (ryb + ryt) * .5, rx + (hoodMid - rx) * .09, ryt);
      ctx.stroke();
    }
    ctx.restore();
    /* 篷脊天光高光 */
    ctx.strokeStyle = 'rgba(190,200,192,.40)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (var tl = 0; tl <= 24; tl++) {
      var tx = hoodX0 + hoodW * tl / 24;
      if (tl === 0) ctx.moveTo(tx, topY(tx)); else ctx.lineTo(tx, topY(tx));
    }
    ctx.stroke();
    /* 篷脚压条：一条深色竹木压条沿船舷，明确篷与船体的接合 */
    ctx.strokeStyle = 'rgba(30,38,38,.74)'; ctx.lineWidth = 2.0;
    ctx.beginPath();
    for (var fl = 0; fl <= 16; fl++) {
      var fx = hoodX0 + hoodW * fl / 16;
      if (fl === 0) ctx.moveTo(fx, gy(fx)); else ctx.lineTo(fx, gy(fx));
    }
    ctx.stroke();
    /* 篷口：船尾一端敞开拱口的一抹内影，贴合篷拱起点，不制造尖角 */
    ctx.strokeStyle = 'rgba(22,32,34,.52)'; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(hoodX0 + .8, gy(hoodX0)); ctx.lineTo(hoodX0 + hoodW * .045, topY(hoodX0 + hoodW * .045)); ctx.stroke();
    /* 船娘：立于篷前敞舱，斗笠 + 蓑衣 + 摇橹（后舱，周期性划动），躯干立于船舷之上可见 */
    var oar = Math.sin(B.oarPh);
    var px = -L * .30, py = gy(px);
    /* 蓑衣躯干：从斗笠下延至船舷，明显高出舷缘，避免只剩斗笠浮在船上 */
    ctx.fillStyle = 'rgba(62,66,56,.96)';
    ctx.beginPath();
    ctx.moveTo(px - .012 * L, py - H * .62);
    ctx.lineTo(px + .012 * L, py - H * .62);
    ctx.lineTo(px + .042 * L, py + H * .02);
    ctx.lineTo(px - .042 * L, py + H * .02);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(120,112,88,.42)'; ctx.lineWidth = .6;
    ctx.beginPath(); ctx.moveTo(px - .024 * L, py - H * .32); ctx.lineTo(px + .024 * L, py - H * .32); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(px - .033 * L, py - H * .14); ctx.lineTo(px + .033 * L, py - H * .14); ctx.stroke();
    /* 头部与斗笠 */
    ctx.fillStyle = 'rgba(52,44,38,.96)';
    ctx.beginPath(); ctx.ellipse(px, py - H * .72, 3.0 * S, 3.6 * S, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = 'rgba(136,116,86,.96)';
    ctx.beginPath();
    ctx.moveTo(px - 9 * S, py - H * .78); ctx.lineTo(px, py - H * 1.26); ctx.lineTo(px + 9 * S, py - H * .78);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(90,74,54,.55)'; ctx.lineWidth = .7;
    ctx.beginPath(); ctx.moveTo(px - 5.5 * S, py - H * .92); ctx.lineTo(px + 5.5 * S, py - H * .92); ctx.stroke();
    /* 摇橹：从船尾斜入水，橹尖随划动轻摆 */
    var oarX = -L * .42 - oar * L * .07, oarY = H * (.60 + oar * .14);
    ctx.strokeStyle = 'rgba(100,80,58,.92)'; ctx.lineWidth = 1.8 * S; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(px + .03 * L, py - H * .34); ctx.lineTo(oarX, oarY); ctx.stroke();
    ctx.strokeStyle = 'rgba(226,238,236,.36)'; ctx.lineWidth = .8;
    ctx.beginPath(); ctx.ellipse(oarX, oarY, 3.8 * S, 1.3 * S, 0, 0, 6.283); ctx.stroke();
    /* 船头小灯笼：终章点亮，映在水面 */
    if (dusk > .02) {
      var lx = L * .44, ly = gy(L * .44) - H * .30;
      ctx.fillStyle = 'rgba(255,198,118,' + (dusk * .9).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(lx, ly, 2.6 * S, 0, 6.283); ctx.fill();
      var lg = ctx.createRadialGradient(lx, ly, 0, lx, ly, 18 * S);
      lg.addColorStop(0, 'rgba(255,190,108,' + (dusk * .38).toFixed(3) + ')');
      lg.addColorStop(1, 'rgba(255,170,90,0)');
      ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(lx, ly, 18 * S, 0, 6.283); ctx.fill();
    }
    ctx.restore();
  }
  function drawWater(t, dt, sp) {
    wctx.clearRect(0, 0, ww, wh);
    var py = -sp * wh * .18;
    var px = -(ptx * 3 * ww * .006);
    var top = bankY + py;
    /* 碧波水面：随暮色转深 */
    var wc = mixRgb([122,156,156], [58,86,94], duskAmt * .78);
    var wg = wctx.createLinearGradient(0, top, 0, wh + 40);
    wg.addColorStop(0, 'rgba(' + wc.join(',') + ',.88)');
    wg.addColorStop(1, 'rgba(' + mixRgb(wc, [42,72,80], .45).join(',') + ',.96)');
    wctx.fillStyle = wg;
    wctx.fillRect(-10, top, ww + 20, wh - top + 60);
    /* 水中倒影：以 bankY 为轴翻转的建筑与拱桥，细密横切 + 多频水波扰动，与拱洞合成一轮水月 */
    if (reflectCache) {
      var slice = lowDensity ? 4 : 2, startY = Math.max(0, Math.floor(top));
      var rpx = -(ptx * 2 * tw * .004);
      var rpy = top - bankY; /* 跟随水面视差 */
      for (var y = startY; y < th; y += slice) {
        var depth = clamp((y - top) / Math.max(1, th - bankY), 0, 1);
        var wob = Math.sin(t * 1.4 + y * .052) * (.6 + depth * 2.4)
                + Math.sin(t * .8 + y * .019) * (.4 + depth * 1.3)
                + Math.sin(t * 2.3 + y * .11) * .35 * depth;
        var sy = y - rpy; /* 翻转缓存中对应源行 */
        var fade = (.56 - depth * .44) * (1 - duskAmt * .35);
        wctx.globalAlpha = clamp(fade, 0, 1);
        wctx.drawImage(reflectCache, 0, sy * tdpr, tw * tdpr, slice * tdpr,
                       rpx + wob, y, tw, slice + .35);
      }
      wctx.globalAlpha = 1;
      /* 倒影溶入水面的柔化层：贴近岸线几乎透明，向下渐浓 */
      var vm = wctx.createLinearGradient(0, top, 0, th);
      vm.addColorStop(0, 'rgba(' + wc.join(',') + ',0)');
      vm.addColorStop(1, 'rgba(' + mixRgb(wc, [42,72,80], .45).join(',') + ',.28)');
      wctx.fillStyle = vm; wctx.fillRect(0, top, ww, th - top);
    }
    /* 横向淡墨水纹：随波缓慢横移 */
    for (var i = 0; i < waterLines.length; i++) {
      var W = waterLines[i];
      var lx = px + ((W.x + t * W.sp * 24) % (ww + W.len)) - W.len * .5;
      var ly = top + (W.y - bankY);
      if (ly > wh + 10) continue;
      var a = W.a * (.75 + .25 * Math.sin(t * 1.2 + W.ph));
      wctx.strokeStyle = 'rgba(232,242,238,' + a.toFixed(3) + ')';
      wctx.lineWidth = .9;
      wctx.beginPath();
      wctx.moveTo(lx, ly);
      wctx.quadraticCurveTo(lx + W.len * .5, ly - 1.5, lx + W.len, ly);
      wctx.stroke();
    }
    /* 雨落涟漪：同心椭圆扩散淡出（透视压扁） */
    if (!reduced && rainAmt > .30) {
      var spawn = rainAmt * dt * 34;
      if (Math.random() < spawn) {
        var ry = top + (bankY < wh ? Math.random() * (wh - top) * .95 : 0);
        addRipple(Math.random() * ww, ry, .5 + Math.random() * .7);
      }
    }
    for (var r = ripples.length - 1; r >= 0; r--) {
      var R = ripples[r];
      R.r += dt * (26 + R.s * 16);
      R.life -= dt * (.85 + R.s * .25);
      if (R.life <= 0) { ripples.splice(r, 1); continue; }
      var ra = R.life * R.life * .50 * rainAmt;
      wctx.strokeStyle = 'rgba(236,246,242,' + ra.toFixed(3) + ')';
      wctx.lineWidth = .9;
      wctx.beginPath(); wctx.ellipse(px + R.x, R.y, R.r, R.r * .26, 0, 0, 6.283); wctx.stroke();
      if (R.r > 10) {
        wctx.strokeStyle = 'rgba(226,240,238,' + (ra * .55).toFixed(3) + ')';
        wctx.beginPath(); wctx.ellipse(px + R.x, R.y, R.r * .62, R.r * .16, 0, 0, 6.283); wctx.stroke();
      }
    }
    /* 小鱼群：成群缓游，鼠标划过受惊散开并轻泛涟漪，随后弹性回聚 */
    var gSpan = Math.max(1, wh - top);
    for (var s = 0; s < schools.length; s++) {
      var G = schools[s];
      if (!reduced) {
        G.timer -= dt;
        G.alarm = Math.max(0, G.alarm - dt * .85);
        if (G.timer <= 0) {
          G.timer = 1.4 + Math.random() * 2.6;
          G.targetH = G.heading + (Math.random() - .5) * 1.4;
        }
        if (G.x < 36 || G.x > ww - 36 || G.y < gSpan * .10 || G.y > gSpan * .88) {
          G.targetH = Math.atan2(gSpan * .48 - G.y, ww * .5 - G.x) + (Math.random() - .5) * .5;
        }
        if (ptrPVX || ptrPVY) {
          var gdx = px + G.x - mouseX, gdy = top + G.y - mouseY;
          var gr = 125, gd2 = gdx * gdx + gdy * gdy;
          if (gd2 < gr * gr) {
            var gu = 1 - Math.sqrt(gd2) / gr;
            G.alarm = Math.max(G.alarm, .55 + gu * .75);
            G.targetH = Math.atan2(gdy, gdx) + (Math.random() - .5) * .45;
            G.timer = .6 + Math.random() * .5;
            if (G.rippleCd <= 0) { addRipple(G.x, top + G.y, .22); G.rippleCd = .35; }
          }
        }
        G.rippleCd = Math.max(0, G.rippleCd - dt);
        var gTgt = G.baseSp * (1 + G.alarm * 2.1);
        G.sp += (gTgt - G.sp) * Math.min(1, dt * (G.alarm > .2 ? 6 : 2));
        var gDh = Math.atan2(Math.sin(G.targetH - G.heading), Math.cos(G.targetH - G.heading));
        var gTurn = (1.0 + G.alarm * 3.2) * dt;
        G.heading += clamp(gDh, -gTurn, gTurn);
        G.x += Math.cos(G.heading) * G.sp * dt;
        G.y += Math.sin(G.heading) * G.sp * .62 * dt;
        G.x = clamp(G.x, -40, ww + 40);
        G.y = clamp(G.y, gSpan * .06, gSpan * .92);
        G.ph += (5.2 + G.sp * .22) * dt;
        for (var m = 0; m < G.members.length; m++) {
          var M = G.members[m];
          var scatter = G.alarm * G.alarm * 22;
          M.sx += (Math.cos(M.ph * 1.7 + m) * scatter - M.sx) * Math.min(1, dt * 3.2);
          M.sy += (Math.sin(M.ph * 1.3 + m * 2.1) * scatter * .6 - M.sy) * Math.min(1, dt * 3.2);
        }
      }
      var gDepth = clamp(G.y / gSpan, 0, 1);
      var gVis = (.16 + (1 - gDepth) * .18) * (1 - duskAmt * .25);
      for (var f = 0; f < G.members.length; f++) {
        var F = G.members[f];
        var fx = px + G.x + F.ox + F.sx, fy = top + G.y + F.oy + F.sy;
        if (fx < -20 || fx > ww + 20 || fy < top - 12 || fy > wh + 12) continue;
        var fz = F.size, wig = Math.sin(G.ph + F.ph) * .32;
        wctx.save();
        wctx.translate(fx, fy);
        wctx.rotate(G.heading + wig * .12);
        wctx.fillStyle = 'rgba(226,240,236,' + (gVis * (.7 + F.shade * .3)).toFixed(3) + ')';
        wctx.beginPath();
        wctx.moveTo(fz, 0);
        wctx.quadraticCurveTo(fz * .1, -fz * .34, -fz * .75, wig * fz * .45);
        wctx.quadraticCurveTo(fz * .1, fz * .34, fz, 0);
        wctx.closePath();
        wctx.moveTo(-fz * .72, wig * fz * .45);
        wctx.lineTo(-fz * 1.35, -fz * .32 + wig * fz * .35);
        wctx.lineTo(-fz * 1.35, fz * .32 + wig * fz * .35);
        wctx.closePath();
        wctx.fill();
        wctx.restore();
      }
    }
    /* 锦鲤：连续航向二维游动 + 划尾行波 + 入水/潜深消失循环，平滑转弧不镜像翻转 */
    for (var k = 0; k < kois.length; k++) {
      var K = kois[k];
      if (!reduced) {
        var whSpan = Math.max(1, wh - top);
        var yLo = whSpan * .12, yHi = whSpan * .90, xLo = 24, xHi = ww - 24;
        K.timer -= dt;
        if (K.state === 'gone') {
          if (K.timer <= 0) spawnKoi(K, top);
          continue;
        }
        if (K.state === 'enter') {
          K.alpha = Math.min(1, K.alpha + dt * .55);
          if (K.alpha >= 1 && K.timer <= 0) { K.state = 'cruise'; K.timer = 1.0 + Math.random() * 2.2; }
        } else if (K.state === 'dive') {
          /* 潜入深水：朝深处缓游并渐隐，淡出后待机再由荷叶下方或画面外游入 */
          K.alpha = Math.max(0, K.alpha - dt * .46);
          if (K.alpha <= 0) { K.state = 'gone'; K.timer = 1.4 + Math.random() * 3.2; continue; }
        } else if (K.timer <= 0) {
          var r = Math.random();
          if (r < .13) {
            K.state = 'dive';
            K.targetH = Math.PI * .5 + (Math.random() - .5) * .8;
            K.timer = 1.8 + Math.random() * 1.2;
          } else if (r < .31) {
            K.state = 'dart';
            K.targetH = K.heading + (Math.random() < .5 ? 1 : -1) * (.9 + Math.random() * 1.9);
            K.timer = .35 + Math.random() * .65;
          } else if (r < .49) {
            K.state = 'turn';
            K.targetH = K.heading + (Math.random() - .5) * 2.4;
            K.timer = 1.0 + Math.random() * 1.4;
          } else {
            K.state = 'cruise';
            K.targetH = K.heading + (Math.random() - .5) * .8;
            K.timer = 1.2 + Math.random() * 2.6;
          }
        }
        /* 边界引导：潜深与入场不折返，其余平滑转回水面内部 */
        if (K.state !== 'dive' && K.state !== 'enter' && (K.x < xLo || K.x > xHi || K.y < yLo || K.y > yHi)) {
          K.targetH = Math.atan2((yLo + yHi) * .5 - K.y, (xLo + xHi) * .5 - K.x) + (Math.random() - .5) * .5;
          K.state = 'turn';
        }
        /* 鼠标划过水面：附近锦鲤顺划动方向受惊急窜并泛起涟漪 */
        if (ptrPVX || ptrPVY) {
          var fdx = mouseX - (K.x + px), fdy = mouseY - (top + K.y);
          var fr = 90 + K.size * 2.2;
          if (fdx * fdx + fdy * fdy < fr * fr) {
            K.state = 'dart';
            K.alpha = Math.max(K.alpha, .35);
            K.targetH = Math.atan2(ptrPVY * .62, ptrPVX) + (Math.random() - .5) * .7;
            K.timer = .35 + Math.random() * .45;
            K.sp = Math.max(K.sp, K.dartSp * .72);
            if (K.rippleCd <= 0) { addRipple(K.x, top + K.y, .45); K.rippleCd = .22; }
          }
        }
        /* 速度：巡游舒缓、受惊骤快、转向略缓，平滑加减速形成时快时慢 */
        var tgt = K.state === 'dart' ? K.dartSp : (K.state === 'turn' || K.state === 'dive') ? K.cruiseSp * .72 : K.cruiseSp;
        var ease = K.state === 'dart' ? 7.5 : 2.0;
        K.sp += (tgt - K.sp) * Math.min(1, ease * dt);
        /* 航向沿最短弧平滑逼近目标，转身是连续弧线而非镜像翻转 */
        var dh = Math.atan2(Math.sin(K.targetH - K.heading), Math.cos(K.targetH - K.heading));
        var turnRate = (K.state === 'dart' ? 4.2 : K.state === 'turn' ? 2.6 : .9) * dt;
        K.heading += clamp(dh, -turnRate, turnRate);
        /* 划尾—滑行脉动：位移微幅起伏，摆脱匀速平移的机械感 */
        var mvH = K.heading + Math.sin(K.ph * .5 + K.wanderPh) * .05;
        var glide = 1 + Math.sin(K.ph) * .10;
        K.x += Math.cos(mvH) * K.sp * glide * dt;
        K.y += Math.sin(mvH) * K.sp * .62 * glide * dt;
        K.x = clamp(K.x, -30, ww + 30);
        K.y = clamp(K.y, yLo * .7, yHi + 24);
        /* 摆尾相位随速度累积，频率与幅度联动，冲刺更急促 */
        K.ph += (3.2 + K.sp * .26) * dt;
        if (K.state === 'dart' && K.rippleCd <= 0) { addRipple(K.x, top + K.y, .28); K.rippleCd = .18 + Math.random() * .14; }
        K.rippleCd = Math.max(0, K.rippleCd - dt);
      }
      if (K.alpha <= .01) continue;
      var ky = top + K.y;
      if (ky < top - 24 || ky > wh + 30) continue;
      var kcol = K.col.join(',');
      var depth = clamp(K.y / Math.max(1, wh - top), 0, 1);
      var wave = Math.sin(K.ph), wave2 = Math.sin(K.ph - 1.1);
      var tailAmp = K.size * (.22 + Math.min(.18, K.sp / 260));
      var tail = wave * tailAmp, mid = wave2 * tailAmp * .34;
      /* 水深越靠下越淡、越溶入碧色，潜深渐隐由 alpha 承载 */
      var vis = (.34 + (1 - depth) * .24) * K.alpha;
      /* 水下柔和暗影：世界坐标固定在鱼身下方，不随航向翻转 */
      wctx.fillStyle = 'rgba(22,54,58,' + (vis * .26).toFixed(3) + ')';
      wctx.beginPath(); wctx.ellipse(px + K.x, ky + K.size * .42, K.size * 1.05, K.size * .26, 0, 0, 6.283); wctx.fill();
      wctx.save();
      wctx.translate(px + K.x, ky);
      wctx.rotate(K.heading + wave2 * .018);
      wctx.scale(1, .90 + (1 - depth) * .10);
      /* 鱼身行波：头稳、中段滞后微摆、尾柄摆幅最大，呈连续 S 形扭动 */
      var kg = wctx.createLinearGradient(K.size, 0, -K.size, 0);
      kg.addColorStop(0, 'rgba(' + kcol + ',' + (vis * .92).toFixed(3) + ')');
      kg.addColorStop(.55, 'rgba(' + kcol + ',' + (vis * .78).toFixed(3) + ')');
      kg.addColorStop(1, 'rgba(228,236,224,' + (vis * .52).toFixed(3) + ')');
      wctx.fillStyle = kg;
      wctx.beginPath();
      wctx.moveTo(K.size, 0);
      wctx.bezierCurveTo(K.size * .55, -K.size * .36, -K.size * .32, -K.size * .30 + mid, -K.size * .88, tail * .55);
      wctx.bezierCurveTo(-K.size * .32, K.size * .30 + mid, K.size * .55, K.size * .36, K.size, 0);
      wctx.closePath(); wctx.fill();
      /* 分叉尾鳍：滞后于尾柄摆动，张合更柔和 */
      var finWave = Math.sin(K.ph - .75) * tailAmp;
      wctx.fillStyle = 'rgba(' + kcol + ',' + (vis * .68).toFixed(3) + ')';
      wctx.beginPath();
      wctx.moveTo(-K.size * .78, tail * .55);
      wctx.quadraticCurveTo(-K.size * 1.24, -K.size * .20 + finWave * .5, -K.size * 1.52, -K.size * .40 + finWave);
      wctx.quadraticCurveTo(-K.size * 1.26, finWave * .7, -K.size * 1.52, K.size * .40 + finWave);
      wctx.quadraticCurveTo(-K.size * 1.24, K.size * .20 + finWave * .5, -K.size * .78, tail * .55);
      wctx.closePath(); wctx.fill();
      /* 胸鳍：根植鳃后、向后外侧舒展，左右镜像对称并随划尾轻划 */
      var finRow = wave * .14;
      wctx.fillStyle = 'rgba(246,250,238,' + (vis * .52).toFixed(3) + ')';
      for (var side = -1; side <= 1; side += 2) {
        var row = finRow * side;
        var rootX = K.size * .36, rootY = side * K.size * .20;
        var tipX = K.size * (.02 + row * .30);
        var tipY = side * K.size * (.52 + Math.sin(K.ph + (side > 0 ? 0 : .9)) * .04);
        wctx.beginPath();
        wctx.moveTo(rootX, rootY);
        wctx.quadraticCurveTo(K.size * .26, side * K.size * (.42 + row * .20), tipX, tipY);
        wctx.quadraticCurveTo(K.size * .04, side * K.size * .36, rootX - K.size * .20, rootY + side * K.size * .04);
        wctx.closePath();
        wctx.fill();
      }
      wctx.strokeStyle = 'rgba(248,252,240,' + (vis * .38).toFixed(3) + ')'; wctx.lineWidth = .7;
      wctx.beginPath(); wctx.moveTo(K.size * .72, 0); wctx.lineTo(-K.size * .52, mid * .4); wctx.stroke();
      wctx.restore();
    }
    /* 乌篷船：随波起伏、摇橹缓行，鼠标划过推晃船身并加快摇橹 */
    for (var b = 0; b < boats.length; b++) {
      var B = boats[b];
      if (!reduced) {
        var bx = px + B.x, by = top + (B.y - bankY);
        if (ptrPVX || ptrPVY) {
          var bdx = mouseX - bx, bdy = mouseY - by;
          var br = 95 + 60 * B.scale, bd2 = bdx * bdx + bdy * bdy;
          if (bd2 < br * br) {
            var bu = 1 - Math.sqrt(bd2) / br;
            var bPush = clamp(ptrPVX * .0018, -4.5, 4.5) * bu * bu * (3 - 2 * bu);
            B.pushVel += bPush * 26;
            B.rockVel += bPush * .55;
            B.oarBoost = Math.min(2.4, B.oarBoost + Math.abs(bPush) * .7);
            if (B.rippleCd <= 0) { addRipple(bx, by + 10, .32); B.rippleCd = .28; }
          }
        }
        B.rippleCd = Math.max(0, B.rippleCd - dt);
        B.oarBoost *= Math.exp(-dt * 1.8);
        B.pushVel *= Math.exp(-dt * 2.2);
        B.rockVel += (-B.rock * 12 - B.rockVel * 3.4) * dt;
        B.rock = clamp(B.rock + B.rockVel * dt, -.09, .09);
        B.oarPh += (2.0 + B.oarBoost) * dt;
        B.x += B.dir * B.speed * dt + B.pushVel * dt;
        if (B.dir > 0 && B.x > ww * .92) B.x = -ww * .12;
        if (B.dir < 0 && B.x < -ww * .12) B.x = ww * .92;
      }
      drawBoat(wctx, { x: px + B.x, y: top + (B.y - bankY), scale: B.scale, dir: B.dir, ph: B.ph, oarPh: B.oarPh, rock: B.rock }, t, duskAmt);
    }
  }

  /* =========================================================
     5. 近景植物层：垂柳丝绦 + 荷叶荷花 + 岸边芦苇 + 一柄油纸伞
        借鉴阻尼弹簧花茎（wildflower-meadow）与水墨写意荷柳
     ========================================================= */
  var flCanvas = $('.jn-flora'), lctx = flCanvas.getContext('2d');
  var lw = 0, lh = 0, ldpr = 1, willows = [], lotus = [], reeds = [], umbrella = null;
  function bez3(p0, c1, c2, p1, t) {
    var m = 1 - t;
    return {
      x: m*m*m*p0.x + 3*m*m*t*c1.x + 3*m*t*t*c2.x + t*t*t*p1.x,
      y: m*m*m*p0.y + 3*m*m*t*c1.y + 3*m*t*t*c2.y + t*t*t*p1.y
    };
  }
  function buildFlora() {
    var rnd = mulberry32(8821), i;
    willows = [];
    /* 左右两株近景老柳：粗壮 S 形主干 + 树瘤皴皮 + 错落四股大主枝/二级枝 + 成簇垂丝
       根部深埋视口下缘之外，随滚动到底也不露树根收尾 */
    var trees = [
      { side: 1,  x: -.045, sc: 1.00 },
      { side: -1, x: 1.045, sc: .84 }
    ];
    var willowYOff = .12; /* 整体下移，使树干基部沉出视口底部 */
    for (var tr = 0; tr < trees.length; tr++) {
      var T = trees[tr], s = T.side, sc = T.sc;
      function pt(rx, ry) { return { x: T.x + s * rx * lw, y: (ry + willowYOff) * lh }; }
      var segs = [], strands = [], knots = [], moss = [];
      /* 苍劲主干：基部沉出视口外、S 形扭曲、向上收细至分叉点，绝非等细鱼竿 */
      var trunk = { p0: pt(-.012, 1.06), c1: pt(.050, .74), c2: pt(.002, .46), p1: pt(.062, .27),
                    w0: 46 * sc, w1: 15 * sc, depth: 0 };
      segs.push(trunk);
      /* 树瘤与苔斑位置（沿主干参数） */
      knots = [ { t:.30, r:5.6*sc, side:-1 }, { t:.54, r:4.6*sc, side:1 }, { t:.76, r:3.8*sc, side:-1 } ];
      for (var ms = 0; ms < 7; ms++) {
        var mt = .06 + ms * .085;
        var mp = bez3(trunk.p0, trunk.c1, trunk.c2, trunk.p1, mt);
        moss.push({ x: mp.x + s * (ms % 2 ? 5 : -6) * sc, y: mp.y, r: (2.2 + (ms % 3) * 1.1) * sc, a: .14 + (ms % 3) * .05 });
      }
      /* 四股错落大主枝：不同高度、不同走向，有平展、上扬、回折，绝非等距平行 */
      var majorSpec = [
        { t:.60, ex:.215, ey:.38, lift:.045, droop:.045, w:11.5 }, /* 低位右展、末端微垂 */
        { t:.78, ex:.295, ey:.15, lift:.075, droop:.085, w:15.0 }, /* 中位大幅右展、拱垂 */
        { t:.95, ex:.185, ey:.035,lift:.055, droop:.020, w:13.5 }, /* 高位右上扬起 */
        { t:1.00,ex:-.005,ey:.045,lift:.060, droop:.010, w:10.5 }  /* 顶梢回折向左上（近罗盘） */
      ];
      for (var b = 0; b < majorSpec.length; b++) {
        var sp = majorSpec[b], jit = (rnd() - .5) * .022;
        var bp = bez3(trunk.p0, trunk.c1, trunk.c2, trunk.p1, clamp(sp.t + jit, .1, 1));
        var ep = pt(sp.ex + (rnd() - .5) * .018, sp.ey);
        var dx = ep.x - bp.x, dy = ep.y - bp.y;
        var br = {
          p0: bp,
          c1: { x: bp.x + dx * .34, y: bp.y + dy * .30 - lh * sp.lift * sc },
          c2: { x: bp.x + dx * .72, y: bp.y + dy * .86 - lh * sp.lift * .55 * sc },
          p1: { x: ep.x, y: ep.y + lh * sp.droop * sc },
          w0: sp.w * sc, w1: 3.6 * sc, depth: 1
        };
        segs.push(br);
        /* 二级分枝：每股大枝分 2~3 根，走向错落、长短不一 */
        var nSub = 2 + (b % 2);
        for (var sb2 = 0; sb2 < nSub; sb2++) {
          var su = .42 + sb2 * .22 + (rnd() - .5) * .06;
          var sub0 = bez3(br.p0, br.c1, br.c2, br.p1, clamp(su, .2, .92));
          var sr = lw * (.055 + rnd() * .085) * sc;
          var up = (sb2 % 2 ? -1 : 1) * lh * (.015 + rnd() * .045) * sc;
          var sub = {
            p0: sub0,
            c1: { x: sub0.x + s * sr * .40, y: sub0.y + up * .8 },
            c2: { x: sub0.x + s * sr * .78, y: sub0.y + up * .4 },
            p1: { x: sub0.x + s * sr,        y: sub0.y + up * .2 + lh * (.02 + rnd() * .05) * sc },
            w0: (3.4 - sb2 * .4) * sc, w1: .9 * sc, depth: 2
          };
          segs.push(sub);
        }
      }
      /* 柳丝沿枝连续垂挂：由前段至梢端渐密，疏密有致、长短参差，杜绝光秃 */
      function addAlongBranch(G, step, minLen, maxLen, leafMin) {
        var stride = lowDensity ? step * 1.5 : step;
        for (var u = .14; u <= 1.001; u += stride) {
          var p = bez3(G.p0, G.c1, G.c2, G.p1, u);
          var rhythm = .5 + .5 * Math.sin(u * 12 + G.p0.x * .02);
          var cnt = (u > .66 || rhythm > .58) ? 2 : 1;
          for (var j = 0; j < cnt; j++) {
            strands.push({
              x: p.x + (rnd() - .5) * lw * .008 * sc,
              y: p.y + (rnd() - .5) * 5 * sc,
              len: lh * (minLen + rnd() * (maxLen - minLen)) * (.70 + u * .44) * sc,
              bend: 0, vel: 0, phase: rnd() * 6.283, freq: .46 + rnd() * .52,
              lean: s * (.01 + rnd() * .055),
              leafN: Math.max(1, Math.round((leafMin + Math.floor(rnd() * 6)) * (lowDensity ? .6 : 1))),
              dripPh: rnd() * 6.283
            });
          }
        }
      }
      for (var si = 0; si < segs.length; si++) {
        var G = segs[si];
        if (G.depth === 2) addAlongBranch(G, .10, .13, .32, 8);
        else if (G.depth === 1) addAlongBranch(G, .065, .16, .38, 9);
      }
      willows.push({ tree: T, segs: segs, strands: strands, knots: knots, moss: moss });
    }
    /* 荷叶与荷花：左右下角近景，圆盘带缺口、叶脉与滚动水珠 */
    lotus = [];
    var patches = [
      { x: .10, y: .93, n: 6 },
      { x: .89, y: .95, n: 5 }
    ];
    for (var p = 0; p < patches.length; p++) {
      var P = patches[p];
      for (i = 0; i < (lowDensity ? Math.round(P.n / 2) : P.n); i++) {
        var lx = (P.x + (rnd() - .5) * .18) * lw;
        var ly = (P.y + (rnd() - .5) * .10) * lh;
        lotus.push({
          x: lx, y: ly, r: (18 + rnd() * 22) * (lh / 900 + .45),
          rot: rnd() * 6.283, phase: rnd() * 6.283, freq: .7 + rnd() * .5,
          beadPh: rnd() * 6.283,
          flower: i < 2 && rnd() < .85,
          fcol: rnd() < .5 ? [242,176,188] : [250,224,226],
          fh: (20 + rnd() * 22) * (lh / 900 + .45),
          lean: (rnd() - .5) * .28
        });
      }
    }
    /* 岸边芦苇：左侧密丛移至荷叶右上方，右侧岸边保留；细长茎 + 芦花穗 */
    reeds = [];
    var reedGroups = [
      { n: 26, x0: .17, xr: .13, y0: .73, yr: .10, lean: 1 },   /* 左：荷叶右上方加密 */
      { n: 10, x0: .90, xr: .12, y0: .74, yr: .08, lean: -1 }   /* 右：岸边 */
    ];
    for (var rg = 0; rg < reedGroups.length; rg++) {
      var G = reedGroups[rg];
      for (i = 0; i < (lowDensity ? Math.round(G.n / 2) : G.n); i++) {
        reeds.push({
          x: (G.x0 + rnd() * G.xr) * lw,
          y: lh * (G.y0 + rnd() * G.yr),
          h: (36 + rnd() * 52) * (lh / 900 + .4),
          lean: G.lean * (.12 + rnd() * .24),
          phase: rnd() * 6.283, freq: .7 + rnd() * .6
        });
      }
    }
    /* 一柄油纸伞：定位在「江南」标题中「江」字的左上角附近，缓转微倾、伞沿滴水 */
    var titleEl = $('.lf-hero__title'), tr = titleEl ? titleEl.getBoundingClientRect() : null;
    var fs = titleEl ? parseFloat(getComputedStyle(titleEl).fontSize) : 120;
    var ur = 26 * (lw / 1440 + .50);
    var ux, uy;
    if (tr && tr.width > 0) {
      /* 「江」为标题首字：左缘 = tr.left + text-indent(.16em)，顶缘 ≈ tr.top + .12*height */
      var jiangLeft = tr.left + fs * .16;
      var jiangTop = tr.top + tr.height * .12;
      ux = jiangLeft + ur * 1.15 - 10;  /* 伞右缘贴近「江」字三点水左缘，再左移 10px */
      uy = jiangTop + ur * .35 - 50;    /* 伞面靠近「江」字左上角，再上移 50px */
    } else {
      ux = lw * .40 - 10; uy = lh * .44 - 50;
    }
    umbrella = {
      x: ux, y: uy, r: ur,
      ph: rnd() * 6.283, dripPh: rnd() * 6.283,
      tilt: -.18 - Math.PI / 12  /* 逆时针 30° 后顺时针回调 15°，净逆时针 15° */
    };
  }
  function sizeFlora() {
    lw = window.innerWidth; lh = window.innerHeight;
    ldpr = Math.min(window.devicePixelRatio || 1, dprCap);
    flCanvas.width = lw * ldpr; flCanvas.height = lh * ldpr;
    lctx.setTransform(ldpr, 0, 0, ldpr, 0, 0);
    buildFlora();
  }
  function drawUmbrella(ctx, U, t, gust, sp) {
    var py = -sp * lh * .20;
    var px = -(ptx * 3 * lw * .006);
    var sway = Math.sin(t * .85 + U.ph) * .06 + gust * .08;
    var spin = Math.sin(t * .32 + U.ph) * .22;
    ctx.save();
    ctx.translate(px + U.x, py + U.y + Math.sin(t * 1.2 + U.ph) * 2);
    ctx.rotate(U.tilt + sway);
    /* 伞柄与撑伞人影：青布长衫 + 发髻，立于青石岸 */
    ctx.strokeStyle = 'rgba(96,74,56,.90)'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, -U.r * .35); ctx.lineTo(0, U.r * .82); ctx.stroke();
    ctx.fillStyle = 'rgba(56,72,74,.86)';
    ctx.beginPath(); ctx.arc(0, U.r * .42, U.r * .10, 0, 6.283); ctx.fill();
    ctx.beginPath(); ctx.arc(0, U.r * .32, U.r * .055, 0, 6.283); ctx.fill();
    var robe = ctx.createLinearGradient(-U.r * .16, 0, U.r * .16, 0);
    robe.addColorStop(0, 'rgba(66,86,86,.88)');
    robe.addColorStop(.55, 'rgba(48,66,68,.90)');
    robe.addColorStop(1, 'rgba(38,54,58,.90)');
    ctx.fillStyle = robe;
    ctx.beginPath();
    ctx.moveTo(-U.r * .09, U.r * .52);
    ctx.lineTo(U.r * .09, U.r * .52);
    ctx.lineTo(U.r * .16, U.r * 1.02);
    ctx.lineTo(-U.r * .16, U.r * 1.02);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(28,42,46,.36)'; ctx.lineWidth = .7;
    ctx.beginPath(); ctx.moveTo(-U.r * .02, U.r * .56); ctx.lineTo(-U.r * .04, U.r * 1.00); ctx.stroke();
    /* 伞面：朱砂桐油纸，径向明暗 + 分瓣深浅 + 伞顶受光晕 */
    var R = U.r, cy = -R * .12;
    for (var s = 0; s < 10; s++) {
      var a0 = Math.PI + spin + s / 10 * Math.PI;
      var a1 = Math.PI + spin + (s + 1) / 10 * Math.PI;
      var shade = s % 2 ? 1 : .86;
      var sg = ctx.createRadialGradient(0, cy, R * .08, 0, cy, R);
      sg.addColorStop(0, 'rgba(' + Math.round(206 * shade) + ',' + Math.round(88 * shade) + ',' + Math.round(66 * shade) + ',.96)');
      sg.addColorStop(.6, 'rgba(' + Math.round(178 * shade) + ',' + Math.round(62 * shade) + ',' + Math.round(48 * shade) + ',.95)');
      sg.addColorStop(1, 'rgba(' + Math.round(144 * shade) + ',' + Math.round(46 * shade) + ',' + Math.round(38 * shade) + ',.95)');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.moveTo(0, cy);
      ctx.arc(0, cy, R, a0, a1); ctx.closePath(); ctx.fill();
    }
    /* 伞骨、伞顶竹钮与浅色包边 */
    ctx.strokeStyle = 'rgba(96,42,34,.46)'; ctx.lineWidth = .8;
    for (var b = 0; b <= 10; b++) {
      var ab = Math.PI + spin + b / 10 * Math.PI;
      ctx.beginPath(); ctx.moveTo(0, cy);
      ctx.lineTo(Math.cos(ab) * R, cy + Math.sin(ab) * R); ctx.stroke();
      ctx.fillStyle = 'rgba(96,42,34,.62)';
      ctx.beginPath(); ctx.arc(Math.cos(ab) * R, cy + Math.sin(ab) * R, .9, 0, 6.283); ctx.fill();
    }
    ctx.fillStyle = 'rgba(72,58,46,.94)';
    ctx.beginPath(); ctx.arc(0, cy - 1, 2.4, 0, 6.283); ctx.fill();
    ctx.strokeStyle = 'rgba(252,242,226,.68)'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.arc(0, cy, R, Math.PI + spin, Math.PI * 2 + spin); ctx.stroke();
    /* 伞沿垂须（滴水）：起点贴合伞沿，抵消伞身倾角，始终受重力竖直向下 */
    if (!reduced && rainAmt > .35) {
      for (var d = 0; d < 3; d++) {
        var ph = (t * (.7 + d * .17) + U.dripPh + d * .5) % 1.4;
        if (ph < 1) {
          var ad = Math.PI + spin + (.18 + d * .28) * Math.PI;
          var dx = Math.cos(ad) * R, dy0 = -R * .12 + Math.sin(ad) * R;
          ctx.save();
          ctx.translate(dx, dy0);
          ctx.rotate(-(U.tilt + sway));  /* 抵消伞倾角与摆动，垂落方向保持竖直向下 */
          ctx.fillStyle = 'rgba(230,240,240,' + (rainAmt * .6 * (1 - ph * .45)).toFixed(3) + ')';
          ctx.beginPath(); ctx.ellipse(0, ph * ph * R * 1.1, .9, 2.2, 0, 0, 6.283); ctx.fill();
          ctx.restore();
        }
      }
    }
    ctx.restore();
  }
  function drawLotus(ctx, O, t, gust, sp) {
    var py = -sp * lh * .34;
    var px = -(ptx * 4 * lw * .006);
    var sway = Math.sin(t * O.freq + O.phase) * (.04 + gust * .10) + O.lean;
    ctx.save(); ctx.translate(px + O.x, py + O.y);
    /* 荷叶：先压扁做水面透视，再在压扁系内旋转，保证始终平铺如盘；
       波浪裙边 + 浅 V 缺口 + 放射叶脉 + 叶脐 + 滚动水珠 */
    ctx.save(); ctx.scale(1, .44); ctx.rotate(O.rot + sway * .25);
    var gap = .22;
    var lg = ctx.createRadialGradient(-O.r * .22, -O.r * .22, O.r * .06, 0, 0, O.r);
    lg.addColorStop(0, 'rgba(142,180,142,.94)');
    lg.addColorStop(.55, 'rgba(96,148,114,.95)');
    lg.addColorStop(1, 'rgba(58,110,88,.96)');
    ctx.fillStyle = lg;
    ctx.beginPath(); ctx.moveTo(0, 0);
    var segs = 32;
    for (var e = 0; e <= segs; e++) {
      var ang = gap + e / segs * (6.283 - 2 * gap);
      var rr = O.r * (1 + Math.sin(ang * 7 + O.phase) * .028 + Math.cos(ang * 11) * .014);
      ctx.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
    }
    ctx.closePath(); ctx.fill();
    /* 叶缘微卷亮边 */
    ctx.strokeStyle = 'rgba(178,210,170,.40)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (var e2 = 0; e2 <= segs; e2++) {
      var ang2 = gap + e2 / segs * (6.283 - 2 * gap);
      var rr2 = O.r * (1 + Math.sin(ang2 * 7 + O.phase) * .028);
      if (e2 === 0) ctx.moveTo(Math.cos(ang2) * rr2, Math.sin(ang2) * rr2);
      else ctx.lineTo(Math.cos(ang2) * rr2, Math.sin(ang2) * rr2);
    }
    ctx.stroke();
    /* 放射叶脉：从叶脐出发，末端渐细 */
    ctx.strokeStyle = 'rgba(196,222,184,.34)'; ctx.lineWidth = .8;
    for (var v = 0; v < 13; v++) {
      var av = gap + .12 + v / 13 * (6.283 - 2 * gap - .24);
      ctx.beginPath(); ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(Math.cos(av) * O.r * .48, Math.sin(av) * O.r * .48,
                           Math.cos(av) * O.r * .90, Math.sin(av) * O.r * .90);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(206,228,192,.55)';
    ctx.beginPath(); ctx.arc(0, 0, O.r * .07, 0, 6.283); ctx.fill();
    /* 叶面滚动水珠：带高光与淡影，随叶面微倾缓缓移动 */
    var bead = Math.sin(t * .7 + O.beadPh) * O.r * .40;
    ctx.fillStyle = 'rgba(28,72,58,.22)';
    ctx.beginPath(); ctx.ellipse(bead + 1, -O.r * .20 + 1.4, 3.2, 2.4, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = 'rgba(238,250,246,.86)';
    ctx.beginPath(); ctx.ellipse(bead, -O.r * .20, 2.8, 2.0, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.92)';
    ctx.beginPath(); ctx.arc(bead - .8, -O.r * .20 - .6, .7, 0, 6.283); ctx.fill();
    ctx.restore();
    /* 荷花：细茎 + 三层尖头花瓣（瓣尖粉深、瓣基近白）+ 金黄花蕊 */
    if (O.flower) {
      var fx = Math.sin(sway) * O.fh, fy = -Math.cos(sway) * O.fh;
      ctx.strokeStyle = 'rgba(74,124,96,.85)'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(fx * .3, fy * .5, fx, fy); ctx.stroke();
      var open = .84 + .16 * Math.sin(t * .6 + O.phase);
      ctx.save(); ctx.translate(fx, fy); ctx.rotate(sway * .45);
      var fcol = O.fcol;
      for (var l = 0; l < 3; l++) {
        var pn = l === 0 ? 7 : (l === 1 ? 6 : 5);
        var pr = O.r * (.50 - l * .11) * open;
        for (var q = 0; q < pn; q++) {
          ctx.save(); ctx.rotate(q / pn * 6.283 + l * .52);
          var pg = ctx.createLinearGradient(0, -pr * .05, 0, -pr * 1.15);
          pg.addColorStop(0, 'rgba(255,248,246,.96)');
          pg.addColorStop(.55, 'rgba(' + fcol.join(',') + ',.92)');
          pg.addColorStop(1, 'rgba(' + mixRgb(fcol, [206,108,138], .45).join(',') + ',.94)');
          ctx.fillStyle = pg;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.bezierCurveTo(-pr * .42, -pr * .34, -pr * .30, -pr * .86, 0, -pr * 1.12);
          ctx.bezierCurveTo(pr * .30, -pr * .86, pr * .42, -pr * .34, 0, 0);
          ctx.closePath(); ctx.fill();
          ctx.strokeStyle = 'rgba(255,250,246,.42)'; ctx.lineWidth = .5;
          ctx.beginPath(); ctx.moveTo(0, -pr * .12); ctx.lineTo(0, -pr * 1.02); ctx.stroke();
          ctx.restore();
        }
      }
      ctx.fillStyle = 'rgba(232,192,96,.96)';
      ctx.beginPath(); ctx.arc(0, 0, O.r * .12, 0, 6.283); ctx.fill();
      for (var st2 = 0; st2 < 8; st2++) {
        var sa = st2 / 8 * 6.283;
        ctx.fillStyle = 'rgba(250,224,140,.92)';
        ctx.beginPath(); ctx.arc(Math.cos(sa) * O.r * .10, Math.sin(sa) * O.r * .10, .9, 0, 6.283); ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }
  /* 实体渐细枝干：沿三次贝塞尔采样两侧轮廓，含树皮明暗、纵皴与短裂 */
  function drawTaperedBranch(ctx, br, barkCol, seed) {
    var steps = 24, left = [], right = [], pts = [];
    for (var i = 0; i <= steps; i++) {
      var t = i / steps;
      var p = bez3(br.p0, br.c1, br.c2, br.p1, t);
      var pa = bez3(br.p0, br.c1, br.c2, br.p1, Math.max(0, t - .008));
      var pb = bez3(br.p0, br.c1, br.c2, br.p1, Math.min(1, t + .008));
      var dx = pb.x - pa.x, dy = pb.y - pa.y, dl = Math.hypot(dx, dy) || 1;
      var nx = -dy / dl, ny = dx / dl;
      /* 主干基部略膨大 + 沿干轻微起伏，去除机械等宽感 */
      var flare = 1 + .28 * Math.exp(-t * 9);
      var w = (br.w0 + (br.w1 - br.w0) * t) * flare;
      w *= (1 + .07 * Math.sin(t * 19 + seed) + .035 * Math.sin(t * 41 + seed * 2));
      var hw = Math.max(.45, w * .5);
      left.push({ x: p.x + nx * hw, y: p.y + ny * hw });
      right.push({ x: p.x - nx * hw, y: p.y - ny * hw });
      pts.push({ x: p.x, y: p.y, nx: nx, ny: ny, hw: hw });
    }
    ctx.beginPath();
    ctx.moveTo(left[0].x, left[0].y);
    for (i = 1; i <= steps; i++) ctx.lineTo(left[i].x, left[i].y);
    for (i = steps; i >= 0; i--) ctx.lineTo(right[i].x, right[i].y);
    ctx.closePath();
    /* 横向明暗：受天光一侧偏亮、背光一侧深，塑造圆柱体积 */
    var g = ctx.createLinearGradient(br.p0.x - br.w0 * .7, br.p0.y, br.p0.x + br.w0 * .7, br.p0.y);
    g.addColorStop(0, barkCol[0]); g.addColorStop(.34, barkCol[1]);
    g.addColorStop(.72, barkCol[2]); g.addColorStop(1, barkCol[0]);
    ctx.fillStyle = g; ctx.fill();
    if (br.w0 > 3) {
      /* 树皮纵向皴纹：粗细不一、断续起伏 */
      var cr = mulberry32(seed * 91 + 7);
      var nFurrow = br.w0 > 10 ? 5 : 3;
      for (var k = 0; k < nFurrow; k++) {
        var off = (k / (nFurrow - 1) - .5) * 1.35 + (cr() - .5) * .12;
        ctx.strokeStyle = 'rgba(32,28,22,' + (.18 + cr() * .18).toFixed(2) + ')';
        ctx.lineWidth = .55 + cr() * .75;
        ctx.beginPath();
        for (i = 0; i <= steps; i++) {
          var q = pts[i];
          var wobble = Math.sin(i * .55 + k * 2 + seed) * .06;
          var bx = q.x + q.nx * q.hw * (off + wobble), by = q.y + q.ny * q.hw * (off + wobble);
          if (i === 0) ctx.moveTo(bx, by); else ctx.lineTo(bx, by);
        }
        ctx.stroke();
      }
      /* 横向树皮短裂与鳞片 */
      ctx.strokeStyle = 'rgba(28,24,20,.24)'; ctx.lineWidth = .55;
      for (var c = 0; c < 12; c++) {
        var ii = 2 + Math.floor(cr() * (steps - 4));
        var q2 = pts[ii], of2 = (cr() - .5) * 1.1;
        var cx = q2.x + q2.nx * q2.hw * of2, cy = q2.y + q2.ny * q2.hw * of2;
        ctx.beginPath();
        ctx.moveTo(cx - q2.nx * q2.hw * .26, cy - q2.ny * q2.hw * .26);
        ctx.quadraticCurveTo(cx + q2.ny * 1.2, cy - q2.nx * 1.2,
                             cx + q2.nx * q2.hw * .26, cy + q2.ny * q2.hw * .26);
        ctx.stroke();
      }
      /* 受光侧高光丝 */
      if (br.w0 > 9) {
        ctx.strokeStyle = 'rgba(206,200,178,.24)'; ctx.lineWidth = 1.1;
        ctx.beginPath();
        for (i = 0; i <= steps; i++) {
          var qh = pts[i], hx = qh.x + qh.nx * qh.hw * .62, hy = qh.y + qh.ny * qh.hw * .62;
          if (i === 0) ctx.moveTo(hx, hy); else ctx.lineTo(hx, hy);
        }
        ctx.stroke();
      }
    }
  }
  function drawFlora(t, dt, gust, sp) {
    lctx.clearRect(0, 0, lw, lh);
    var py = -sp * lh * .05, px = -(ptx * 3 * lw * .006);
    /* 荷叶荷花：先铺于水面，处于近景垂柳下方，被柳丝枝干自然遮掩 */
    for (var o = 0; o < lotus.length; o++) drawLotus(lctx, lotus[o], t, gust, sp);
    /* 岸边芦苇：同处垂柳下层，被柳丝自然遮掩 */
    lctx.save(); lctx.translate(px, py);
    for (var rd = 0; rd < reeds.length; rd++) {
      var D = reeds[rd];
      var bend = Math.sin(t * D.freq + D.phase) * (.08 + gust * .18) + gust * .16 + D.lean;
      var rtx = D.x + Math.sin(bend) * D.h, rty = D.y - Math.cos(bend) * D.h;
      lctx.strokeStyle = 'rgba(104,140,106,.72)'; lctx.lineWidth = 1.3; lctx.lineCap = 'round';
      lctx.beginPath(); lctx.moveTo(D.x, D.y);
      lctx.quadraticCurveTo(D.x + Math.sin(bend) * D.h * .4, D.y - D.h * .56, rtx, rty);
      lctx.stroke();
      lctx.fillStyle = 'rgba(196,178,142,.76)';
      lctx.beginPath(); lctx.ellipse(rtx, rty - 3, 2.2, 7, bend * .6, 0, 6.283); lctx.fill();
    }
    lctx.restore();
    /* 垂柳：粗壮主干 + 树瘤苔痕 + 层级分枝 + 成簇阻尼柳丝 + 叶尖坠珠 */
    for (var tr = 0; tr < willows.length; tr++) {
      var W = willows[tr], T = W.tree;
      lctx.save(); lctx.translate(px, py);
      var barkCol = ['rgba(66,60,48,.90)', 'rgba(116,108,86,.82)', 'rgba(78,74,58,.90)'];
      /* 由粗到细绘制层级枝干（主干 depth0、大枝 depth1、细枝 depth2） */
      var order = [0, 1, 2];
      for (var od = 0; od < order.length; od++) {
        for (var sg = 0; sg < W.segs.length; sg++) {
          var G = W.segs[sg];
          if (G.depth === order[od]) drawTaperedBranch(lctx, G, barkCol, tr * 30 + sg + 3);
        }
      }
      /* 树瘤：暗心 + 亮边，凸出树皮质感 */
      for (var kn = 0; kn < W.knots.length; kn++) {
        var K = W.knots[kn];
        var kp = bez3(W.segs[0].p0, W.segs[0].c1, W.segs[0].c2, W.segs[0].p1, K.t);
        var kx = kp.x + T.side * K.side * W.segs[0].w0 * .26;
        lctx.fillStyle = 'rgba(46,40,32,.72)';
        lctx.beginPath(); lctx.ellipse(kx, kp.y, K.r * .8, K.r * 1.25, T.side * .2, 0, 6.283); lctx.fill();
        lctx.strokeStyle = 'rgba(178,170,144,.34)'; lctx.lineWidth = .9;
        lctx.beginPath(); lctx.ellipse(kx - T.side * .8, kp.y - .5, K.r * .8, K.r * 1.25, T.side * .2, 0, 6.283); lctx.stroke();
      }
      /* 苔斑：主干阴面淡青绿点簇 */
      for (var mc = 0; mc < W.moss.length; mc++) {
        var M = W.moss[mc];
        lctx.fillStyle = 'rgba(104,132,96,' + M.a.toFixed(2) + ')';
        lctx.beginPath();
        lctx.ellipse(M.x, M.y, M.r * .9, M.r * 1.5, .35, 0, 6.283);
        lctx.fill();
        lctx.beginPath();
        lctx.ellipse(M.x + T.side * M.r * .7, M.y + M.r * .8, M.r * .65, M.r, .2, 0, 6.283);
        lctx.fill();
      }
      /* 批量绘制：柳丝一次 stroke、柳叶按深浅两段各一次 fill，避免上千次 draw call */
      var strandPath = new Path2D();
      var leafDarkNear = new Path2D(), leafDarkFar = new Path2D();
      var leafLitNear = new Path2D(), leafLitFar = new Path2D();
      var dripPath = new Path2D();
      for (var i = 0; i < W.strands.length; i++) {
        var S = W.strands[i];
        var target = Math.sin(t * S.freq + S.phase) * (.04 + gust * .10) + gust * .07 + S.lean;
        /* 鼠标划过柳丝：按到丝段中点的距离施加拨动冲量，欠阻尼回弹 */
        if (dt > 0 && ptrPVX) {
          var sdx = mouseX - (S.x + Math.sin(S.bend) * S.len * .5 + px);
          var sdy = mouseY - (S.y + S.len * .5 + py);
          var sr = 34 + S.len * .16, sd2 = sdx * sdx + sdy * sdy;
          if (sd2 < sr * sr) {
            var su = 1 - Math.sqrt(sd2) / sr;
            var sFall = su * su * (3 - 2 * su);
            var sPush = clamp(ptrPVX * .0012, -4, 4) * sFall * (.8 + S.len / lh * .4);
            S.bend = clamp(S.bend + sPush * .035, -.75, .75);
            S.vel += sPush * 2.4;
          }
        }
        var sAcc = (target - S.bend) * 9 - S.vel * 3.0;
        S.vel += sAcc * dt;
        S.bend = clamp(S.bend + S.vel * dt, -.75, .75);
        var tx = S.x + Math.sin(S.bend) * S.len, ty = S.y + Math.cos(S.bend) * S.len;
        var midX = S.x + Math.sin(S.bend) * S.len * .32;
        var midY = S.y + S.len * .50;
        strandPath.moveTo(S.x, S.y);
        strandPath.quadraticCurveTo(midX, midY, tx, ty);
        /* 细长柳叶：手算旋转、按明暗与远近分桶，沿丝错落、角度随摆幅变化 */
        for (var lf = 1; lf <= S.leafN; lf++) {
          var u = (lf + (lf % 3) * .12) / (S.leafN + 1.1);
          var lx = S.x * (1 - u) * (1 - u) + 2 * midX * (1 - u) * u + tx * u * u;
          var ly = S.y * (1 - u) * (1 - u) + 2 * midY * (1 - u) * u + ty * u * u;
          var side = lf % 2 ? 1 : -1;
          var lLen = (7.0 + (lf % 3) * 1.2) * (1 - u * .24);
          var ang = side * (.48 + Math.sin(S.bend) * .5) + S.bend * .35;
          var ca = Math.cos(ang), sa = Math.sin(ang);
          var lp = (lf % 3 === 0) ? (u < .5 ? leafLitNear : leafLitFar)
                                  : (u < .5 ? leafDarkNear : leafDarkFar);
          lp.moveTo(lx, ly);
          lp.quadraticCurveTo(lx + side * 2.1 * ca - lLen * .45 * sa, ly + side * 2.1 * sa + lLen * .45 * ca,
                              lx + side * .5 * ca - lLen * sa, ly + side * .5 * sa + lLen * ca);
          lp.quadraticCurveTo(lx - side * 1.5 * ca - lLen * .45 * sa, ly - side * 1.5 * sa + lLen * .45 * ca,
                              lx, ly);
        }
        /* 叶尖坠珠：累积到单一路径 */
        if (!reduced && rainAmt > .4 && (i % 3 === 0)) {
          var dp = (t * .65 + S.dripPh) % 1.5;
          if (dp < 1) {
            var dy = ty + dp * dp * 24;
            dripPath.moveTo(tx + .8, dy);
            dripPath.ellipse(tx, dy, .8, 2.1, 0, 0, 6.283);
          }
        }
      }
      lctx.strokeStyle = 'rgba(116,136,104,.52)'; lctx.lineWidth = .85;
      lctx.stroke(strandPath);
      lctx.fillStyle = 'rgba(74,126,90,.70)'; lctx.fill(leafDarkNear);
      lctx.fillStyle = 'rgba(74,126,90,.56)'; lctx.fill(leafDarkFar);
      lctx.fillStyle = 'rgba(134,172,124,.64)'; lctx.fill(leafLitNear);
      lctx.fillStyle = 'rgba(134,172,124,.48)'; lctx.fill(leafLitFar);
      if (!reduced && rainAmt > .4) {
        lctx.fillStyle = 'rgba(232,244,242,' + (rainAmt * .42).toFixed(3) + ')';
        lctx.fill(dripPath);
      }
      lctx.restore();
    }
    /* 油纸伞 */
    drawUmbrella(lctx, umbrella, t, gust, sp);
  }
  /* =========================================================
     6. 飞鸟置顶层：白鹭掠水 + 飞燕剪尾（振翅—滑翔包络，掠水点起涟漪）
     ========================================================= */
  var biCanvas = (desktop ? document.querySelector('.jn-birds--desktop') : null) || $('.jn-birds'), bctx = biCanvas.getContext('2d');
  var bw = 0, bh = 0, bdpr = 1, birds = [];
  function buildBirds() {
    var rnd = mulberry32(4171);
    birds = [];
    var nBird = lowDensity ? 2 : 3;
    for (var i = 0; i < nBird; i++) birds.push({
      kind: 'egret',
      x: rnd() * bw, y: bh * (.44 + rnd() * .26),
      size: 20 + rnd() * 10,
      dir: i % 2 ? -1 : 1,
      speed: 22 + rnd() * 16,
      flap: 1.2 + rnd() * .6, ph: rnd() * 6.283,
      glideFreq: .26 + rnd() * .18, glidePh: rnd() * 6.283,
      bobPh: rnd() * 6.283, dipCd: 0
    });
    for (var j = 0; j < nBird; j++) birds.push({
      kind: 'swallow',
      x: rnd() * bw, y: bh * (.22 + rnd() * .24),
      size: 8 + rnd() * 3,
      dir: j % 2 ? -1 : 1,
      speed: 44 + rnd() * 26,
      flap: 4.2 + rnd() * 1.4, ph: rnd() * 6.283,
      glideFreq: .55 + rnd() * .3, glidePh: rnd() * 6.283,
      bobPh: rnd() * 6.283, dipCd: 0
    });
  }
  function sizeBirds() {
    bw = window.innerWidth; bh = window.innerHeight;
    bdpr = Math.min(window.devicePixelRatio || 1, dprCap);
    biCanvas.width = bw * bdpr; biCanvas.height = bh * bdpr;
    bctx.setTransform(bdpr, 0, 0, bdpr, 0, 0);
    measureDesktopAnchors();
    buildBirds();
    buildPerchedSwallows();
  }
  function drawBirds(t, dt, sp) {
    bctx.clearRect(0, 0, bw, bh);
    var waterY = bankY - sp * bh * .18;
    bctx.save(); bctx.translate(0, -sp * bh * .10);
    for (var i = 0; i < birds.length; i++) {
      var B = birds[i], S = B.size;
      var glide = ss(.15, .75, Math.sin(t * B.glideFreq + B.glidePh));
      var beat = Math.abs(Math.sin(t * B.flap + B.ph));
      var wing = lerp(.25 + .75 * beat, .82 + .05 * Math.sin(t * B.flap * .5), glide);
      if (!reduced) {
        B.x += B.dir * B.speed * (1 - glide * .30) * dt;
        B.y += Math.sin(t * 1.1 + B.bobPh) * 7 * dt;
        if (B.dir > 0 && B.x > bw + 40) { B.x = -40; B.y = bh * (.30 + Math.random() * .38); }
        if (B.dir < 0 && B.x < -40) { B.x = bw + 40; B.y = bh * (.30 + Math.random() * .38); }
        B.y = clamp(B.y, bh * .16, bh * .74);
      }
      /* 白鹭掠近水面时点起一圈涟漪 */
      if (B.kind === 'egret' && B.dipCd <= 0 && Math.abs(B.y - waterY) < S * 1.1 && !reduced) {
        addRipple(B.x, waterY + Math.random() * 12, 1.1);
        B.dipCd = 3 + Math.random() * 4;
      }
      if (B.dipCd > 0) B.dipCd -= dt;
      bctx.save();
      bctx.translate(B.x, B.y + Math.sin(t * 1.5 + B.bobPh) * 2);
      bctx.scale(B.dir, 1);
      var a = B.kind === 'egret' ? (.76 + duskAmt * .04) : .68;
      if (B.kind === 'egret') {
        /* 白鹭飞行：颈收成紧凑 S 形贴肩（非天鹅式长伸颈）、尖长喙、宽圆双翼带羽指、长腿直拖 */
        /* 长腿后拖：明显长于尾，双足并拢 */
        bctx.strokeStyle = 'rgba(228,232,224,' + (a * .92).toFixed(3) + ')';
        bctx.lineWidth = Math.max(.8, S * .045); bctx.lineCap = 'round';
        bctx.beginPath();
        bctx.moveTo(-S * .44, S * .04); bctx.lineTo(-S * 1.48, S * .14);
        bctx.moveTo(-S * .44, S * .06); bctx.lineTo(-S * 1.44, S * .18);
        bctx.stroke();
        /* 身体：修长纺锤形，尾羽略收 */
        bctx.fillStyle = 'rgba(250,250,244,' + a.toFixed(3) + ')';
        bctx.beginPath(); bctx.ellipse(0, 0, S * .52, S * .17, -.06, 0, 6.283); bctx.fill();
        bctx.beginPath();
        bctx.moveTo(-S * .44, -S * .05); bctx.lineTo(-S * .70, -S * .02);
        bctx.lineTo(-S * .44, S * .07); bctx.closePath(); bctx.fill();
        /* 收拢的 S 形颈：由肩向前上方折回，头贴肩、不拉长 */
        bctx.strokeStyle = 'rgba(250,250,244,' + a.toFixed(3) + ')';
        bctx.lineWidth = Math.max(1.4, S * .12); bctx.lineCap = 'round';
        bctx.beginPath();
        bctx.moveTo(S * .36, -S * .02);
        bctx.bezierCurveTo(S * .60, -S * .26, S * .78, -S * .26, S * .74, -S * .12);
        bctx.stroke();
        /* 头部与尖长黄喙（前指、细尖） */
        bctx.beginPath(); bctx.ellipse(S * .76, -S * .14, S * .13, S * .085, -.1, 0, 6.283); bctx.fill();
        bctx.fillStyle = 'rgba(224,184,84,' + (a * .96).toFixed(3) + ')';
        bctx.beginPath();
        bctx.moveTo(S * .86, -S * .14); bctx.lineTo(S * 1.24, -S * .08);
        bctx.lineTo(S * .86, -S * .09); bctx.closePath(); bctx.fill();
        /* 远侧翼（下扑）与近侧翼（上扬）：翼根锚定在身体前中部肩位、翼面饱满、翼尖不过度后拖 */
        for (var side = -1; side <= 1; side += 2) {
          var lift = side < 0 ? (.22 + .90 * wing) : -.16 - .50 * wing;
          var wx = S * .18, wy = -S * .04 + (side < 0 ? 0 : S * .04);
          bctx.fillStyle = 'rgba(248,248,242,' + (a * (side < 0 ? .98 : .72)).toFixed(3) + ')';
          bctx.beginPath();
          bctx.moveTo(wx, wy);
          /* 翼前缘：由肩向前上方鼓起，翼尖略后展但不过度后拖 */
          bctx.bezierCurveTo(wx + S * .16, wy - S * .58 * lift,
                             wx - S * .12, wy - S * 1.02 * lift,
                             wx - S * .50, wy - S * .94 * lift);
          /* 翼尖羽指，参差展开 */
          bctx.lineTo(wx - S * .68, wy - S * .90 * lift - S * .08);
          bctx.lineTo(wx - S * .54, wy - S * .82 * lift);
          bctx.lineTo(wx - S * .70, wy - S * .74 * lift + S * .01);
          bctx.lineTo(wx - S * .52, wy - S * .66 * lift);
          bctx.lineTo(wx - S * .62, wy - S * .58 * lift + S * .05);
          /* 翼后缘：柔和收回肩部 */
          bctx.quadraticCurveTo(wx - S * .22, wy - S * .06 * lift, wx - S * .04, wy + S * .05);
          bctx.closePath(); bctx.fill();
          bctx.strokeStyle = 'rgba(120,136,136,' + (a * (side < 0 ? .26 : .14)).toFixed(3) + ')';
          bctx.lineWidth = .6;
          bctx.beginPath(); bctx.moveTo(wx - S * .02, wy);
          bctx.lineTo(wx - S * .50, wy - S * .92 * lift); bctx.stroke();
        }
      } else {
        /* 飞燕：深色剪影 + 剪刀尾 */
        bctx.fillStyle = 'rgba(52,68,72,' + a.toFixed(3) + ')';
        bctx.beginPath(); bctx.ellipse(0, 0, S * .52, S * .18, 0, 0, 6.283); bctx.fill();
        bctx.beginPath();
        bctx.moveTo(-S * .42, 0); bctx.lineTo(-S * 1.05, -S * .28); bctx.lineTo(-S * .78, 0);
        bctx.lineTo(-S * 1.05, S * .28); bctx.closePath(); bctx.fill();
        for (var s2 = -1; s2 <= 1; s2 += 2) {
          bctx.fillStyle = 'rgba(46,62,66,' + (a * (s2 < 0 ? .95 : .78)).toFixed(3) + ')';
          bctx.beginPath();
          bctx.moveTo(0, -S * .04);
          bctx.quadraticCurveTo(-S * .10, -S * .85 * wing, -S * 1.10, -S * .42 * wing);
          bctx.quadraticCurveTo(-S * .55, -S * .06 * wing, 0, S * .06);
          bctx.closePath(); bctx.fill();
        }
      }
      bctx.restore();
    }
    bctx.restore();
  }

  /* =========================================================
     6b. 停栖燕群：6~12 只家燕自远处陆续飞来，随机停落柳枝 /
         「江」上横 /「南」横笔画；指针靠近受惊急飞，片刻后飞回另择栖处
         飞行用镰刀翼+剪刀尾+栗喉白腹，停栖以脚爪贴合枝/笔画并带张望抖尾微动
         ========================================================= */
  var swallows = [], mouseX = -9999, mouseY = -9999;
  /* 标题「江」「南」横笔画真实坐标：Range 取单字精确字位 + 离屏像素扫描检测横画，
     使燕子脚爪落在黑色笔画上。字形带仅在 font/lineHeight 变化时重建，
     屏幕位置缓存仅在 scroll/resize/fonts.ready 时刷新，逐帧直接复用 */
  var glyphCache = null, glyphLayout = null;
  function measureHeroGlyph() {
    var el = $('.lf-hero__title');
    if (!el) { glyphLayout = null; return; }
    var cs = getComputedStyle(el);
    var fs = parseFloat(cs.fontSize) || 120;
    var font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    var node = el.firstChild;
    if (!node || node.nodeType !== 3 || node.nodeValue.length < 2) { glyphLayout = null; return; }
    if (!glyphCache || glyphCache.font !== font || glyphCache.lh !== cs.lineHeight) {
      var c = document.createElement('canvas');
      c.width = Math.ceil(fs * 1.6); c.height = Math.ceil(fs * 1.6);
      var g = c.getContext('2d');
      g.font = font; g.textBaseline = 'alphabetic'; g.fillStyle = '#000';
      var W = c.width, H = c.height, xoff = fs * .15, base = fs * 1.2;
      function detect(ch) {
        g.clearRect(0, 0, W, H); g.fillText(ch, xoff, base);
        var d = g.getImageData(0, 0, W, H).data, rows = [];
        for (var y = 0; y < H; y++) {
          var best = 0, bs = 0, be = 0, cur = 0, cs0 = 0;
          for (var x = 0; x < W; x++) {
            var a = d[(y * W + x) * 4 + 3];
            if (a > 90) { if (!cur) cs0 = x; cur++; if (cur > best) { best = cur; bs = cs0; be = x; } }
            else cur = 0;
          }
          if (best > fs * .24) rows.push({ y: y - base, x0: bs - xoff, x1: be - xoff, len: best });
        }
        var bands = [], cur2 = null;
        for (var i = 0; i < rows.length; i++) {
          var r = rows[i];
          if (cur2 && r.y - cur2.yEnd <= 3) {
            cur2.yEnd = r.y; cur2.x0 = Math.min(cur2.x0, r.x0);
            cur2.x1 = Math.max(cur2.x1, r.x1); cur2.len = Math.max(cur2.len, r.len);
          } else { if (cur2) bands.push(cur2); cur2 = { y0: r.y, yEnd: r.y, x0: r.x0, x1: r.x1, len: r.len }; }
        }
        if (cur2) bands.push(cur2);
        return bands.map(function (b) { return { y0: b.y0, y1: b.yEnd, x0: b.x0, x1: b.x1, len: b.len }; });
      }
      /* 真实基线：空 inline-block 探针底边即当前行基线。
         画布 fontBoundingBoxAscent 与 CSS 排版采用的 ascent 不一致，直接加会整体上偏 */
      var probe = document.createElement('i');
      probe.style.cssText = 'display:inline-block;width:0;height:0;padding:0;border:0;vertical-align:baseline;pointer-events:none;';
      el.appendChild(probe);
      var baseRel = probe.getBoundingClientRect().bottom - el.getBoundingClientRect().top;
      probe.remove();
      glyphCache = { font: font, lh: cs.lineHeight, baseRel: baseRel,
        jiang: detect('江'), nan: detect('南') };
    }
    var rAll = document.createRange(); rAll.selectNodeContents(el);
    var tr = rAll.getBoundingClientRect();
    var visible = tr.bottom > -fs && tr.top < bh + fs;
    var rJ = document.createRange(); rJ.setStart(node, 0); rJ.setEnd(node, 1);
    var rN = document.createRange(); rN.setStart(node, 1); rN.setEnd(node, 2);
    var jr = rJ.getBoundingClientRect(), nr = rN.getBoundingClientRect();
    var elRect = el.getBoundingClientRect();
    var baseline = elRect.top + glyphCache.baseRel;
    function toScreen(bands, left) {
      var out = [];
      for (var i2 = 0; i2 < bands.length; i2++) {
        var b2 = bands[i2];
        out.push({ x0: left + b2.x0, x1: left + b2.x1, y0: baseline + b2.y0, y1: baseline + b2.y1, len: b2.len });
      }
      return out;
    }
    glyphLayout = { fs: fs, visible: visible,
      jiang: toScreen(glyphCache.jiang, jr.left), nan: toScreen(glyphCache.nan, nr.left) };
  }
  function heroGlyph() { return glyphLayout; }
  /* 柳枝停落候选：沿枝干上缘取点，脚落在枝背、避开柳丝飘荡区；
     只保留首屏可见范围（画外枝条不取，避免燕子停在屏幕外白等） */
  function willowCandidates() {
    var list = [];
    for (var t = 0; t < willows.length; t++) {
      var segs = willows[t].segs, side = willows[t].tree.side;
      for (var s = 0; s < segs.length; s++) {
        var G = segs[s];
        if (G.depth === 0) continue;
        for (var k = 0; k < 2; k++) {
          var u = .32 + k * .34 + (Math.random() - .5) * .10;
          var p = bez3(G.p0, G.c1, G.c2, G.p1, u);
          var hw = lerp(G.w0, G.w1, u) * .5;
          var x = p.x - ptx * 3 * lw * .006, y = p.y - hw - 1 - sp * lh * .05;
          if (x < 34 || x > bw - 34 || y < 40 || y > bh - 40) continue;
          list.push({ kind: 'willow', x: p.x, y: p.y - hw - 1, face: side > 0 ? 1 : -1 });
        }
      }
    }
    if (!list.length) list.push({ kind: 'willow', x: lw * .16, y: lh * .34, face: 1 });
    return list;
  }
  /* 桌面端首页 UI 栖点：卡片与搜索框顶沿，以元素为键缓存屏幕坐标，
     仅在 resize / scroll / 卡片增删时重测，逐帧复用零布局读取 */
  var desktopAnchorMap = new Map();
  var DESKTOP_UI_SELECTOR = '.home-card, .home-icon-card, .sticky .relative';
  function measureDesktopAnchors() {
    desktopAnchorMap.clear();
    if (!desktop) return;
    var nodes = document.querySelectorAll(DESKTOP_UI_SELECTOR);
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.closest('[aria-hidden="true"]')) continue;
      var cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) < .05) continue;
      var r = el.getBoundingClientRect();
      if (r.width < 40 || r.height < 16 || r.bottom < 0 || r.top > bh || r.right < 0 || r.left > bw) continue;
      var inset = Math.min(24, r.width * .2);
      desktopAnchorMap.set(el, { x0: r.left + inset, x1: r.right - inset, y: r.top - 1, face: i % 2 ? 1 : -1 });
    }
  }
  function desktopCandidates() {
    var list = [];
    desktopAnchorMap.forEach(function (a, el) {
      list.push({ kind: 'ui', el: el, t: .18 + Math.random() * .64, face: a.face });
    });
    return list;
  }
  /* 桌面端专用于卡片 / 搜索框的择位：保证首页 UI 有稳定停栖配额而非全落柳枝 */
  function pickDesktopUiPerch(existing) {
    var pool = desktopCandidates();
    for (var tries = 0; tries < 32 && pool.length; tries++) {
      var c = pool[Math.floor(Math.random() * pool.length)];
      var pt = perchXY(c, null);
      if (!pt) continue;
      var ok = true;
      for (var i = 0; i < existing.length; i++) {
        var o = perchXY(existing[i].perch, null);
        if (o && Math.hypot(o.x - pt.x, o.y - pt.y) < 26) { ok = false; break; }
      }
      if (ok) return c;
    }
    return null;
  }
  function refreshDesktopAnchors() {
    if (!desktop || !swallows.length) { measureDesktopAnchors(); return; }
    var hadAnchors = desktopAnchorMap.size > 0;
    measureDesktopAnchors();
    if (!desktopAnchorMap.size) return;
    var uiCount = 0;
    for (var i = 0; i < swallows.length; i++) if (swallows[i].perch.kind === 'ui') uiCount++;
    /* 仅当首次发现 UI 锚点或 UI 停栖明显不足时改派，避免滚动时频繁惊飞 */
    if (hadAnchors && uiCount >= Math.ceil(swallows.length * .35)) return;
    var quota = Math.ceil(swallows.length * .6);
    for (var j = 0; j < swallows.length && uiCount < quota; j++) {
      var A = swallows[j];
      if (A.perch.kind === 'ui') continue;
      var P = pickDesktopUiPerch(swallows);
      if (!P) break;
      if (launchFlight(A, P, null, false)) uiCount++;
      else { A.state = 'away'; A.t = 0; A.timer = .1 + Math.random() * .8; uiCount++; }
    }
  }
  /* 栖点实时屏幕坐标：柳枝随近景视差、文字笔画随标题 rect、桌面卡片随缓存坐标贴合 */
  function perchXY(P, gl) {
    if (P.kind === 'willow') {
      return { x: P.x - ptx * 3 * lw * .006, y: P.y - sp * lh * .05 };
    }
    if (P.kind === 'ui') {
      var a = desktopAnchorMap.get(P.el);
      if (!a) return null;
      return { x: lerp(a.x0, a.x1, P.t), y: a.y };
    }
    if (!gl || !gl.visible) return null;
    var bands = P.kind === 'jiang' ? gl.jiang : gl.nan;
    var b = bands[P.idx]; if (!b) return null;
    return { x: lerp(b.x0, b.x1, P.t), y: (b.y0 + b.y1) * .5 - 1 };
  }
  function pickPerch(gl, existing, skip) {
    /* 按类别加权而非按候选数量，避免柳枝过多淹没文字栖点：
       柳枝 ~55%、「江」上横 ~22%、「南」横笔画 ~23% */
    var willow = willowCandidates(), jiang = [], nan = [];
    if (gl && gl.visible) {
      if (gl.jiang.length) jiang.push({ kind: 'jiang', idx: 0, t: .18 + Math.random() * .64, face: 1 });
      for (var ni = 0; ni < gl.nan.length && ni < 4; ni++) {
        if (gl.nan[ni].len < gl.fs * .45) continue;
        nan.push({ kind: 'nan', idx: ni, t: .18 + Math.random() * .64, face: ni % 2 ? 1 : -1 });
      }
    }
    /* 桌面端首页有向卡片 / 搜索框投栖的权重，其余三端保持柳枝 /「江」/「南」原分配 */
    var groups = desktop ? [willow, desktopCandidates(), jiang, nan] : [willow, jiang, nan];
    var weights = desktop ? [.35, .55, .05, .05] : [.55, .22, .23];
    for (var tries = 0; tries < (desktop ? 32 : 14); tries++) {
      var r = Math.random(), gi = 0;
      for (var wi = 0; wi < weights.length; wi++) {
        gi = wi;
        if (r < weights[wi]) break;
        r -= weights[wi];
      }
      var pool = groups[gi];
      if (!pool.length) pool = willow;
      var c = pool[Math.floor(Math.random() * pool.length)];
      var pt = perchXY(c, gl); if (!pt) continue;
      var ok = true;
      for (var i = 0; i < existing.length; i++) {
        if (existing[i] === skip) continue;
        var o = perchXY(existing[i].perch, gl);
        var minGap = desktop ? 26 : 34;
        if (o && Math.hypot(o.x - pt.x, o.y - pt.y) < minGap) { ok = false; break; }
      }
      if (ok) return c;
    }
    return willow[0];
  }
  /* 停栖姿态库：挺立警觉 / 斜立回顾 / 缩颈前倾 / 平伏理羽 / 伏枝休憩。
     身体轴线保持低平（head 多为正值=喙略收低），头不向上翘起；
     每次落下随机择一并微扰，避免整群同一姿势；lift 同时决定短腿长度 */
  var swallowPoses = [
    { tilt: -.62, lift: .60, head: .04,  wing: 1.00, tail: .92, puff: .00 },
    { tilt: -.50, lift: .56, head: .14,  wing: .88,  tail: 1.02, puff: .05 },
    { tilt: -.30, lift: .50, head: .22,  wing: .74,  tail: .80, puff: .20 },
    { tilt: -.54, lift: .64, head: .02,  wing: 1.12, tail: .72, puff: .00 },
    { tilt: -.42, lift: .53, head: .10,  wing: .96,  tail: 1.12, puff: .12 }
  ];
  function randomPose() {
    var p = swallowPoses[Math.floor(Math.random() * swallowPoses.length)];
    return { tilt: p.tilt + (Math.random() - .5) * .08,
             lift: p.lift + (Math.random() - .5) * .04,
             head: p.head + (Math.random() - .5) * .08,
             wing: p.wing + (Math.random() - .5) * .06,
             tail: p.tail + (Math.random() - .5) * .08,
             puff: p.puff };
  }
  /* 停栖微动作节奏：每只燕子独立随机张望速度/幅度，以及眨眼、鸣叫、轻跳的触发间隔 */
  function randomMotion() {
    return {
      lookSpeed: .45 + Math.random() * .95,
      lookPhase: Math.random() * 6.283,
      lookAmp: .12 + Math.random() * .20,
      blinkCd: 1.5 + Math.random() * 4.5, blink: 0,
      chirpCd: 2 + Math.random() * 6, chirp: 0,
      hopCd: 3 + Math.random() * 7, hop: 0
    };
  }
  /* 三端统一的随机停栖时长：每次落定独立随机 6~18 秒，避免齐进齐出 */
  function randomPerchHold() { return 6 + Math.random() * 12; }
  function buildPerchedSwallows() {
    swallows = [];
    /* 桌面首页按 0.6 密度渲染背景，停栖燕群独立维持 8~15 只，
       避免受 lowDensity 的 3~6 只上限影响而显得稀疏；Web / 手机端数量不变 */
    var n = desktop ? 8 + Math.floor(Math.random() * 8)
      : lowDensity ? 3 + Math.floor(Math.random() * 4) : 6 + Math.floor(Math.random() * 7);
    var gl = heroGlyph();
    /* 桌面端先为首页卡片 / 搜索框预留 65% 停栖配额，其余与柳枝加权混排 */
    var uiQuota = desktop ? Math.ceil(n * .65) : 0;
    for (var i = 0; i < n; i++) {
      var P = i < uiQuota ? (pickDesktopUiPerch(swallows) || pickPerch(gl, swallows)) : pickPerch(gl, swallows);
      swallows.push({
        perch: P, state: reduced ? 'perched' : 'away',
        timer: reduced ? 0 : desktop ? .15 + Math.random() * 1.4 : .25 + Math.random() * 3.2,
        t: 0, dur: 1, u: 0, hold: randomPerchHold(),
        sx: 0, sy: 0, cx: 0, cy: 0, ex: 0, ey: 0,
        x: 0, y: 0, face: P.face || 1, ang: 0,
        S: 12 + Math.random() * 4, ph: Math.random() * 6.283,
        flap: 15 + Math.random() * 6, scared: false,
        pose: randomPose(), land: 0,
        preen: 0, preenCd: 2 + Math.random() * 5,
        motion: randomMotion(), playT: 0, playDur: 0,
        playCd: 3 + Math.random() * 8, playDir: 0, playPhase: 0, playRole: 0
      });
    }
  }
  /* 飞行家燕：以身体中心为原点，face 朝向、ang 沿航迹微倾，镰刀翼 + 剪刀尾 */
  function drawFlyingSwallow(ctx, S, wing, alpha, ang, face) {
    if (alpha <= .01) return;
    ctx.save(); ctx.scale(face, 1); ctx.rotate(ang);
    var blue = 'rgba(28,42,56,' + alpha.toFixed(3) + ')';
    var blueHi = 'rgba(52,76,94,' + alpha.toFixed(3) + ')';
    var throat = 'rgba(176,86,62,' + alpha.toFixed(3) + ')';
    var belly = 'rgba(240,238,230,' + (alpha * .95).toFixed(3) + ')';
    ctx.strokeStyle = blue; ctx.lineWidth = Math.max(.7, S * .075); ctx.lineCap = 'round';
    var spread = S * (.20 + wing * .14);
    ctx.beginPath();
    ctx.moveTo(-S * .42, 0); ctx.quadraticCurveTo(-S * .82, -spread * .4, -S * 1.32, -spread);
    ctx.moveTo(-S * .42, 0); ctx.quadraticCurveTo(-S * .82,  spread * .4, -S * 1.32,  spread);
    ctx.stroke();
    ctx.fillStyle = belly;
    ctx.beginPath(); ctx.ellipse(S * .02, S * .10, S * .38, S * .14, -.04, 0, 6.283); ctx.fill();
    ctx.fillStyle = blue;
    ctx.beginPath(); ctx.ellipse(0, 0, S * .56, S * .19, -.05, 0, 6.283); ctx.fill();
    ctx.fillStyle = blueHi;
    ctx.beginPath(); ctx.ellipse(-S * .06, -S * .06, S * .34, S * .10, -.05, 0, 6.283); ctx.fill();
    ctx.fillStyle = throat;
    ctx.beginPath(); ctx.ellipse(S * .40, -S * .02, S * .13, S * .11, -.1, 0, 6.283); ctx.fill();
    ctx.fillStyle = blue;
    ctx.beginPath(); ctx.arc(S * .54, -S * .05, S * .13, 0, 6.283); ctx.fill();
    ctx.beginPath(); ctx.moveTo(S * .64, -S * .06); ctx.lineTo(S * .82, -S * .02); ctx.lineTo(S * .64, S * .01); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(246,244,236,' + alpha.toFixed(3) + ')';
    ctx.beginPath(); ctx.arc(S * .58, -S * .08, Math.max(.5, S * .033), 0, 6.283); ctx.fill();
    for (var sd = -1; sd <= 1; sd += 2) {
      var lift = sd < 0 ? (.20 + 1.05 * wing) : (.18 + .80 * wing);
      var wy = sd < 0 ? -S * .03 : S * .03;
      ctx.fillStyle = sd < 0 ? blue : blueHi;
      ctx.beginPath();
      ctx.moveTo(S * .24, wy);
      ctx.quadraticCurveTo(-S * .06, wy - S * 1.10 * lift, -S * 1.05, wy - S * .58 * lift);
      ctx.quadraticCurveTo(-S * .52, wy - S * .08 * lift, S * .04, wy + S * .05);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  /* 停栖家燕：以脚爪 (0,0) 扣住枝/横，短腿贴枝、修长斜立纺锤身（非圆球）。
     pose 驱动身体倾角/高度/头向/收翼/尾开合/蓬羽，land 为落定瞬间的收翅余动，
     actor 提供每只燕子独立的张望 / 眨眼 / 鸣叫 / 轻跳与邻近嬉戏动作 */
  function drawPerchedSwallow(ctx, S, t, ph, face, alpha, preen, pose, land, actor) {
    if (alpha <= .01) return;
    var P = pose || swallowPoses[0], L = land || 0;
    var M = actor ? actor.motion : null;
    var play = actor && actor.playT > 0 ? Math.sin(Math.PI * (1 - actor.playT / actor.playDur)) : 0;
    var pdir = actor ? actor.playDir : 0, pphase = actor ? actor.playPhase : 0;
    var chirp = M ? M.chirp : 0, hop = M ? M.hop : 0;
    var bounce = play * Math.abs(Math.sin(pphase));
    ctx.save();
    if (bounce) ctx.translate(pdir * bounce * S * .38, 0); /* 嬉戏时朝同伴轻挪 */
    ctx.scale(face, 1);
    var bob = Math.sin(t * 1.8 + ph) * .30 - hop * S * .50 - bounce * S * .48;
    var look = Math.sin(t * (M ? M.lookSpeed : .7) + (M ? M.lookPhase : ph * 1.9)) * (M ? M.lookAmp : .16)
      + play * Math.sin(pphase) * .30 - chirp * .18;
    var flick = Math.sin(t * 2.6 + ph * 3.1) * .09 + preen * .20 + play * Math.sin(pphase * 1.4) * .24;
    var puff = P.puff + preen * .06 + play * .04;
    var by = -S * (P.lift + L * .10) + bob; /* 身体中心贴枝矮立，腿短 */
    var wingEnd = P.wing + L * .26 + play * (.28 + .30 * Math.sin(pphase * 2)) + hop * .12;
    var tailLen = P.tail + L * .14;
    var blue = 'rgba(28,42,56,' + alpha.toFixed(3) + ')';
    var blueHi = 'rgba(52,76,94,' + alpha.toFixed(3) + ')';
    var throat = 'rgba(176,86,62,' + alpha.toFixed(3) + ')';
    var belly = 'rgba(238,236,228,' + alpha.toFixed(3) + ')';
    /* 短腿 + 三趾扣枝：腿长不足 .4S，脚掌紧贴栖点，不再细长如涉禽 */
    ctx.strokeStyle = 'rgba(40,44,46,' + (alpha * .9).toFixed(3) + ')';
    ctx.lineWidth = Math.max(.55, S * .045); ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-S * .09, by + S * .16); ctx.lineTo(-S * .12, -S * .035);
    ctx.moveTo(S * .10, by + S * .15); ctx.lineTo(S * .09, -S * .035);
    ctx.moveTo(-S * .12, -S * .035); ctx.lineTo(-S * .02, S * .015);
    ctx.moveTo(-S * .12, -S * .035); ctx.lineTo(-S * .20, S * .02);
    ctx.moveTo(S * .09, -S * .035); ctx.lineTo(S * .18, S * .015);
    ctx.moveTo(S * .09, -S * .035); ctx.lineTo(S * .02, S * .02);
    ctx.stroke();
    /* 剪刀尾：两叉自臀后下方伸出，长度与开合随姿态、抖尾微张 */
    ctx.strokeStyle = blue; ctx.lineWidth = Math.max(.7, S * .06);
    ctx.beginPath();
    ctx.moveTo(-S * .30, by + S * .04);
    ctx.quadraticCurveTo(-S * .74 * tailLen, by + S * .22, -S * 1.16 * tailLen, by + S * .70 * tailLen + flick * S);
    ctx.moveTo(-S * .30, by + S * .06);
    ctx.quadraticCurveTo(-S * .70 * tailLen, by + S * .34, -S * 1.04 * tailLen, by + S * .86 * tailLen - flick * S);
    ctx.stroke();
    /* 纺锤身：沿 pose 轴线斜立，肩宽头窄、蓬羽时略鼓 */
    ctx.save(); ctx.translate(0, by); ctx.rotate(P.tilt + look * .10 + preen * .05);
    var pf = 1 + puff * .55;
    ctx.fillStyle = belly;
    ctx.beginPath();
    ctx.moveTo(S * .40, S * .04);
    ctx.quadraticCurveTo(S * .05, S * .30 * pf, -S * .48, S * .10);
    ctx.quadraticCurveTo(-S * .08, S * .20 * pf, S * .40, S * .04);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = blue;
    ctx.beginPath();
    ctx.moveTo(S * .50, -S * .02);
    ctx.bezierCurveTo(S * .34, -S * .22 * pf, -S * .10, -S * .26 * pf, -S * .52, -S * .04);
    ctx.bezierCurveTo(-S * .30, S * .12 * pf, S * .14, S * .18 * pf, S * .50, -S * .02);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = blueHi;
    ctx.beginPath();
    ctx.moveTo(S * .34, -S * .10);
    ctx.quadraticCurveTo(-S * .06, -S * .24 * pf, -S * .42, -S * .08);
    ctx.quadraticCurveTo(-S * .06, -S * .14, S * .34, -S * .10);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = throat;
    ctx.beginPath(); ctx.ellipse(S * .40, -S * .02, S * .12, S * .09, -.3, 0, 6.283); ctx.fill();
    /* 收拢长翼：翼尖随 pose/落定余动越过尾基，一道羽缘高光 */
    var we = .62 + .34 * wingEnd;
    ctx.fillStyle = blue;
    ctx.beginPath();
    ctx.moveTo(S * .26, -S * .16);
    ctx.quadraticCurveTo(-S * .24, -S * .20, -S * we, S * (.16 + (1 - wingEnd) * .06));
    ctx.quadraticCurveTo(-S * .36, S * .10, S * .06, -S * .02);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(96,124,142,' + (alpha * .42).toFixed(3) + ')'; ctx.lineWidth = .55;
    ctx.beginPath(); ctx.moveTo(S * .16, -S * .12);
    ctx.quadraticCurveTo(-S * .30, -S * .12, -S * (we - .06), S * .14); ctx.stroke();
    /* 头：以头心为原点随 pose.head 转动（张望/回顾/低头理羽/鸣叫/嬉戏歪头），尖喙亮眼 */
    ctx.save(); ctx.translate(S * (.56 - puff * .12), -S * .10);
    ctx.rotate(P.head + look * .22 + preen * .45 + play * Math.sin(pphase) * .26 - chirp * .30);
    ctx.fillStyle = blue;
    ctx.beginPath(); ctx.ellipse(0, 0, S * .14 * (1 + puff * .2), S * .12 * (1 + puff * .2), -.2, 0, 6.283); ctx.fill();
    ctx.fillStyle = throat;
    ctx.beginPath(); ctx.ellipse(S * .04, S * .05, S * .085, S * .06, -.2, 0, 6.283); ctx.fill();
    ctx.fillStyle = 'rgba(36,38,40,' + alpha.toFixed(3) + ')';
    ctx.beginPath(); ctx.moveTo(S * .12, -S * .02); ctx.lineTo(S * .32, S * .02); ctx.lineTo(S * .12, S * .05); ctx.closePath(); ctx.fill();
    if (chirp > .08) {
      ctx.beginPath(); ctx.moveTo(S * .12, S * .05);
      ctx.lineTo(S * .30, S * .05 + chirp * S * .09); ctx.lineTo(S * .12, S * .08); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = 'rgba(246,244,236,' + alpha.toFixed(3) + ')';
    ctx.beginPath(); ctx.arc(S * .05, -S * .04, Math.max(.3, S * .032 * (1 - (M ? M.blink : 0) * .85)), 0, 6.283); ctx.fill();
    ctx.restore();
    ctx.restore(); ctx.restore();
  }
  /* 统一起飞：从当前栖点沿随机弧线直飞另一处栖点，惊飞更快、弧线更高 */
  function launchFlight(A, next, gl, scared) {
    var pt = perchXY(next, gl);
    if (!pt) return false;
    A.perch = next; A.pose = randomPose();
    A.sx = A.x; A.sy = A.y;
    A.cx = (A.sx + pt.x) * .5 + (Math.random() - .5) * Math.min(bw * .32, 170);
    A.cy = Math.min(A.sy, pt.y) - bh * ((scared ? .16 : .10) + Math.random() * (scared ? .20 : .16));
    if (Math.random() < .22) A.cy = Math.max(A.sy, pt.y) + bh * (.05 + Math.random() * .08);
    A.cy = clamp(A.cy, 20, bh - 20);
    A.u = 0; A.t = 0; A.dur = scared ? (.95 + Math.random() * .55) : (1.35 + Math.random() * .95);
    A.state = 'arriving'; A.scared = scared; A.playT = 0; A.playCd = 2 + Math.random() * 6;
    return true;
  }
  /* 择一处不同的栖点（卡片 / 树枝 / 搜索框等）直接飞过去，不再统一飞出屏幕再折返 */
  function startFlightToNext(A, gl, scared) {
    for (var tries = 0; tries < 12; tries++) {
      var cand = pickPerch(gl, swallows, A);
      var pt = perchXY(cand, gl);
      if (!pt) continue;
      if (Math.hypot(pt.x - A.x, pt.y - A.y) >= 42 || tries === 11) {
        return launchFlight(A, cand, gl, scared);
      }
    }
    return false;
  }
  function drawPerchedSwallows(t, dt) {
    if (!swallows.length) return;
    var gl = heroGlyph();
    for (var i = 0; i < swallows.length; i++) {
      var A = swallows[i], P = A.perch, dest = perchXY(P, gl);
      /* 栖点失效（标题滚出视口 / 桌面卡片移出或移除）：惊飞直择新栖处 */
      if (!reduced && P.kind !== 'willow' && (A.state === 'perched' || A.state === 'arriving')
        && ((P.kind === 'ui' && !dest) || (P.kind !== 'ui' && gl && !gl.visible))) {
        if (!startFlightToNext(A, gl, true)) { A.state = 'away'; A.timer = .4 + Math.random() * .8; }
        continue;
      }
      if (!reduced) {
        if (A.state === 'away') {
          A.timer -= dt;
          if (A.timer > 0) continue;
          A.perch = pickPerch(gl, swallows); P = A.perch; dest = perchXY(P, gl);
          A.pose = randomPose(); /* 每次落下重择姿态，落下样子各异 */
          var side = Math.random() < .5 ? 1 : -1;
          A.sx = side > 0 ? -70 : bw + 70;
          A.sy = bh * (.06 + Math.random() * .34);
          A.cx = (A.sx + (dest ? dest.x : bw * .5)) * .5;
          A.cy = Math.min(A.sy, dest ? dest.y : bh * .5) - bh * (.10 + Math.random() * .12);
          A.face = side; A.u = 0; A.t = 0; A.dur = 1.7 + Math.random() * 1.0;
          A.state = 'arriving'; A.scared = false;
        }
        if (A.state === 'arriving') {
          A.t += dt; A.u = clamp(A.t / A.dur, 0, 1);
          var e = A.u < .5 ? 2 * A.u * A.u : 1 - Math.pow(-2 * A.u + 2, 2) / 2;
          var dx = dest ? dest.x : A.cx, dy = dest ? dest.y : A.cy;
          A.x = (1 - e) * (1 - e) * A.sx + 2 * (1 - e) * e * A.cx + e * e * dx;
          A.y = (1 - e) * (1 - e) * A.sy + 2 * (1 - e) * e * A.cy + e * e * dy;
          var vx = 2 * (1 - e) * (A.cx - A.sx) + 2 * e * (dx - A.cx);
          var vy = 2 * (1 - e) * (A.cy - A.sy) + 2 * e * (dy - A.cy);
          A.face = vx >= 0 ? 1 : -1;
          A.ang = clamp(Math.atan2(vy, Math.abs(vx) + 1) * .55, -.5, .5);
          if (A.u >= 1) {
            A.state = 'perched'; A.t = 0; A.hold = randomPerchHold();
            A.land = 1; A.preenCd = 2 + Math.random() * 5; A.ang = 0; A.scared = false;
            A.motion = randomMotion(); A.playT = 0; A.playCd = 2 + Math.random() * 6;
            if (dest) { A.x = dest.x; A.y = dest.y; }
            A.face = A.perch.face || 1;
          }
        } else if (A.state === 'perched') {
          if (dest) { A.x = dest.x; A.y = dest.y; }
          A.t += dt;
          A.land = Math.max(0, A.land - dt * 1.6); /* 落定后收翅余动渐消 */
          var bdY = A.y - A.S * A.pose.lift;
          if (Math.hypot(mouseX - A.x, mouseY - bdY) < A.S * 1.9 + 14) {
            if (!startFlightToNext(A, gl, true)) { A.state = 'away'; A.timer = .6 + Math.random() * 1.2; }
          } else if (A.t >= A.hold) {
            if (!startFlightToNext(A, gl, false)) { A.state = 'away'; A.timer = 1.6 + Math.random() * 3.4; }
          }
          if (A.state !== 'perched') continue;
          A.preenCd -= dt;
          if (A.preenCd <= 0) { A.preen = 1; A.preenCd = 3 + Math.random() * 6; }
          if (A.preen > 0) A.preen = Math.max(0, A.preen - dt * .8);
          var M = A.motion;
          M.blinkCd -= dt;
          if (M.blinkCd <= 0) { M.blink = 1; M.blinkCd = 1.8 + Math.random() * 4.5; }
          M.blink = Math.max(0, M.blink - dt * 7);
          M.chirpCd -= dt;
          if (M.chirpCd <= 0) { M.chirp = 1; M.chirpCd = 3 + Math.random() * 7; }
          M.chirp = Math.max(0, M.chirp - dt * 3.5);
          M.hopCd -= dt;
          if (M.hopCd <= 0) { M.hop = 1; M.hopCd = 3.5 + Math.random() * 8; }
          M.hop = Math.max(0, M.hop - dt * 4);
          /* 邻近停栖同伴：随机触发一次短暂嬉戏打闹（互相轻跃、扑翼、歪头），带冷却防频繁 */
          A.playCd = Math.max(0, A.playCd - dt);
          if (A.playT > 0) {
            A.playT = Math.max(0, A.playT - dt);
            A.playPhase = (A.playDur - A.playT) * 9 + A.playRole * Math.PI;
          } else if (A.playCd <= 0) {
            for (var j2 = i + 1; j2 < swallows.length; j2++) {
              var B = swallows[j2];
              if (B.state !== 'perched' || B.playT > 0 || B.playCd > 0) continue;
              if (Math.hypot(A.x - B.x, A.y - B.y) < 52) {
                var pdur = 1.1 + Math.random() * 1.1;
                A.playT = B.playT = pdur; A.playDur = B.playDur = pdur;
                A.playCd = B.playCd = 6 + Math.random() * 11;
                A.playDir = B.x >= A.x ? 1 : -1; B.playDir = -A.playDir;
                A.playPhase = 0; B.playPhase = 0; A.playRole = 0; B.playRole = 1;
                break;
              }
            }
          }
        }
      }
      if (reduced && A.state === 'perched' && dest) { A.x = dest.x; A.y = dest.y; }
      if (A.state === 'away') continue;
      var alpha = 1, scale = 1;
      /* 仅首次从画外入场时淡入；栖点间直飞保持完整体型 */
      if (A.state === 'arriving' && (A.sx < -50 || A.sx > bw + 50)) {
        alpha = lerp(.42, 1, A.u); scale = lerp(.55, 1, A.u);
      }
      bctx.save(); bctx.translate(A.x, A.y);
      var wing = .5 + .5 * Math.sin(t * (A.flap + (A.state === 'arriving' && A.scared ? 9 : 0)) + A.ph);
      if (A.state === 'arriving' && A.u > .80) {
        var k = (A.u - .80) / .20;
        bctx.save(); bctx.translate(0, -A.S * A.pose.lift * k);
        drawFlyingSwallow(bctx, A.S * scale, wing, alpha * (1 - k), A.ang, A.face);
        bctx.restore();
        drawPerchedSwallow(bctx, A.S, t, A.ph, A.face, alpha * k, 0, A.pose, 1);
      } else if (A.state === 'perched') {
        drawPerchedSwallow(bctx, A.S, t, A.ph, A.face, alpha, A.preen, A.pose, A.land, A);
      } else {
        drawFlyingSwallow(bctx, A.S * scale, wing, alpha, A.ang, A.face);
      }
      bctx.restore();
    }
  }

  /* =========================================================
     7. 烟雨薄雾层：谷间流动雾带 + 终章暮色暖晕
     ========================================================= */
  var miCanvas = $('.jn-mist'), mctx = miCanvas.getContext('2d');
  var mw = 0, mh = 0, mdpr = 1;
  function sizeMist() {
    mw = window.innerWidth; mh = window.innerHeight;
    mdpr = Math.min(window.devicePixelRatio || 1, dprCap);
    miCanvas.width = mw * mdpr; miCanvas.height = mh * mdpr;
    mctx.setTransform(mdpr, 0, 0, mdpr, 0, 0);
  }
  function drawMist(t, sp) {
    mctx.clearRect(0, 0, mw, mh);
    var shift = -sp * mh * .30;
    /* 水岸横向缓移烟雨雾带 */
    for (var i = 0; i < 3; i++) {
      var mx = mw * (.18 + i * .34) + Math.sin(t * (.09 + i * .03) + i * 1.4) * mw * .10;
      var my = mh * (.66 + i * .08) + shift;
      var rx = mw * (.32 + i * .05), ry = mh * (.055 + i * .010);
      var a = (.05 + rainAmt * .075) * (1 - i * .10);
      var g = mctx.createRadialGradient(mx, my, 0, mx, my, rx);
      g.addColorStop(0, 'rgba(246,248,244,' + a.toFixed(3) + ')');
      g.addColorStop(1, 'rgba(236,242,240,0)');
      mctx.fillStyle = g;
      mctx.save(); mctx.translate(mx, my); mctx.scale(1, ry / rx);
      mctx.beginPath(); mctx.arc(0, 0, rx, 0, 6.283); mctx.fill(); mctx.restore();
    }
    /* 终章暮色：青灰薄纱自水岸漫上 + 临水灯火暖晕 */
    if (duskAmt > .01) {
      var dg = mctx.createLinearGradient(0, mh * .30, 0, mh);
      dg.addColorStop(0, 'rgba(54,72,82,0)');
      dg.addColorStop(1, 'rgba(48,64,74,' + (duskAmt * .22).toFixed(3) + ')');
      mctx.fillStyle = dg; mctx.fillRect(0, 0, mw, mh);
      var lampX = mw * .62, lampY = mh * .58 + shift;
      var lg = mctx.createRadialGradient(lampX, lampY, 0, lampX, lampY, mw * .34);
      lg.addColorStop(0, 'rgba(255,196,122,' + (duskAmt * .18).toFixed(3) + ')');
      lg.addColorStop(1, 'rgba(255,180,110,0)');
      mctx.fillStyle = lg; mctx.fillRect(0, 0, mw, mh);
    }
  }

  /* 指针视差 + 帧内划动速度（柳丝与锦鲤互动）+ 滚动视差进度 */
  var ptrX = 0, ptx = 0, scrollP = 0, sp = 0;
  var ptrDX = 0, ptrDY = 0, ptrPVX = 0, ptrPVY = 0;
  var onPointerMove = function (e) {
    ptrX = (e.clientX / window.innerWidth - .5) * 2;
    if (mouseX > -1e3) {
      ptrDX += e.clientX - mouseX;
      ptrDY += e.clientY - mouseY;
    }
    mouseX = e.clientX; mouseY = e.clientY;
  };
  var onPointerLeave = function () {
    mouseX = -9999; mouseY = -9999;
    ptrDX = 0; ptrDY = 0; ptrPVX = 0; ptrPVY = 0;
  };


  /* =========================================================
     8. 主循环 + 连续柔和阵风模型
     ========================================================= */
  var loopId = 0, lastT = 0, gust = 0, desktopRefreshT = 0;
  function loop(t) {
    if (disposed || reduced || document.hidden) { loopId = 0; return; }
    var dt = lastT ? Math.min((t - lastT) / 1000, .05) : .016;
    lastT = t;
    var ts = t / 1000;
    if (desktop) {
      desktopRefreshT += dt;
      if (desktopRefreshT >= 2) { desktopRefreshT = 0; refreshDesktopAnchors(); }
    }
    ptx += (ptrX - ptx) * Math.min(1, dt * 4);
    sp += (scrollP - sp) * Math.min(1, dt * 6);
    ptrPVX = clamp(ptrDX / dt, -3000, 3000);
    ptrPVY = clamp(ptrDY / dt, -3000, 3000);
    ptrDX = 0; ptrDY = 0;
    /* 连续柔和阵风：多频正弦叠加，平滑无跳变，杜绝柳丝摆动的顿挫感 */
    gust = (.28 + .22 * Math.sin(ts * .58)
                 + .14 * Math.sin(ts * .27 + 1.7)
                 + .07 * Math.sin(ts * 1.07 + .6)) * (.40 + rainAmt * .6);
    gust = Math.max(0, gust);
    drawFar(ts, sp);
    drawTown(ts, dt, sp);
    drawWater(ts, dt, sp);
    drawFlora(ts, dt, gust, sp);
    drawBirds(ts, dt, sp);
    drawPerchedSwallows(ts, dt);
    drawMist(ts, sp);
    loopId = window.requestAnimationFrame(loop);
  }
  function startLoop() {
    if (!disposed && !reduced && !loopId) { lastT = 0; loopId = window.requestAnimationFrame(loop); }
  }
  function drawStatic() {
    if (disposed) return;
    drawFar(0, sp); drawTown(0, 0, sp); drawWater(0, 0, sp);
    drawFlora(0, 0, 0, sp); drawBirds(0, 0, sp); drawPerchedSwallows(0, 0); drawMist(0, sp);
  }

  /* =========================================================
     9. 滚动驱动：色带 / 烟雨浓度 / 暮色灯火 / 导航高亮
     ========================================================= */
  function update() {
    if (disposed) return;
    var metrics = getChapterMetrics(root);
    var sections = getChapters(root);
    var vh = viewHeight();
    var c = chapterFloat(metrics, scrollTop(), vh);
    setPalette(c);
    measureHeroGlyph(); /* 标题屏幕位置随滚动刷新，字形带保持缓存 */
    var maxScroll = Math.max(1, scrollHeight() - vh);
    scrollP = clamp(scrollTop() / maxScroll, 0, 1);
    if (reduced) { sp = scrollP; drawStatic(); }
    var active = clamp(Math.round(c), 0, Math.max(0, sections.length - 1));
    if (active !== lastActive) { lastActive = active; if (onActiveChapterChange) onActiveChapterChange(active); }
  }
  var ticking = false;
  var onScroll = function () {
    if (!ticking) {
      ticking = true;
      tickingRaf = window.requestAnimationFrame(function () {
        ticking = false; tickingRaf = 0;
        refreshDesktopAnchors();
        update();
      });
    }
  };


  /* 尺寸变化与可见性 */
  function rebuildAll() {
    if (disposed) return;
    measureHeroGlyph();
    sizeFar(); sizeTown(); sizeWater(); sizeFlora(); sizeBirds(); sizeMist();
    update();
  }
  var rzTimer = 0;
  var onResize = function () { clearTimeout(rzTimer); rzTimer = setTimeout(rebuildAll, 150); };
  var onVisibility = function () { if (!document.hidden) startLoop(); };
  var onReducedChange = function (e) {
    if (disposed) return;
    reduced = e.matches;
    if (reduced) {
      if (loopId) { window.cancelAnimationFrame(loopId); loopId = 0; }
      drawStatic();
    } else startLoop();
  };


  var onLoad = function () {
    /* 字体就绪后字形变化：清空笔画检测缓存并重建停落燕群，保证脚爪贴合横笔画 */
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        if (disposed) return;
        glyphCache = null;
        measureHeroGlyph();
        measureDesktopAnchors();
        buildPerchedSwallows();
        if (reduced) drawStatic();
      });
    }
  };
  rebuildAll();
  startLoop();
  if (document.readyState === 'complete') onLoad();
  else window.addEventListener('load', onLoad);
  /* 桌面端滚动发生在 <main> 内且不冒泡到 window，需捕获阶段监听 */
  window.addEventListener('scroll', onScroll, { passive: true, capture: true });
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerleave', onPointerLeave);
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', onVisibility);
  reducedMQ.addEventListener('change', onReducedChange);
  /* 桌面端首页卡片增删 / 重排时刷新 UI 栖点缓存 */
  var cardObserver = null;
  if (desktop && typeof MutationObserver !== 'undefined') {
    var grid = document.querySelector('.home-mixed-grid');
    if (grid) {
      var isCardNode = function (node) {
        return node instanceof Element
          && (node.matches(DESKTOP_UI_SELECTOR) || Boolean(node.querySelector(DESKTOP_UI_SELECTOR)));
      };
      cardObserver = new MutationObserver(function (records) {
        for (var i = 0; i < records.length; i++) {
          var rec = records[i];
          if (Array.prototype.some.call(rec.addedNodes, isCardNode)
            || Array.prototype.some.call(rec.removedNodes, isCardNode)) {
            refreshDesktopAnchors();
            if (reduced) drawStatic();
            return;
          }
        }
      });
      cardObserver.observe(grid, { childList: true, subtree: true });
    }
  }

  return function () {
    disposed = true;
    if (loopId) window.cancelAnimationFrame(loopId);
    if (tickingRaf) window.cancelAnimationFrame(tickingRaf);
    window.clearTimeout(rzTimer);
    window.removeEventListener('load', onLoad);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerleave', onPointerLeave);
    window.removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', onVisibility);
    reducedMQ.removeEventListener('change', onReducedChange);
    if (cardObserver) cardObserver.disconnect();
    desktopAnchorMap.clear();
    [faCanvas, toCanvas, waCanvas, flCanvas, miCanvas, biCanvas].forEach(function (cv) {
      cv.width = 0; cv.height = 0;
    });
    farCaches = [];
    townCache = null;
    reflectCache = null;
    glyphCache = null;
    glyphLayout = null;
    swallows = [];
    clearStageVars(root);
  };
}
