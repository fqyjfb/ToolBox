import {
  clamp, mulberry32, getChapterMetrics, chapterFloat, isCoarsePointer, setSkyVars, clearStageVars, bloomAt, warmAt,
} from '../stageUtils';

var cloudPuffCache = [];
/* 花朵精灵缓存：按粗量化色板预烘焙，离屏烘焙花层时复用，避免重复路径重建 */
var blossomSpriteCache = new Map();
var SPRITE_CACHE_MAX = 360;
var BLOSSOM_SPRITE_R = 32;
var BLOSSOM_SPRITE_HALF = 40;
var BLOSSOM_SPRITE_SIZE = BLOSSOM_SPRITE_HALF * 2;

function spriteCacheSet(cache, key, make) {
  var tex = cache.get(key);
  if (tex) { cache.delete(key); cache.set(key, tex); return tex; }
  tex = make();
  if (cache.size >= SPRITE_CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, tex);
  return tex;
}

/** 繁花花海舞台引擎：按 doc/资料/繁花/index.html §1-7 画布分层移植，由 BloomStage.tsx 驱动生命周期 */
export function createBloomStage(options) {
  var root = options.root;
  var scroller = options.scroller;
  var onActiveChapterChange = options.onActiveChapterChange;
  var densityScale = options.densityScale == null ? 1 : options.densityScale;
  var lowDensity = densityScale < 1;
  var dprCap = 1.25;
  var scaledCount = function (n, min) { return lowDensity ? Math.max(min || 1, Math.round(n * densityScale)) : n; };
  var scrollTop = function () { return scroller ? scroller.scrollTop : window.scrollY; };
  var scrollHeight = function () { return scroller ? scroller.scrollHeight : document.documentElement.scrollHeight; };
  var viewHeight = function () { return scroller ? scroller.clientHeight : window.innerHeight; };
  var disposed = false;
  var lastActive = -1;
  var ticking = false;
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var $ = function (s) { return root.querySelector(s); };
  var reducedMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  var reduced = reducedMQ.matches;

  function hash01(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

  /* 值噪声 + FBM：云霞与丘陵起伏（借鉴 @cos-design/smoke-fog 密度场） */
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
     1. 色带令牌：春日晴空随章节演进（清朗晨光 → 盛放晴空 → 花信暖阳）
     ========================================================= */
  var SKY = [
    [[104,184,238], [176,222,248], [244,244,232]],  /* 序章：初绽晨雾 · 晴朗蓝天 */
    [[96,180,238],  [170,220,248], [242,242,228]],  /* 第一章：萌蘖舒展 */
    [[88,176,238],  [164,218,248], [246,236,222]],  /* 第二章：盛放漫山 */
    [[98,182,238],  [172,220,248], [246,238,220]],  /* 第三章：花风漫天 */
    [[122,194,240], [196,226,242], [255,232,198]]   /* 终章：花信暖阳 */
  ];
  function mixRgb(a, b, t) {
    return [Math.round(lerp(a[0], b[0], t)), Math.round(lerp(a[1], b[1], t)), Math.round(lerp(a[2], b[2], t))];
  }
  var HAZE_NEUTRAL = [[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]];
  var bloom = 0, warmAmt = 0, lastKey = '';
  function setPalette(c) {
    lastKey = setSkyVars(root, c, SKY, HAZE_NEUTRAL, 0, lastKey, { bloom: true });
    bloom = bloomAt(c);
    warmAmt = warmAt(c);
  }

  /* =========================================================
     2. 蓝天白云层：程序化蓬松积云（亮顶 + 淡蓝灰云底阴影）+ 柔和日光晕
        借鉴 canvas 分层云团叠加，固定种子，缓慢漂移带纵深
     ========================================================= */
  /* 云霞 / 花海 / 花雾共用一张背景画布：一次清空一次合成，减少全屏填充与图层开销 */
  var bgCanvas = $('.bf-meadow'), bgCtx = bgCanvas.getContext('2d');
  var gctx = bgCtx, ectx = bgCtx, mctx = bgCtx;
  var gw = 0, gh = 0, gdpr = 1, cloudPuffs = [], clouds = [];
  /* 预生成真实体积积云：连续高斯势场融合成云体（非圆球叠加）+ domain-warped FBM
     侵蚀出花椰菜状絮边 + 沿光照方向的光学厚度积分（Beer-Lambert 自阴影）
     平底、亮白受光顶、淡蓝灰背光底，边缘留白杜绝裁剪 */
  function ss(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function buildCloudPuff(seed) {
    var rnd = mulberry32(seed), c = document.createElement('canvas');
    var W = 280, H = 140;
    c.width = W; c.height = H;
    var g = c.getContext('2d');
    var img = g.createImageData(W, H), data = img.data;
    /* 云型：0 塔状积云 / 1 平展层积云 / 2 偏侧隆起 / 3 双峰 / 4 散絮云 */
    var type = Math.floor(rnd() * 5);
    var cx = W * .5, baseY = H * .74;
    var span = lerp(96, 136, rnd());            /* 水平半跨度 */
    /* 连续高斯势场：多个平滑椭圆融合成一体，天然无圆点边界 */
    var lobes = [];
    var lobeN = 5 + Math.floor(rnd() * 4);
    for (var i = 0; i < lobeN; i++) {
      var u = (i / (lobeN - 1) - .5) * 2;        /* -1..1 */
      var env = Math.pow(Math.max(0, 1 - u * u), .62);
      var lx = cx + u * span * (.72 + rnd() * .28) + (rnd() - .5) * 14;
      var hScale = type === 1 ? .55 : (type === 0 ? 1.25 : 1);
      var ly = baseY - env * lerp(22, 52, rnd()) * hScale - rnd() * 12;
      if (type === 2) lx += (u > 0 ? 10 : -5);
      if (type === 3 && Math.abs(u) < .3) ly -= lerp(12, 26, rnd());
      lobes.push({ x: lx, y: ly, rx: lerp(32, 62, rnd()), ry: lerp(20, 40, rnd()), amp: lerp(.82, 1.24, rnd()) });
    }
    /* 平缓托底势场：让云底接近水平（凝结层高度一致） */
    lobes.push({ x: cx, y: baseY - 7, rx: span * .94, ry: 17, amp: 1.05 });
    /* 云体包围盒：盒外像素直接跳过，省去大量势场/噪声计算 */
    var minX = W, maxX = 0, minY = H, maxY = 0;
    for (var bi = 0; bi < lobes.length; bi++) {
      var LB = lobes[bi];
      minX = Math.min(minX, LB.x - LB.rx * 1.5); maxX = Math.max(maxX, LB.x + LB.rx * 1.5);
      minY = Math.min(minY, LB.y - LB.ry * 1.5); maxY = Math.max(maxY, LB.y + LB.ry * 1.5);
    }
    minX = Math.max(0, minX - 22); maxX = Math.min(W, maxX + 22);
    minY = Math.max(0, minY - 22); maxY = Math.min(H, maxY + 22);
    function field(x, y) {
      var s = 0;
      for (var i = 0; i < lobes.length; i++) {
        var L = lobes[i], dx = (x - L.x) / L.rx, dy = (y - L.y) / L.ry;
        s += L.amp * Math.exp(-(dx * dx + dy * dy) * 1.32);
      }
      return s;
    }
    /* 快速整数哈希 + 值噪声（避免 Math.sin 瓶颈，仅供云纹理预生成） */
    function fh(ix, iy) {
      var n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
      n = Math.imul(n ^ (n >>> 13), 1274126177);
      return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
    }
    function vn(x, y) {
      var xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
      var u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
      var a = fh(xi, yi), b = fh(xi + 1, yi), cc = fh(xi, yi + 1), d = fh(xi + 1, yi + 1);
      return a + (b - a) * u + (cc - a) * v + (a - b - cc + d) * u * v;
    }
    function fb(x, y, oct) {
      var s = 0, amp = .5, f = 1, norm = 0;
      for (var i = 0; i < oct; i++) { s += vn(x * f, y * f) * amp; norm += amp; f *= 2; amp *= .5; }
      return s / norm;
    }
    var ox = (seed % 97) * .61, oy = (seed % 53) * .83;
    /* 光照方向：太阳在右上 */
    var lx = .55, ly = -.83;
    for (var y = 0; y < H; y++) {
      var floorY = baseY + (vn(y * .06 + ox, oy) - .5) * 6;  /* 云底轻微起伏 */
      var floorMask = 1 - ss(floorY - 3, floorY + 9, y);
      if (floorMask < .005) continue;
      for (var x = Math.max(4, minX | 0); x < Math.min(W - 4, maxX | 0); x++) {
        var margin = Math.min(x, W - 1 - x, y, H - 1 - y);
        if (margin < 4) continue;
        /* 预剪枝：势场过低的空白像素直接跳过，避免大量噪声计算 */
        var b0 = field(x, y);
        if (b0 < .30) continue;
        /* domain warp 扭曲采样 + 多尺度 FBM 侵蚀，连续无圆点 */
        var wx = (fb(x / 34 + ox, y / 34 + oy, 2) - .5) * 22;
        var wy = (fb(x / 34 + ox + 7.3, y / 34 + oy + 2.1, 2) - .5) * 16;
        var b = field(x + wx, y + wy);
        var n1 = fb(x / 38 + ox, y / 38 + oy, 4);
        var d = b + (n1 - .5) * 1.10 - .40;
        if (d <= .02) continue;
        d += (fb(x / 10 + ox * 2, y / 10 + oy * 2, 2) - .5) * .28;  /* 细絮边缘 */
        var cov = ss(.02, .38, d);
        /* 沿光照方向采样光学厚度（Beer-Lambert 自阴影） */
        var sx = x + lx * 17, sy = y + ly * 17;
        var tau = Math.max(0, field(sx, sy) + (fb(sx / 38 + ox, sy / 38 + oy, 2) - .5) * 1.1 - .40);
        var trans = Math.exp(-tau * 1.35);
        var hgt = ss(baseY, H * .18, y);        /* 云顶更亮、云底更暗 */
        var light = clamp(trans * .70 + hgt * .36 + .10, 0, 1);
        var R = Math.round(lerp(166, 255, light)), G = Math.round(lerp(195, 254, light)), B = Math.round(lerp(224, 250, light));
        var idx = (y * W + x) * 4;
        data[idx] = R; data[idx + 1] = G; data[idx + 2] = B;
        data[idx + 3] = Math.round(cov * floorMask * ss(4, 12, margin) * 245);
      }
    }
    g.putImageData(img, 0, 0);
    return c;
  }
  function buildClouds() {
    var rnd = mulberry32(3107);
    clouds = [];
    /* 远、中、近三档云：全部位于天空上半部，标题区（y .30~.55）留白，越近越大越亮 */
    var cfg = [
      { n: 5, yMin: .02, yMax: .14, sMin: .13, sMax: .21, a: .52, sp: 3 },
      { n: 4, yMin: .08, yMax: .22, sMin: .20, sMax: .32, a: .72, sp: 6 },
      { n: 3, yMin: .16, yMax: .28, sMin: .30, sMax: .44, a: .86, sp: 10 }
    ];
    var ti = 0;   /* 顺序分配不同纹理，避免同屏云朵形状撞车 */
    for (var L = 0; L < cfg.length; L++) {
      var C = cfg[L];
      for (var i = 0, cn = scaledCount(C.n); i < cn; i++) clouds.push({
        tex: cloudPuffs[(ti++) % cloudPuffs.length],
        flip: rnd() < .5 ? -1 : 1,
        stretch: .86 + rnd() * .30,             /* 云体高矮微调，同纹理也不雷同 */
        x: (i + rnd()) / cn * 1.4,              /* 归一化横向位置 0~1.4，循环回绕 */
        y: lerp(C.yMin, C.yMax, rnd()),
        scale: lerp(C.sMin, C.sMax, rnd()),
        alpha: C.a * (.82 + rnd() * .18),
        sp: C.sp * (.8 + rnd() * .4),
        dir: L === 1 ? -1 : 1                   /* 远近云反向缓移，层次更活 */
      });
    }
  }
  function sizeGlowsky() {
    gw = window.innerWidth; gh = window.innerHeight;
    gdpr = Math.min(window.devicePixelRatio || 1, dprCap);
    bgCanvas.width = gw * gdpr; bgCanvas.height = gh * gdpr;
    bgCtx.setTransform(gdpr, 0, 0, gdpr, 0, 0);
    if (!cloudPuffCache.length) {
      var seeds = [4101, 4207, 4313, 4429, 4547, 4663, 4789, 4903];
      for (var ci = 0; ci < seeds.length; ci++) cloudPuffCache.push(buildCloudPuff(seeds[ci]));
    }
    cloudPuffs = cloudPuffCache;
    buildClouds();
  }
  function drawGlowsky(t, sp) {
    var py = -sp * gh * .05;   /* 云层最远：视差最缓 */
    /* 柔和春日日光晕：随终章暖阳渐亮，位置偏右上避开中央卡片 */
    var sunX = gw * (.74 + Math.sin(t * .05) * .015), sunY = gh * (.20 - warmAmt * .03);
    var sunR = Math.min(gw, gh) * (.42 + warmAmt * .14);
    var sg = gctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunR);
    sg.addColorStop(0, 'rgba(255,250,218,' + (.30 + bloom * .10 + warmAmt * .26).toFixed(3) + ')');
    sg.addColorStop(.42, 'rgba(255,236,200,' + (.12 + bloom * .05 + warmAmt * .10).toFixed(3) + ')');
    sg.addColorStop(1, 'rgba(255,224,180,0)');
    gctx.fillStyle = sg; gctx.fillRect(0, 0, gw, gh);
    /* 分层蓬松积云：缓慢横移、循环回绕，终章暖阳给云缘镀上淡金 */
    for (var i = 0; i < clouds.length; i++) {
      var c = clouds[i];
      var cx = ((c.x + (reduced ? 0 : t * c.sp * c.dir / Math.max(gw, 1))) % 1.4 + 1.4) % 1.4;
      var px = (cx - .2) * gw, py2 = c.y * gh + py;
      var cw2 = gw * c.scale, ch2 = cw2 * (c.tex.height / c.tex.width) * c.stretch;
      gctx.save();
      gctx.globalAlpha = c.alpha;
      gctx.translate(px, py2);
      gctx.scale(c.flip, 1);
      gctx.drawImage(c.tex, -cw2 / 2, -ch2 / 2, cw2, ch2);
      if (warmAmt > .02) {   /* 终章暖阳：云缘柔和镀金 */
        gctx.globalCompositeOperation = 'screen';
        gctx.globalAlpha = c.alpha * warmAmt * .22;
        gctx.drawImage(c.tex, -cw2 / 2, -ch2 / 2, cw2, ch2);
      }
      gctx.restore();
    }
  }

  /* =========================================================
     3. 花海层：远山丘陵 + 三层随风摇曳的花田 + 前景柔焦大花
        借鉴 xaviersonski/wildflower-meadow 阻尼弹簧花茎、jirotubuyaki/FlowerJS 多瓣花形
     ========================================================= */
  var ew = 0, eh = 0, hills = [], flowerLayers = [], foreBlooms = [], bokeh = [];
  var farCarpet = null;   /* 远山细碎花毯：离屏一次烘焙，每帧仅轻量叠加 */
  var groundTex = null;   /* 草坡光斑 / 草叶 / 落瓣 / 贴地小花 / 前景柔焦大花：离屏烘焙，逐帧仅一次叠加 */
  /* 四季花海真实花色板：按景深分 4 档，远层空气透视偏淡偏冷、近层饱满明艳。
     每档覆盖粉/白/鹅黄/丁香紫/珊瑚/玫红/矢车菊蓝，避免单调同色 */
  var PALETTES = [
    [[246,214,226], [226,216,242], [252,238,206], [236,226,246], [250,224,218], [218,228,246]],
    [[252,182,206], [216,184,238], [255,224,152], [255,198,176], [248,226,238], [186,206,244]],
    [[250,130,172], [196,148,232], [255,196,96],  [255,150,124], [255,244,232], [138,174,238]],
    [[242,92,142],  [168,112,216], [255,174,64],  [255,112,108], [255,250,242], [104,146,228]]
  ];
  var CORES = [[255,228,148], [255,240,196], [252,206,104], [246,184,96], [255,222,132]];
  /* 按繁盛度把花色由清淡调向饱满明艳 */
  function tintCol(base, b) {
    return [Math.round(lerp(lerp(base[0], 250, .30), base[0], b)),
            Math.round(lerp(lerp(base[1], 224, .30), base[1], b)),
            Math.round(lerp(lerp(base[2], 234, .30), base[2], b))];
  }
  /* 空气透视：越远越融进天光淡青紫、对比越低，营造纵深 */
  var SKY_HAZE = [198, 220, 238];
  function airTint(col, depth) {
    var h = (1 - depth) * .34;
    return [Math.round(lerp(col[0], SKY_HAZE[0], h)),
            Math.round(lerp(col[1], SKY_HAZE[1], h)),
            Math.round(lerp(col[2], SKY_HAZE[2], h))];
  }
  /* 花团聚散密度场：fbm 形成自然花丛团块与草色间隙，杜绝均匀列队 */
  function patchDensity(u, v) {
    var n = fbm(u * 5.2 + 11.3, v * 3.4 + 4.7, 3);
    return ss(.30, .72, n);
  }
  /* 远山细碎花毯：沿坡脊铺数千枚低饱和花点 + 山脚柔雾带，一次烘焙 */
  function buildFarCarpet() {
    var c = document.createElement('canvas');
    var W = Math.ceil(ew * 1.08), H = Math.ceil(eh);
    c.width = W; c.height = H;
    var g = c.getContext('2d'), rnd = mulberry32(5521);
    var pal = PALETTES[0].concat(PALETTES[1].slice(0, 3));
    for (var i = 0, n = scaledCount(3200); i < n; i++) {
      var u = rnd(), hIdx = rnd() < .6 ? 0 : 1;
      var pts = hills[hIdx].pts;
      var fi = u * (pts.length - 1), k0 = Math.floor(fi), f2 = fi - k0;
      var hy = lerp(pts[k0].y, pts[Math.min(pts.length - 1, k0 + 1)].y, f2) * eh;
      var band = rnd();
      var y = hy + band * eh * (hIdx === 0 ? .11 : .09);
      var x = (u * 1.08 - .04) * ew;
      var col = airTint(pal[Math.floor(rnd() * pal.length)], .14 + hIdx * .12);
      var r = (.75 + rnd() * 1.85) * (ew / 1440 + .45);
      var a = (.22 + rnd() * .40) * (1 - band * .42);
      g.fillStyle = 'rgba(' + col.join(',') + ',' + a.toFixed(3) + ')';
      g.beginPath(); g.ellipse(x, y, r, r * .78, 0, 0, 6.283); g.fill();
    }
    /* 山脚横向花雾带：柔化花毯与花丛交界 */
    for (var b = 0, bn = scaledCount(7); b < bn; b++) {
      var bx = rnd() * W, by = eh * (.63 + rnd() * .09), brx = ew * (.13 + rnd() * .16);
      var col2 = pal[Math.floor(rnd() * pal.length)];
      var gr = g.createRadialGradient(bx, by, 0, bx, by, brx);
      gr.addColorStop(0, 'rgba(' + col2.join(',') + ',.16)');
      gr.addColorStop(1, 'rgba(' + col2.join(',') + ',0)');
      g.fillStyle = gr;
      g.save(); g.translate(bx, by); g.scale(1, .26);
      g.beginPath(); g.arc(0, 0, brx, 0, 6.283); g.fill(); g.restore();
    }
    farCarpet = c;
  }
  /* 按密度场加权采样横向位置：花丛自然聚团，留出草色间隙 */
  function weightedX(rnd, bandV) {
    var N = 64, w = [], sum = 0;
    for (var i = 0; i < N; i++) {
      var d = .14 + patchDensity(i / N, bandV) * .86;
      w.push(d); sum += d;
    }
    var pick = rnd() * sum, acc = 0, idx = 0;
    for (var j = 0; j < N; j++) { acc += w[j]; if (acc >= pick) { idx = j; break; } }
    return ((idx + rnd()) / N * 1.20 - .10) * ew;
  }
  function buildMeadow() {
    hills = [];
    var hillCfg = [
      { base: .62, amp: .075, col: [156,196,186], alpha: .62, freq: 2.6, phase: 1.1 },
      { base: .68, amp: .058, col: [120,178,152], alpha: .76, freq: 3.8, phase: 2.9 },
      { base: .74, amp: .042, col: [88,154,118],  alpha: .90, freq: 5.1, phase: 4.5 }
    ];
    for (var r = 0; r < hillCfg.length; r++) {
      var HC = hillCfg[r], pts = [], n = 96;
      for (var i = 0; i <= n; i++) {
        var u = i / n;
        var relief = fbm(u * HC.freq + HC.phase, HC.phase, 4) * .76
                   + Math.sin(u * HC.freq * 2.2 + HC.phase) * .16 - .42;
        pts.push({ x: u * 1.2 - .1, y: HC.base - relief * HC.amp * 1.8 });
      }
      hills.push({ cfg: HC, pts: pts });
    }
    buildFarCarpet();
    /* 四层景深花簇：花朵大、花茎细短柔韧，一株带分枝与多花多叶。
       n 簇数、size 花朵半径、h 茎高相对花朵直径约 1.5~3.2，彻底修正比例 */
    flowerLayers = [];
    var cfg = [
      { n: 190, base: .78, hMin: .020, hMax: .052, size: 4.2, sway: .55, alpha: .86, depth: .20, leaf: [116,168,112], ground: [140,194,132] },
      { n: 185, base: .86, hMin: .036, hMax: .082, size: 7.4, sway: .95, alpha: .95, depth: .48, leaf: [88,150,92],   ground: [108,174,100] },
      { n: 145, base: .94, hMin: .058, hMax: .125, size: 11.8, sway: 1.30, alpha: 1.0, depth: .78, leaf: [64,128,74],  ground: [80,152,82] },
      { n: 82,  base: 1.03, hMin: .085, hMax: .175, size: 17.5, sway: 1.65, alpha: 1.0, depth: 1.0, leaf: [46,110,62],  ground: [66,138,70] }
    ];
    var vScale = eh / 900 + .35, wScale = ew / 1440 + .45;
    for (var L = 0; L < cfg.length; L++) {
      var C = cfg[L], rnd = mulberry32(2300 + L * 173), flowers = [];
      for (var k = 0, fn = scaledCount(C.n); k < fn; k++) {
        var sz = C.size * (.72 + rnd() * .62) * vScale;
        var h = eh * lerp(C.hMin, C.hMax, rnd()) + sz * (1.4 + rnd() * 1.2);
        /* 花茎极细：约为花朵直径的 1/18~1/26，不再粗如竹签 */
        var stemW = clamp(sz * (.045 + rnd() * .022), .45, 1.55) * (.7 + L * .12);
        var c0 = PALETTES[L][Math.floor(rnd() * PALETTES[L].length)];
        var kind = Math.floor(rnd() * 10);   /* 10 种花型混种 */
        /* 一株带 0~2 条侧枝，每枝顶一朵小花或花苞，形成饱满花簇 */
        var branches = [], bn = (L >= 2 ? (rnd() < .72 ? 2 : 1) : (rnd() < .42 ? 1 : 0));
        for (var bi = 0; bi < bn; bi++) {
          branches.push({
            at: .38 + rnd() * .34,           /* 分枝起点高度比例 */
            side: (bi % 2 ? 1 : -1) * (rnd() < .5 ? 1 : -1),
            len: h * (.28 + rnd() * .26),
            size: sz * (.52 + rnd() * .28),
            kind: rnd() < .65 ? kind : Math.floor(rnd() * 10),
            col: rnd() < .72 ? c0 : PALETTES[L][Math.floor(rnd() * PALETTES[L].length)],
            core: CORES[Math.floor(rnd() * CORES.length)],
            spin: rnd() * 6.283,
            bud: rnd() < .26
          });
        }
        /* 近景按景深保留部分逐株活花：与烘焙花海共用视差与阵风基底，再叠加独立阻尼摆动 */
        var liveRate = (L === 1 ? .18 : L === 2 ? .38 : .60) * (lowDensity ? densityScale : 1);
        flowers.push({
          x: weightedX(rnd, L * .3 + .2),
          y: eh * C.base + (rnd() - .5) * eh * .040,
          h: h, w: stemW, size: sz,
          kind: kind, petals: 5 + Math.floor(rnd() * 4),
          col: c0, core: CORES[Math.floor(rnd() * CORES.length)],
          phase: rnd() * 6.283,
          freq: .85 + rnd() * .65,
          lean: (rnd() - .5) * .46,
          bend: 0,
          vel: 0,
          spin: rnd() * 6.283,
          bud: rnd() < .16,
          branches: branches,
          leaves: 2 + Math.floor(rnd() * 3),  /* 茎上 2~4 片错落细叶 */
          leafTone: rnd(),
          live: L >= 1 && rnd() < liveRate
        });
      }
      /* 按 x 排序，便于近处大花自然叠压远处小花 */
      flowers.sort(function (a, b2) { return a.y - b2.y; });
      flowerLayers.push({
        cfg: C, flowers: flowers,
        liveFlowers: flowers.filter(function (f) { return f.live; })
      });
    }
    bakeFlowerLayers();
    /* 前景柔焦大花：相机浅景深，从画面底缘与两侧探入 */
    var fr = mulberry32(7193);
    foreBlooms = [];
    var foreN = scaledCount(6);
    for (var f = 0; f < foreN; f++) {
      var fc = PALETTES[3][Math.floor(fr() * PALETTES[3].length)];
      var fs = (34 + fr() * 22) * vScale;
      foreBlooms.push({
        x: (f + .25 + fr() * .5) / foreN * ew * 1.24 - ew * .12,
        y: eh * (1.04 + fr() * .12),
        h: eh * (.16 + fr() * .12) + fs * 1.8,
        w: clamp(fs * .05, .8, 2.0) * wScale,
        size: fs,
        kind: Math.floor(fr() * 10),
        petals: 6 + Math.floor(fr() * 3),
        col: fc, core: CORES[Math.floor(fr() * CORES.length)],
        lean: (fr() - .5) * .26, spin: fr() * 6.283
      });
    }
    /* 花间金色光斑（bokeh） */
    var br = mulberry32(4421);
    bokeh = [];
    for (var d = 0, dn = scaledCount(16); d < dn; d++) bokeh.push({
      x: br() * ew, y: eh * (.40 + br() * .55),
      r: 3 + br() * 9, ph: br() * 6.283, a: .06 + br() * .14,
      vx: (br() - .5) * 5, vy: -3 - br() * 7
    });
    buildGroundDetail();
    bakeForeBlooms();
  }
  /* 近景草地细节：填补终章视差上移后露出的大片纯绿草坪，全部离屏烘焙到 groundTex */
  function buildGroundDetail() {
    var gr = mulberry32(8631), i, bladeN, petalN, bloomN;
    var bands = [], blades = [], petals = [], blooms = [];
    /* 草坡受光/背光斑块：打破纯色，营造缓坡起伏 */
    var grassN = scaledCount(7);
    for (i = 0; i < grassN; i++) bands.push({
      x: (i + gr() * .7) / grassN * ew * 1.24 - ew * .12,
      y: eh * (.98 + gr() * .52),
      rx: ew * (.14 + gr() * .20), ry: eh * (.05 + gr() * .07),
      warm: gr() < .55, a: .10 + gr() * .14
    });
    /* 细密草叶：成簇、长短错落、深浅交叠 */
    for (i = 0, bladeN = scaledCount(560); i < bladeN; i++) {
      var bx = (gr() * 1.24 - .12) * ew, by = eh * (.86 + gr() * .68);
      var tone = gr();
      blades.push({
        x: bx, y: by, h: (12 + gr() * 34) * (eh / 900 + .35),
        lean: (gr() - .5) * .48, tone: tone,
        col: mixRgb([54,116,64], [158,202,118], tone),
        w: (.8 + gr() * 1.1) * (ew / 1440 + .5)
      });
    }
    /* 满地散落彩色花瓣：从花丛脚一直铺到近景草地，多色、分远近 */
    var petalCols = [
      [255,138,180], [255,184,132], [255,216,112], [216,170,242],
      [255,106,152], [255,238,228], [255,162,200], [244,198,230]
    ];
    for (i = 0, petalN = scaledCount(260); i < petalN; i++) {
      var depth = gr();   /* 0 远 ~ 1 近：越近越大、越清晰 */
      petals.push({
        x: (gr() * 1.26 - .13) * ew, y: eh * (.60 + depth * .94),
        r: (2.2 + gr() * 4.6) * (.55 + depth * .75) * (eh / 900 + .4),
        rot: gr() * 6.283,
        col: petalCols[Math.floor(gr() * petalCols.length)],
        a: (.46 + gr() * .46) * (.65 + depth * .35),
        flip: gr() < .5 ? 1 : -1
      });
    }
    /* 低矮贴地小花：细碎白/黄/粉/紫花点，让花丛脚下也有繁花余韵 */
    var gc = [[255,250,240], [255,224,150], [255,180,205], [236,210,248], [255,208,176]];
    for (i = 0, bloomN = scaledCount(150); i < bloomN; i++) {
      blooms.push({
        x: (gr() * 1.24 - .12) * ew, y: eh * (.86 + gr() * .68),
        h: (6 + gr() * 14) * (eh / 900 + .35),
        size: (3.2 + gr() * 3.8) * (eh / 900 + .4),
        col: gc[Math.floor(gr() * gc.length)], core: [255,214,120],
        kind: Math.floor(gr() * 10), phase: gr() * 6.283,
        lean: (gr() - .5) * .34
      });
    }
    bakeGroundDetail(bands, blades, petals, blooms);
  }
  /* 草坡光斑、草叶、落瓣与贴地小花一次烘焙：尺寸变化时才重建，逐帧仅一张离屏图叠加 */
  function bakeGroundDetail(bands, blades, petals, blooms) {
    groundTex = document.createElement('canvas');
    groundTex.width = Math.ceil(ew * 1.4); groundTex.height = Math.ceil(eh * 1.7);
    var g = groundTex.getContext('2d');
    g.translate(ew * .2, 0);
    var b, i, G, P, B;
    for (b = 0; b < bands.length; b++) {
      var BAND = bands[b];
      var col = BAND.warm ? '196,222,138' : '44,112,62';
      var bg = g.createRadialGradient(BAND.x, BAND.y, 0, BAND.x, BAND.y, BAND.rx);
      bg.addColorStop(0, 'rgba(' + col + ',' + BAND.a.toFixed(3) + ')');
      bg.addColorStop(1, 'rgba(' + col + ',0)');
      g.fillStyle = bg;
      g.save(); g.translate(BAND.x, BAND.y); g.scale(1, BAND.ry / BAND.rx);
      g.beginPath(); g.arc(0, 0, BAND.rx, 0, 6.283); g.fill(); g.restore();
    }
    for (i = 0; i < blades.length; i++) {
      G = blades[i];
      var bend = G.lean;
      var tipX = G.x + Math.sin(bend) * G.h, tipY = G.y - Math.cos(bend) * G.h;
      g.strokeStyle = 'rgba(' + G.col.join(',') + ',' + (.42 + G.tone * .38).toFixed(3) + ')';
      g.lineWidth = G.w; g.lineCap = 'round';
      g.beginPath(); g.moveTo(G.x, G.y);
      g.quadraticCurveTo(G.x + Math.sin(bend) * G.h * .35, G.y - G.h * .55, tipX, tipY);
      g.stroke();
    }
    for (i = 0; i < petals.length; i++) {
      P = petals[i];
      var pc = tintCol(P.col, .85);
      var pr = P.r, rgb = pc.join(',');
      g.save(); g.translate(P.x, P.y); g.rotate(P.rot); g.scale(P.flip, 1);
      g.globalAlpha = P.a;
      g.fillStyle = 'rgba(32,84,48,.18)';
      g.beginPath(); g.ellipse(1, 1.6, pr * 1.15, pr * .60, 0, 0, 6.283); g.fill();
      var pg = g.createLinearGradient(-pr, -pr * .6, pr, pr * .6);
      pg.addColorStop(0, 'rgba(' + rgb + ',.78)');
      pg.addColorStop(1, 'rgba(' + rgb + ',1)');
      g.fillStyle = pg;
      g.beginPath();
      g.moveTo(-pr * .95, 0);
      g.bezierCurveTo(-pr * .85, -pr * .82, -pr * .18, -pr * 1.02, 0, -pr * .68);
      g.bezierCurveTo(pr * .18, -pr * 1.02, pr * .85, -pr * .82, pr * .95, 0);
      g.bezierCurveTo(pr * .72, pr * .78, -pr * .72, pr * .78, -pr * .95, 0);
      g.closePath(); g.fill();
      g.strokeStyle = 'rgba(255,252,246,.42)'; g.lineWidth = .55;
      g.beginPath(); g.moveTo(-pr * .62, 0); g.lineTo(pr * .40, -pr * .06); g.stroke();
      g.restore();
    }
    for (i = 0; i < blooms.length; i++) {
      B = blooms[i];
      var tx = B.x + Math.sin(B.lean) * B.h, ty = B.y - Math.cos(B.lean) * B.h;
      g.strokeStyle = 'rgba(72,132,78,.62)'; g.lineWidth = 1; g.lineCap = 'round';
      g.beginPath(); g.moveTo(B.x, B.y); g.lineTo(tx, ty); g.stroke();
      drawBlossom(g, tx, ty, B.size, 5, B.col, B.core, B.phase, .78, B.kind);
    }
  }
  /* 花海按景深各烘焙一张离屏图：每帧仅 4 次 drawImage + 极轻整体摇曳，
     不再逐帧重绘上千株花的茎叶与花冠，彻底释放主线程输入响应 */
  function bakeFlowerLayers() {
    var bw = Math.ceil(ew * 1.4), bh = Math.ceil(eh * 1.05), y0 = eh * .45;
    var s = .85;   /* 盛放态代表花型：花海体量固定，繁盛氛围由光色与落瓣承载 */
    for (var L = 0; L < flowerLayers.length; L++) {
      var layer = flowerLayers[L], C = layer.cfg, flowers = layer.flowers;
      var c = document.createElement('canvas');
      c.width = bw; c.height = bh;
      var g = c.getContext('2d');
      g.translate(ew * .2, -y0);
      var leafRgb = airTint(C.leaf, C.depth).join(',');
      var open = clamp(.55 + s * .55, .55, 1);
      for (var i = 0; i < flowers.length; i++) {
        var F = flowers[i];
        if (F.live) continue;   /* 活花留给逐帧独立摆动，避免与烘焙静态花重叠 */
        var bend = F.lean;
        var tipX = F.x + Math.sin(bend) * F.h;
        var tipY = F.y - Math.cos(bend) * F.h;
        drawStem(g, F.x, F.y, tipX, tipY, bend, F.w, leafRgb, C.alpha,
                 F.size < 5 ? 1 : F.leaves, F.size);
        for (var bi = 0; bi < F.branches.length; bi++) {
          var Br = F.branches[bi], u = Br.at, omt = 1 - u;
          var bx0 = omt * omt * F.x + 2 * omt * u * (F.x + Math.sin(bend) * F.h * .30) + u * u * tipX;
          var by0 = omt * omt * F.y + 2 * omt * u * (F.y - F.h * .55) + u * u * tipY;
          var bBend = bend + Br.side * .42;
          var bx1 = bx0 + Math.sin(bBend) * Br.len;
          var by1 = by0 - Math.cos(bBend) * Br.len;
          g.strokeStyle = 'rgba(' + leafRgb + ',' + (C.alpha * .82).toFixed(3) + ')';
          g.lineWidth = F.w * .68; g.lineCap = 'round';
          g.beginPath(); g.moveTo(bx0, by0);
          g.quadraticCurveTo(bx0 + Math.sin(bBend) * Br.len * .30, by0 - Br.len * .55, bx1, by1);
          g.stroke();
          var bOpen = open * (Br.bud ? .42 : 1);
          var bCol = tintCol(airTint(Br.col, C.depth), s);
          if (Br.bud) drawBud(g, bx1, by1, Br.size * bOpen, bCol.join(','), leafRgb, C.alpha, bBend);
          else drawBlossom(g, bx1, by1, Br.size * bOpen, F.petals, bCol, Br.core,
                           Br.spin + bBend * .5, C.alpha * .94, Br.kind);
        }
        var fOpen = open * (F.bud ? .48 : 1);
        var col = tintCol(airTint(F.col, C.depth), s);
        if (F.bud) drawBud(g, tipX, tipY, F.size * fOpen, col.join(','), leafRgb, C.alpha, bend);
        else drawBlossom(g, tipX, tipY, F.size * fOpen, F.petals, col, F.core,
                         F.spin + bend * .5, C.alpha, F.kind);
      }
      /* 连绵草地基底：遮住花根、连成花海，底边超画避免视差露白 */
      var gb = g.createLinearGradient(0, eh * (C.base - .03), 0, eh * 1.5);
      gb.addColorStop(0, 'rgba(' + C.ground.join(',') + ',0)');
      gb.addColorStop(.34, 'rgba(' + C.ground.join(',') + ',' + C.alpha + ')');
      gb.addColorStop(1, 'rgba(' + C.ground.join(',') + ',' + C.alpha + ')');
      g.fillStyle = gb;
      g.beginPath(); g.moveTo(-ew * .1, eh * 1.5);
      for (var gx = -ew * .1; gx <= ew * 1.1; gx += 26) {
        var gy = eh * C.base + Math.sin(gx * .010 + L * 2) * (5 + L * 2) + Math.cos(gx * .027) * 3;
        g.lineTo(gx, gy);
      }
      g.lineTo(ew * 1.1, eh * 1.5); g.closePath(); g.fill();
      layer.tex = c;
      layer.bend = 0;
      layer.vel = 0;
      layer.flowers = null;
    }
  }
  /* 前景柔焦大花合并烘焙进 groundTex：含 4.5px 模糊，逐帧少一次全屏叠加 */
  function bakeForeBlooms() {
    var g = groundTex.getContext('2d');
    g.save();
    g.filter = 'blur(4.5px)';
    for (var f = 0; f < foreBlooms.length; f++) {
      var B = foreBlooms[f];
      var bt = B.lean;
      var bx = B.x + Math.sin(bt) * B.h, by = B.y - Math.cos(bt) * B.h;
      g.strokeStyle = 'rgba(54,116,68,.48)'; g.lineWidth = B.w; g.lineCap = 'round';
      g.beginPath(); g.moveTo(B.x, B.y + eh * .1);
      g.quadraticCurveTo(B.x + Math.sin(bt) * B.h * .3, B.y - B.h * .5, bx, by);
      g.stroke();
      drawBlossom(g, bx, by, B.size, B.petals, B.col, B.core, B.spin + bt * .4, .58, B.kind);
    }
    g.restore();
    foreBlooms = [];
  }
  function sizeMeadow() {
    ew = window.innerWidth; eh = window.innerHeight;
    buildMeadow();
  }
  /* 十种真实花型：0 雏菊 / 1 重瓣蔷薇 / 2 虞美人 / 3 风铃草 /
     4 绣球 / 5 鸢尾 / 6 矢车菊 / 7 金盏菊 / 8 薰衣草穗 / 9 三色堇。
     右上受光：瓣面按朝向明暗交替，花心带立体暗影与高光 */
  /* 花型精灵：按 (花型, 瓣数, 粗量化花色, 花心) 缓存，色差 ≤8/通道，肉眼不可辨 */
  function getBlossomSprite(kind, num, col, core) {
    var r = clamp((col[0] + 8) >> 4, 0, 15) * 16;
    var g = clamp((col[1] + 8) >> 4, 0, 15) * 16;
    var b = clamp((col[2] + 8) >> 4, 0, 15) * 16;
    var key = kind + '|' + num + '|' + r + ',' + g + ',' + b + '|' + core.join(',');
    return spriteCacheSet(blossomSpriteCache, key, function () {
      var c = document.createElement('canvas');
      c.width = BLOSSOM_SPRITE_SIZE; c.height = BLOSSOM_SPRITE_SIZE;
      var g2 = c.getContext('2d');
      g2.translate(BLOSSOM_SPRITE_HALF, BLOSSOM_SPRITE_HALF);
      drawBlossomRaw(g2, [r, g, b], core, BLOSSOM_SPRITE_R, num, kind, 1);
      return c;
    });
  }
  function drawBlossom(ctx, x, y, size, num, col, core, spin, alpha, kind) {
    if (alpha <= .01 || size <= .4) return;
    var tex = getBlossomSprite(kind | 0, num, col, core);
    var s = size / BLOSSOM_SPRITE_R;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(spin);
    ctx.globalAlpha *= alpha;
    ctx.drawImage(tex, -BLOSSOM_SPRITE_HALF * s, -BLOSSOM_SPRITE_HALF * s, BLOSSOM_SPRITE_SIZE * s, BLOSSOM_SPRITE_SIZE * s);
    ctx.restore();
  }
  /* 原始矢量花型绘制：仅在精灵缓存未命中时调用，尺寸固定为 BLOSSOM_SPRITE_R */
  function drawBlossomRaw(ctx, col, core, size, num, kind, alpha) {
    ctx.save();
    var rgb = col[0] + ',' + col[1] + ',' + col[2];
    var lit = Math.round(lerp(col[0], 255, .24)) + ',' + Math.round(lerp(col[1], 250, .24)) + ',' + Math.round(lerp(col[2], 236, .20));
    var shd = Math.round(lerp(col[0], 108, .24)) + ',' + Math.round(lerp(col[1], 62, .24)) + ',' + Math.round(lerp(col[2], 84, .22));
    var coreRgb = core.join(',');
    var k = kind | 0;
    if (k === 0) {
      /* 雏菊/洋甘菊：细长放射瓣 + 凸起暖金花盘 */
      var dn = Math.min(18, Math.max(10, num + 6));
      for (var p = 0; p < dn; p++) {
        var pa = p / dn * 6.283;
        ctx.save(); ctx.rotate(pa);
        ctx.fillStyle = 'rgba(' + (Math.cos(pa + .7) > .1 ? lit : rgb) + ',' + (alpha * (.88 + .10 * Math.sin(p * 2.3))).toFixed(3) + ')';
        ctx.beginPath(); ctx.ellipse(0, -size * .74, size * .16, size * .70, 0, 0, 6.283); ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = 'rgba(' + shd + ',' + (alpha * .5).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(0, size * .04, size * .30, 0, 6.283); ctx.fill();
      ctx.fillStyle = 'rgba(' + coreRgb + ',' + alpha.toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(0, 0, size * .27, 0, 6.283); ctx.fill();
      ctx.fillStyle = 'rgba(255,250,220,' + (alpha * .55).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(-size * .07, -size * .07, size * .10, 0, 6.283); ctx.fill();
    } else if (k === 1) {
      /* 重瓣蔷薇/月季：外圈 5 宽瓣 + 内圈 5 小瓣错位，花心卷曲暗影 */
      for (var q = 0; q < 5; q++) {
        ctx.save(); ctx.rotate(q / 5 * 6.283);
        ctx.fillStyle = 'rgba(' + (q % 2 ? rgb : lit) + ',' + (alpha * .94).toFixed(3) + ')';
        ctx.beginPath(); ctx.ellipse(0, -size * .60, size * .48, size * .56, 0, 0, 6.283); ctx.fill();
        ctx.restore();
      }
      for (var q2 = 0; q2 < 5; q2++) {
        ctx.save(); ctx.rotate(q2 / 5 * 6.283 + .63);
        ctx.fillStyle = 'rgba(' + (q2 % 2 ? shd : rgb) + ',' + (alpha * .92).toFixed(3) + ')';
        ctx.beginPath(); ctx.ellipse(0, -size * .32, size * .30, size * .34, 0, 0, 6.283); ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = 'rgba(' + coreRgb + ',' + (alpha * .85).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(0, 0, size * .15, 0, 6.283); ctx.fill();
    } else if (k === 2) {
      /* 虞美人：4 枚绢质薄瓣 + 深紫花心与放射黑雄蕊 */
      for (var p2 = 0; p2 < 4; p2++) {
        ctx.save(); ctx.rotate(p2 * 1.571 + .3);
        ctx.fillStyle = 'rgba(' + (p2 % 2 ? rgb : lit) + ',' + (alpha * .82).toFixed(3) + ')';
        ctx.beginPath(); ctx.moveTo(0, 0);
        ctx.bezierCurveTo(-size * .62, -size * .34, -size * .72, -size * 1.02, 0, -size * .96);
        ctx.bezierCurveTo(size * .72, -size * 1.02, size * .62, -size * .34, 0, 0);
        ctx.fill();
        ctx.strokeStyle = 'rgba(' + shd + ',' + (alpha * .30).toFixed(3) + ')'; ctx.lineWidth = .5;
        ctx.beginPath(); ctx.moveTo(0, -size * .12); ctx.lineTo(0, -size * .82); ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = 'rgba(64,36,58,' + (alpha * .88).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(0, 0, size * .22, 0, 6.283); ctx.fill();
      ctx.strokeStyle = 'rgba(48,30,44,' + (alpha * .75).toFixed(3) + ')'; ctx.lineWidth = .6;
      for (var st = 0; st < 8; st++) {
        var sa = st / 8 * 6.283;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(sa) * size * .34, Math.sin(sa) * size * .34); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(' + coreRgb + ',' + alpha.toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(0, 0, size * .09, 0, 6.283); ctx.fill();
    } else if (k === 3) {
      /* 风铃草：向下垂坠钟形花冠 + 顶部花萼 */
      ctx.fillStyle = 'rgba(' + shd + ',' + (alpha * .80).toFixed(3) + ')';
      ctx.beginPath(); ctx.ellipse(0, -size * .52, size * .28, size * .16, 0, 0, 6.283); ctx.fill();
      var cg = ctx.createLinearGradient(-size * .5, -size * .4, size * .5, size * .8);
      cg.addColorStop(0, 'rgba(' + lit + ',' + alpha.toFixed(3) + ')');
      cg.addColorStop(1, 'rgba(' + rgb + ',' + (alpha * .88).toFixed(3) + ')');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.moveTo(-size * .26, -size * .42);
      ctx.bezierCurveTo(-size * .78, -size * .10, -size * .68, size * .68, -size * .48, size * .82);
      ctx.quadraticCurveTo(-size * .24, size * .58, 0, size * .86);
      ctx.quadraticCurveTo(size * .24, size * .58, size * .48, size * .82);
      ctx.bezierCurveTo(size * .68, size * .68, size * .78, -size * .10, size * .26, -size * .42);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(' + coreRgb + ',' + (alpha * .7).toFixed(3) + ')';
      ctx.beginPath(); ctx.ellipse(0, size * .42, size * .18, size * .26, 0, 0, 6.283); ctx.fill();
    } else if (k === 4) {
      /* 绣球：半球花序由多枚四瓣小花聚合，明暗错落 */
      var cl = [[0,-.05],[-.52,-.18],[.52,-.18],[-.36,.42],[.36,.42],[0,.48],[-.62,.28],[.62,.28],[0,-.60]];
      for (var c2 = 0; c2 < cl.length; c2++) {
        var bx = cl[c2][0] * size * .80, by = cl[c2][1] * size * .80;
        var shade = c2 % 3 === 0 ? lit : (c2 % 3 === 1 ? rgb : shd);
        for (var f2 = 0; f2 < 4; f2++) {
          ctx.save(); ctx.translate(bx, by); ctx.rotate(f2 * 1.571 + c2);
          ctx.fillStyle = 'rgba(' + shade + ',' + (alpha * (.80 + .14 * Math.sin(c2 + f2))).toFixed(3) + ')';
          ctx.beginPath(); ctx.ellipse(0, -size * .17, size * .14, size * .20, 0, 0, 6.283); ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = 'rgba(' + coreRgb + ',' + (alpha * .55).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(bx, by, size * .055, 0, 6.283); ctx.fill();
      }
    } else if (k === 5) {
      /* 鸢尾/蝴蝶花：3 上立瓣 + 3 下垂瓣 + 金黄须毛 */
      for (var u = 0; u < 3; u++) {
        ctx.save(); ctx.rotate((u - 1) * .58);
        ctx.fillStyle = 'rgba(' + (u === 1 ? lit : rgb) + ',' + (alpha * .90).toFixed(3) + ')';
        ctx.beginPath(); ctx.ellipse(0, -size * .58, size * .26, size * .56, 0, 0, 6.283); ctx.fill();
        ctx.restore();
      }
      for (var d2 = 0; d2 < 3; d2++) {
        ctx.save(); ctx.rotate(Math.PI + (d2 - 1) * .62);
        ctx.fillStyle = 'rgba(' + (d2 === 1 ? rgb : shd) + ',' + (alpha * .86).toFixed(3) + ')';
        ctx.beginPath(); ctx.ellipse(0, -size * .60, size * .32, size * .58, 0, 0, 6.283); ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = 'rgba(' + coreRgb + ',' + alpha.toFixed(3) + ')'; ctx.lineWidth = Math.max(.8, size * .07);
      ctx.beginPath(); ctx.moveTo(-size * .10, size * .06); ctx.lineTo(-size * .18, size * .46);
      ctx.moveTo(size * .10, size * .06); ctx.lineTo(size * .18, size * .46); ctx.stroke();
    } else if (k === 6) {
      /* 矢车菊：细齿放射瓣 + 深色花心环 */
      var cn = Math.min(16, Math.max(10, num + 7));
      for (var p3 = 0; p3 < cn; p3++) {
        ctx.save(); ctx.rotate(p3 / cn * 6.283);
        ctx.fillStyle = 'rgba(' + (p3 % 2 ? lit : rgb) + ',' + (alpha * .90).toFixed(3) + ')';
        ctx.beginPath();
        ctx.moveTo(-size * .11, -size * .24);
        ctx.lineTo(-size * .18, -size * .84);
        ctx.lineTo(-size * .06, -size * .96); ctx.lineTo(0, -size * .82);
        ctx.lineTo(size * .06, -size * .96); ctx.lineTo(size * .18, -size * .84);
        ctx.lineTo(size * .11, -size * .24);
        ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = 'rgba(' + shd + ',' + (alpha * .9).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(0, 0, size * .28, 0, 6.283); ctx.fill();
      ctx.fillStyle = 'rgba(' + coreRgb + ',' + (alpha * .75).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(0, 0, size * .16, 0, 6.283); ctx.fill();
    } else if (k === 7) {
      /* 金盏菊/万寿菊：三圈密集细瓣层叠成半球 */
      for (var ring = 0; ring < 3; ring++) {
        var rn = 9 + ring * 2, rr = 1 - ring * .24;
        for (var rp = 0; rp < rn; rp++) {
          ctx.save(); ctx.rotate((rp + ring * .5) / rn * 6.283);
          var rc = ring === 0 ? (rp % 2 ? rgb : lit) : (ring === 1 ? rgb : shd);
          ctx.fillStyle = 'rgba(' + rc + ',' + (alpha * .92).toFixed(3) + ')';
          ctx.beginPath(); ctx.ellipse(0, -size * .62 * rr, size * .17 * rr, size * .58 * rr, 0, 0, 6.283); ctx.fill();
          ctx.restore();
        }
      }
      ctx.fillStyle = 'rgba(' + coreRgb + ',' + alpha.toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(0, 0, size * .18, 0, 6.283); ctx.fill();
    } else if (k === 8) {
      /* 薰衣草穗：纵向串状排列的小花苞 */
      for (var sp2 = 0; sp2 < 7; sp2++) {
        var sy = -size * .92 + sp2 * size * .28, sw = size * (.30 - Math.abs(sp2 - 3) * .045);
        for (var side = -1; side <= 1; side += 2) {
          ctx.fillStyle = 'rgba(' + (sp2 % 2 ? lit : (side > 0 ? rgb : shd)) + ',' + (alpha * .88).toFixed(3) + ')';
          ctx.beginPath(); ctx.ellipse(side * sw * .62, sy, sw * .58, size * .20, side * .35, 0, 6.283); ctx.fill();
        }
      }
      ctx.fillStyle = 'rgba(' + lit + ',' + (alpha * .9).toFixed(3) + ')';
      ctx.beginPath(); ctx.ellipse(0, -size * 1.00, size * .16, size * .22, 0, 0, 6.283); ctx.fill();
    } else {
      /* 三色堇：5 瓣（下瓣大且带深色斑纹） */
      for (var v = 0; v < 2; v++) {
        ctx.save(); ctx.rotate((v === 0 ? -1 : 1) * .55);
        ctx.fillStyle = 'rgba(' + (v === 0 ? lit : rgb) + ',' + (alpha * .90).toFixed(3) + ')';
        ctx.beginPath(); ctx.ellipse(0, -size * .56, size * .32, size * .52, 0, 0, 6.283); ctx.fill();
        ctx.restore();
      }
      for (var v2 = 0; v2 < 2; v2++) {
        ctx.save(); ctx.rotate(Math.PI * .5 + (v2 === 0 ? -.28 : .28));
        ctx.fillStyle = 'rgba(' + rgb + ',' + (alpha * .88).toFixed(3) + ')';
        ctx.beginPath(); ctx.ellipse(0, -size * .58, size * .34, size * .48, 0, 0, 6.283); ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = 'rgba(' + lit + ',' + (alpha * .94).toFixed(3) + ')';
      ctx.beginPath(); ctx.ellipse(0, size * .50, size * .40, size * .46, 0, 0, 6.283); ctx.fill();
      ctx.fillStyle = 'rgba(' + shd + ',' + (alpha * .62).toFixed(3) + ')';
      ctx.beginPath(); ctx.ellipse(0, size * .46, size * .22, size * .20, 0, 0, 6.283); ctx.fill();
      ctx.fillStyle = 'rgba(' + coreRgb + ',' + alpha.toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(0, 0, size * .16, 0, 6.283); ctx.fill();
    }
    ctx.restore();
  }
  function drawHills(sp) {
    for (var r = 0; r < hills.length; r++) {
      var H = hills[r], C = H.cfg;
      var py = -sp * eh * (.07 + r * .03);
      ectx.save(); ectx.translate(-(ptx * (r + 1) * ew * .0025), py);
      var col = mixRgb(C.col, [172,210,166], bloom * .16);
      var g = ectx.createLinearGradient(0, eh * (C.base - C.amp * 1.6), 0, eh * 1.5);
      g.addColorStop(0, 'rgba(' + col.join(',') + ',' + C.alpha + ')');
      g.addColorStop(1, 'rgba(' + col.join(',') + ',' + (C.alpha * .94) + ')');
      ectx.fillStyle = g;
      ectx.beginPath();
      ectx.moveTo(H.pts[0].x * ew, eh * 1.5);
      for (var i = 0; i < H.pts.length; i++) ectx.lineTo(H.pts[i].x * ew, H.pts[i].y * eh);
      ectx.lineTo(H.pts[H.pts.length - 1].x * ew, eh * 1.5);
      ectx.closePath(); ectx.fill();
      ectx.restore();
    }
    /* 远山细碎花毯：最缓视差一次叠加，营造漫山遍野的远景花海 */
    if (farCarpet) {
      ectx.save();
      ectx.drawImage(farCarpet, -ew * .04 - ptx * ew * .004, -sp * eh * .08);
      ectx.restore();
    }
  }
  /* 绘制一根柔韧细茎（二次贝塞尔）+ 沿茎错落的细长叶 */
  function drawStem(ctx, x0, y0, x1, y1, bend, w, leafRgb, alpha, leaves, size) {
    var cx = x0 + Math.sin(bend) * (y0 - y1) * .30, cy = y0 - (y0 - y1) * .55;
    ctx.strokeStyle = 'rgba(' + leafRgb + ',' + (alpha * .90).toFixed(3) + ')';
    ctx.lineWidth = w; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(cx, cy, x1, y1); ctx.stroke();
    for (var j = 0; j < leaves; j++) {
      var u = .22 + j / Math.max(1, leaves) * .52;
      var omt = 1 - u;
      var lx = omt * omt * x0 + 2 * omt * u * cx + u * u * x1;
      var ly = omt * omt * y0 + 2 * omt * u * cy + u * u * y1;
      var side = (j % 2 ? 1 : -1);
      var ll = Math.max(2.4, size * .62), lw = Math.max(.9, size * .15);
      ctx.fillStyle = 'rgba(' + leafRgb + ',' + (alpha * (.74 + (j % 2) * .10)).toFixed(3) + ')';
      ctx.beginPath();
      ctx.ellipse(lx + side * ll * .46, ly - ll * .10, ll * .5, lw,
                  side * -.62 + bend * .5, 0, 6.283);
      ctx.fill();
    }
  }
  /* 绘制花苞：细萼 + 收拢花瓣 */
  function drawBud(ctx, x, y, size, rgb, leafRgb, alpha, tilt) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(tilt);
    ctx.fillStyle = 'rgba(' + leafRgb + ',' + (alpha * .88).toFixed(3) + ')';
    ctx.beginPath(); ctx.ellipse(0, size * .30, size * .22, size * .16, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = 'rgba(' + rgb + ',' + (alpha * .90).toFixed(3) + ')';
    ctx.beginPath();
    ctx.moveTo(0, -size * .66);
    ctx.bezierCurveTo(size * .42, -size * .30, size * .32, size * .24, 0, size * .28);
    ctx.bezierCurveTo(-size * .32, size * .24, -size * .42, -size * .30, 0, -size * .66);
    ctx.fill();
    ctx.restore();
  }
  function drawMeadow(t, dt, gust, sp) {
    drawHills(sp);
    /* 烘焙花海提供柔和风浪基底，近景活花叠加逐株阻尼摆动，避免整片刚体倾斜 */
    for (var L = 0; L < flowerLayers.length; L++) {
      var layer = flowerLayers[L], C = layer.cfg;
      var layerTarget = Math.sin(t * (.31 + L * .09) + L * 1.9) * (.004 + gust * .006) * C.sway
                      + Math.sin(t * (.67 + L * .11) + L * 2.7) * (.002 + gust * .003) * C.sway;
      var px = -(ptx * (L + 1) * ew * .007);
      var py = -sp * eh * (.15 + L * .10);
      /* 手拨花海：仅指针进入该层花冠带时给弹性冲量，近层更强、离带迅速归零 */
      var ldx = (ptrPX - (ew * .5 + px)) / (ew * .65);
      var ldy = (ptrPY - (eh * (.74 + L * .07) + py)) / (eh * (.12 + L * .04));
      var lDist2 = ldx * ldx + ldy * ldy;
      if (dt > 0 && ptrPVX && lDist2 < 1) {
        var lFall = 1 - Math.sqrt(lDist2);
        var lPush = clamp(ptrPVX * .0005, -2.2, 2.2) * lFall * lFall * (.45 + L * .30);
        layer.bend = clamp(layer.bend + lPush * .04, -.26, .26);
        layer.vel += lPush * 1.8;
      }
      var lAcc = (layerTarget - layer.bend) * 8 - layer.vel * 2.9;
      layer.vel += lAcc * dt;
      layer.bend = clamp(layer.bend + layer.vel * dt, -.26, .26);
      var skew = -layer.bend * .28;
      ectx.save();
      ectx.translate(-ew * .2 + px, py + eh * 1.5);
      if (skew) ectx.transform(1, 0, skew, 1, 0, 0);
      ectx.drawImage(layer.tex, 0, -eh * 1.05);
      var live = layer.liveFlowers;
      if (live.length) {
        ectx.translate(0, -eh * 1.5);
        var leafRgb = airTint(C.leaf, C.depth).join(',');
        var open = clamp(.55 + bloom * .55, .55, 1);
        for (var i = 0; i < live.length; i++) {
          var F = live[i];
          /* 每株独立频率与相位，叠加阵风形成自然不同步的摇曳 */
          var target = Math.sin(t * F.freq + F.phase) * (.040 + bloom * .075) * C.sway
                     + Math.sin(t * 2.1 + F.phase * .6) * .014 * C.sway
                     + gust * .22 * C.sway + F.lean;
          /* 手拨单株：按指针到花冠的距离平滑衰减，沿划动方向与速度施加冲量 */
          if (dt > 0 && (ptrPVX || ptrPVY)) {
            var crownY = F.y - F.h;
            var dx = ptrPX - (F.x - ew * .2 + px + skew * (crownY - eh * 1.5));
            var dy = ptrPY - (crownY + py);
            var r = 26 + F.size * 2.0 + F.h * .16, d2 = dx * dx + dy * dy;
            if (d2 < r * r) {
              var u = 1 - Math.sqrt(d2) / r;
              var fall = u * u * (3 - 2 * u);   /* 贴合花冠大小，远离即平滑归零 */
              var push = (clamp(ptrPVX * .0012, -3.5, 3.5) + clamp(ptrPVY * .0003, -1, 1))
                         * fall * (.90 + L * .25);
              F.bend = clamp(F.bend + push * .045, -.85, .85);
              F.vel += push * 2.6;
            }
          }
          /* 欠阻尼二阶弹簧：拨动后有惯性与回弹过冲，贴近真实花茎 */
          var acc = (target - F.bend) * 14 - F.vel * 3.6;
          F.vel += acc * dt;
          F.bend = clamp(F.bend + F.vel * dt, -.85, .85);
          var tipX = F.x + Math.sin(F.bend) * F.h;
          var tipY = F.y - Math.cos(F.bend) * F.h;
          drawStem(ectx, F.x, F.y, tipX, tipY, F.bend, F.w, leafRgb, C.alpha,
                   F.size < 5 ? 1 : F.leaves, F.size);
          for (var bi = 0; bi < F.branches.length; bi++) {
            var Br = F.branches[bi], u = Br.at, omt = 1 - u;
            var bx0 = omt * omt * F.x + 2 * omt * u * (F.x + Math.sin(F.bend) * F.h * .30) + u * u * tipX;
            var by0 = omt * omt * F.y + 2 * omt * u * (F.y - F.h * .55) + u * u * tipY;
            var bBend = F.bend + Br.side * (.42 + Math.sin(t * F.freq + F.phase + bi) * .06);
            var bx1 = bx0 + Math.sin(bBend) * Br.len;
            var by1 = by0 - Math.cos(bBend) * Br.len;
            ectx.strokeStyle = 'rgba(' + leafRgb + ',' + (C.alpha * .82).toFixed(3) + ')';
            ectx.lineWidth = F.w * .68; ectx.lineCap = 'round';
            ectx.beginPath(); ectx.moveTo(bx0, by0);
            ectx.quadraticCurveTo(bx0 + Math.sin(bBend) * Br.len * .30, by0 - Br.len * .55, bx1, by1);
            ectx.stroke();
            var bOpen = open * (Br.bud ? .42 : 1);
            var bCol = tintCol(airTint(Br.col, C.depth), bloom);
            if (Br.bud) drawBud(ectx, bx1, by1, Br.size * bOpen, bCol.join(','), leafRgb, C.alpha, bBend);
            else drawBlossom(ectx, bx1, by1, Br.size * bOpen, F.petals, bCol, Br.core,
                             Br.spin + bBend * .5, C.alpha * .94, Br.kind);
          }
          var fOpen = open * (F.bud ? .48 : 1);
          var col = tintCol(airTint(F.col, C.depth), bloom);
          if (F.bud) drawBud(ectx, tipX, tipY, F.size * fOpen, col.join(','), leafRgb, C.alpha, F.bend);
          else drawBlossom(ectx, tipX, tipY, F.size * fOpen, F.petals, col, F.core,
                           F.spin + F.bend * .5, C.alpha, F.kind);
        }
      }
      ectx.restore();
    }
    /* 近景草叶、落瓣、贴地小花与前景柔焦大花已烘焙进 groundTex */
    if (groundTex) {
      ectx.drawImage(groundTex, -ew * .2 - ptx * 3 * ew * .007 + Math.sin(t * .8) * 1.6, -sp * eh * .35);
    }
    /* 花间金色光斑：缓缓上浮明灭 */
    if (!reduced) {
      for (var d = 0; d < bokeh.length; d++) {
        var bo = bokeh[d];
        bo.x += (bo.vx + gust * 10) * dt; bo.y += bo.vy * dt;
        if (bo.y < eh * .32) { bo.y = eh * (.92 + Math.random() * .1); bo.x = Math.random() * ew; }
        if (bo.x < -12) bo.x = ew + 12; if (bo.x > ew + 12) bo.x = -12;
        var ba = bo.a * (.6 + .4 * Math.sin(t * 1.3 + bo.ph)) * (.5 + bloom * .5);
        var bg = ectx.createRadialGradient(bo.x, bo.y, 0, bo.x, bo.y, bo.r);
        bg.addColorStop(0, 'rgba(255,236,188,' + ba.toFixed(3) + ')');
        bg.addColorStop(1, 'rgba(255,220,170,0)');
        ectx.fillStyle = bg;
        ectx.beginPath(); ectx.arc(bo.x, bo.y, bo.r, 0, 6.283); ectx.fill();
      }
    }
  }

  /* =========================================================
     4. 蝶影层：随机游走航向 + 振翅脉冲速度 + 偶发悬停 + 分层蝶翼
        借鉴真实蝶类「振翅加速—滑翔—停驻」的不规则飞行节律
     ========================================================= */
  var flCanvas = $('.bf-flutter'), flctx = flCanvas.getContext('2d');
  var flw = 0, flh = 0, fldpr = 1, butterflies = [];
  function buildButterflies() {
    var rnd = mulberry32(9137);
    var cols = [[255,146,184], [255,206,104], [190,152,240], [255,130,116], [255,232,148], [150,200,250]];
    butterflies = [];
    for (var i = 0, bn = scaledCount(9); i < bn; i++) butterflies.push({
      x: rnd() * flw, y: flh * (.40 + rnd() * .44),
      size: 9 + rnd() * 8,
      ang: (rnd() - .5) * 2.4,          /* 独立航向 */
      turnPh: rnd() * 6.283, turnFreq: .32 + rnd() * .52,
      wanderPh: rnd() * 6.283,
      speed: 24 + rnd() * 32,
      flap: 3.0 + rnd() * 2.1, ph: rnd() * 6.283,        /* 舒缓振翅：约 1~1.6 次/秒 */
      glideFreq: .38 + rnd() * .34, glidePh: rnd() * 6.283, /* 振翅—滑翔交替节律 */
      col: cols[i % cols.length],
      rest: 0, nextRest: 2 + rnd() * 5  /* 悬停节律 */
    });
  }
  function sizeFlutter() {
    flw = window.innerWidth; flh = window.innerHeight;
    fldpr = Math.min(window.devicePixelRatio || 1, dprCap);
    flCanvas.width = flw * fldpr; flCanvas.height = flh * fldpr;
    flctx.setTransform(fldpr, 0, 0, fldpr, 0, 0);
    buildButterflies();
  }
  function drawFlutter(t, dt, gust, sp) {
    flctx.clearRect(0, 0, flw, flh);
    var a0 = bloom * (.55 + .45 * Math.sin(clamp(bloom, 0, 1) * Math.PI));
    if (a0 < .02) return;
    flctx.save(); flctx.translate(0, -sp * flh * .12);
    for (var i = 0; i < butterflies.length; i++) {
      var B = butterflies[i], resting = false;
      /* 振翅—滑翔包络：真实蝶类连振数下后短暂展翅滑翔，而非匀速高频拍打 */
      var glide = ss(.10, .72, Math.sin(t * B.glideFreq + B.glidePh));
      var flapPhase = t * B.flap + B.ph;
      var beat = Math.abs(Math.sin(flapPhase));
      if (!reduced) {
        /* 多频随机游走转向：方向连续变化、个体不同步、无机械重复 */
        var turn = Math.sin(t * B.turnFreq + B.turnPh) * .95
                 + Math.sin(t * B.turnFreq * .43 + B.wanderPh) * .62
                 + Math.cos(t * 1.73 + B.ph) * .14;
        B.ang += turn * dt * .9;
        /* 偶发悬停/停驻：接近花丛时速度骤降，翅仍轻扇 */
        B.nextRest -= dt;
        if (B.nextRest <= 0) { B.rest = .5 + Math.random() * 1.1; B.nextRest = 3 + Math.random() * 5; }
        resting = B.rest > 0;
        if (resting) B.rest -= dt;
        /* 振翅脉冲速度：拍翅加速、滑翔顺势滑行（仍缓慢前进） */
        var pulse = (.55 + .45 * beat) * (1 - glide * .42);
        var v = B.speed * pulse * (resting ? .05 : 1);
        B.x += Math.cos(B.ang) * v * dt + gust * 14 * dt;
        B.y += Math.sin(B.ang) * v * dt * .60 + Math.sin(t * 1.3 + B.ph) * 6 * dt * (resting ? .15 : 1);
        /* 边界柔性回绕与折返 */
        if (B.x < -30) { B.x = flw + 20; B.ang = Math.PI + (Math.random() - .5); }
        if (B.x > flw + 30) { B.x = -20; B.ang = (Math.random() - .5); }
        if (B.y < flh * .26) { B.y = flh * .26; B.ang = Math.abs(B.ang) * .5; }
        if (B.y > flh * .88) { B.y = flh * .88; B.ang = -Math.abs(B.ang) * .5; }
      }
      /* 扇翅幅度：飞行时大幅张合、滑翔时展翅微颤、悬停时小幅轻扇 */
      var wing = resting
        ? (.54 + .16 * beat)
        : lerp(.14 + .86 * beat, .72 + .06 * Math.sin(flapPhase * .5), glide);
      var a = a0 * (resting ? .85 : (.72 + .28 * Math.sin(t * 1.5 + B.ph)));
      var rgb = B.col[0] + ',' + B.col[1] + ',' + B.col[2];
      var S = B.size;
      /* 拍翅时身体随气流轻微起伏，滑翔时趋于平稳 */
      var bob = resting ? 0 : Math.sin(flapPhase) * (1 - glide) * S * .07;
      flctx.save(); flctx.translate(B.x, B.y + bob);
      flctx.rotate(B.ang + Math.PI / 2 + Math.sin(t * B.turnFreq + B.turnPh) * .12);
      /* 前翅：左右大扇面，带明暗渐变与深色轮廓 */
      for (var side = -1; side <= 1; side += 2) {
        var g = flctx.createLinearGradient(0, 0, side * S * 1.25 * wing, -S * .75);
        g.addColorStop(0, 'rgba(' + rgb + ',' + (a * .92).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(' + rgb + ',' + (a * .62).toFixed(3) + ')');
        flctx.fillStyle = g;
        flctx.beginPath();
        flctx.moveTo(0, -S * .12);
        flctx.quadraticCurveTo(side * S * .95 * wing, -S * 1.05, side * S * 1.20 * wing, -S * .42);
        flctx.quadraticCurveTo(side * S * 1.05 * wing, S * .18, 0, S * .12);
        flctx.closePath(); flctx.fill();
        /* 后翅：较小圆润带尾突 */
        flctx.fillStyle = 'rgba(' + rgb + ',' + (a * .70).toFixed(3) + ')';
        flctx.beginPath();
        flctx.moveTo(0, S * .05);
        flctx.quadraticCurveTo(side * S * .78 * wing, S * .12, side * S * .68 * wing, S * .78);
        flctx.quadraticCurveTo(side * S * .34 * wing, S * 1.02, 0, S * .30);
        flctx.closePath(); flctx.fill();
        /* 翅面斑点 */
        flctx.fillStyle = 'rgba(255,250,240,' + (a * .72).toFixed(3) + ')';
        flctx.beginPath();
        flctx.arc(side * S * .86 * wing, -S * .48, Math.max(.7, S * .11 * wing), 0, 6.283);
        flctx.arc(side * S * .48 * wing, S * .60, Math.max(.6, S * .08 * wing), 0, 6.283);
        flctx.fill();
        flctx.strokeStyle = 'rgba(90,44,68,' + (a * .26).toFixed(3) + ')';
        flctx.lineWidth = .6;
        flctx.beginPath(); flctx.moveTo(0, -S * .05);
        flctx.lineTo(side * S * .95 * wing, -S * .45); flctx.stroke();
      }
      /* 躯干与触角 */
      flctx.strokeStyle = 'rgba(64,34,52,' + (a * .78).toFixed(3) + ')';
      flctx.lineWidth = Math.max(.9, S * .12); flctx.lineCap = 'round';
      flctx.beginPath(); flctx.moveTo(0, -S * .42); flctx.lineTo(0, S * .62); flctx.stroke();
      flctx.lineWidth = .6;
      flctx.beginPath();
      flctx.moveTo(0, -S * .42); flctx.quadraticCurveTo(-S * .18, -S * .72, -S * .30, -S * .78);
      flctx.moveTo(0, -S * .42); flctx.quadraticCurveTo(S * .18, -S * .72, S * .30, -S * .78);
      flctx.stroke();
      flctx.restore();
    }
    flctx.restore();
  }

  /* =========================================================
     5. 花雾层：谷间流动花香薄雾 + 终章斜阳丁达尔光柱与浮尘
     ========================================================= */
  var mw = 0, mh = 0, beamTex = null;
  function sizeMist() {
    mw = window.innerWidth; mh = window.innerHeight;
    /* 终章丁达尔光柱含 22px 模糊，尺寸变化时烘焙一次，避免逐帧全屏 blur */
    beamTex = document.createElement('canvas');
    beamTex.width = Math.max(1, Math.round(mw)); beamTex.height = Math.max(1, Math.round(mh));
    var bg = beamTex.getContext('2d');
    bg.filter = 'blur(22px)';
    var lg = bg.createLinearGradient(mw * .78, -mh * .08, mw * .62, mh * .95);
    lg.addColorStop(0, 'rgba(255,226,146,.30)');
    lg.addColorStop(.45, 'rgba(255,216,150,.16)');
    lg.addColorStop(1, 'rgba(255,214,160,0)');
    bg.fillStyle = lg;
    bg.beginPath();
    bg.moveTo(mw * .74, -mh * .10); bg.lineTo(mw * .82, -mh * .10);
    bg.lineTo(mw * .76, mh * .96); bg.lineTo(mw * .54, mh * .96);
    bg.closePath(); bg.fill();
    var lg2 = bg.createLinearGradient(mw * .88, -mh * .08, mw * .80, mh * .78);
    lg2.addColorStop(0, 'rgba(255,234,168,.18)');
    lg2.addColorStop(1, 'rgba(255,214,160,0)');
    bg.fillStyle = lg2;
    bg.beginPath();
    bg.moveTo(mw * .86, -mh * .10); bg.lineTo(mw * .90, -mh * .10);
    bg.lineTo(mw * .86, mh * .80); bg.lineTo(mw * .76, mh * .80);
    bg.closePath(); bg.fill();
    bg.filter = 'none';
  }
  function drawMist(t, dt, sp) {
    var myShift = -sp * mh * .42;   /* 近景花雾视差最快 */
    /* 谷间横向漂移的花香薄雾带 */
    for (var i = 0; i < 3; i++) {
      var mx = mw * (.2 + i * .32) + Math.sin(t * (.10 + i * .035) + i) * mw * .12;
      var my = mh * (.66 + i * .075) + myShift;
      var rx = mw * (.34 + i * .05), ry = mh * (.065 + i * .012);
      var g = mctx.createRadialGradient(mx, my, 0, mx, my, rx);
      var a = (.06 + bloom * .07) * (1 - i * .12);
      g.addColorStop(0, 'rgba(255,250,240,' + a.toFixed(3) + ')');
      g.addColorStop(1, 'rgba(255,236,224,0)');
      mctx.fillStyle = g;
      mctx.save(); mctx.translate(mx, my); mctx.scale(1, ry / rx);
      mctx.beginPath(); mctx.arc(0, 0, rx, 0, 6.283); mctx.fill(); mctx.restore();
    }
    /* 终章花信：云隙裂开，斜落一缕薄金暖阳（丁达尔光柱）与光中浮尘 */
    if (warmAmt > .02) {
      var ca = warmAmt * (.90 + .10 * Math.sin(t * .55));
      mctx.save();
      if (beamTex) {
        mctx.globalAlpha = ca;
        mctx.drawImage(beamTex, 0, 0, mw, mh);
        mctx.globalAlpha = 1;
      }
      /* 光柱内浮尘：稳定哈希定位，缓缓上浮明灭 */
      for (var d = 0; d < 18; d++) {
        var h1 = hash01(d * 17.3 + 5), h2 = hash01(d * 31.7 + 9), h3 = hash01(d * 53.1 + 2);
        var dy = (h2 + t * .012 * (.5 + h3)) % 1;
        var dx = .60 + dy * .20 + (h1 - .5) * .16 * (1 - dy * .3);
        var da = ca * (.10 + .24 * h3) * Math.sin(Math.PI * dy) * (.6 + .4 * Math.sin(t * 1.4 + d));
        mctx.fillStyle = 'rgba(255,232,160,' + da.toFixed(3) + ')';
        mctx.beginPath(); mctx.arc(mw * dx, mh * (1 - dy * .86), .6 + h1 * 1.2, 0, 6.283); mctx.fill();
      }
      mctx.restore();
    }
  }

  /* 指针视差 + 手拨花丛的指针位置与帧内位移 + 滚动视差进度 */
  var ptrX = 0, ptx = 0, scrollP = 0, sp = 0;
  var ptrPX = -1e4, ptrPY = -1e4, ptrDX = 0, ptrDY = 0, ptrPVX = 0, ptrPVY = 0;
  function onPointerMove(e) {
    if (isCoarsePointer()) return;
    ptrX = (e.clientX / window.innerWidth - .5) * 2;
    if (ptrPX > -1e3) {
      ptrDX += e.clientX - ptrPX;
      ptrDY += e.clientY - ptrPY;
    }
    ptrPX = e.clientX; ptrPY = e.clientY;
  }
  /* 每帧按实际位移换算拨动速度：不依赖事件频率或时间基准，停手即归零，不拦截点击 */
  function syncPointer(dt) {
    var safeDt = Math.max(dt, .008);
    ptrPVX = clamp(ptrDX / safeDt, -3000, 3000);
    ptrPVY = clamp(ptrDY / safeDt, -3000, 3000);
    ptrDX = 0; ptrDY = 0;
  }

  /* =========================================================
     6. 主循环 + 阵风模型
     ========================================================= */
  var loopId = 0, lastT = 0, lastRender = 0, pendingDt = 0, gust = 0;
  /* 移动端降密度时按 30fps 渲染并累加 dt，动画速度与 60fps 完全一致 */
  var frameInterval = lowDensity ? 1000 / 30 : 0;
  function loop(t) {
    if (reduced || document.hidden || disposed) { loopId = 0; return; }
    if (!lastT) lastT = t;
    pendingDt += Math.min((t - lastT) / 1000, .05);
    lastT = t;
    if (frameInterval && lastRender && t - lastRender < frameInterval - 1) {
      loopId = window.requestAnimationFrame(loop);
      return;
    }
    lastRender = t;
    var dt = pendingDt || .016;
    pendingDt = 0;
    var ts = t / 1000;
    ptx += (ptrX - ptx) * Math.min(1, dt * 4);
    sp += (scrollP - sp) * Math.min(1, dt * 6);
    syncPointer(dt);
    /* 连续柔和阵风：慢包络调制非谐和多频扰动，强弱起伏不规则，杜绝机械节拍感 */
    var swell = .55 + .45 * Math.sin(ts * .17 + Math.sin(ts * .073) * 1.8);
    gust = swell * (.24 + .20 * Math.sin(ts * .43)
                        + .13 * Math.sin(ts * .79 + 1.3)
                        + .06 * Math.sin(ts * 1.37 + .5)) * (.35 + bloom);
    gust = Math.max(0, gust);
    bgCtx.clearRect(0, 0, gw, gh);
    drawGlowsky(ts, sp);
    drawMeadow(ts, dt, gust, sp);
    drawFlutter(ts, dt, gust, sp);
    drawMist(ts, dt, sp);
    loopId = window.requestAnimationFrame(loop);
  }
  function startLoop() {
    if (!reduced && !loopId && !disposed) {
      lastT = 0; lastRender = 0; pendingDt = 0;
      loopId = window.requestAnimationFrame(loop);
    }
  }

  /* =========================================================
     7. 滚动驱动：色带 / 繁盛度 / 导航高亮
     ========================================================= */
  function update() {
    if (disposed) return;
    var metrics = getChapterMetrics(root);
    var vh = viewHeight();
    var c = chapterFloat(metrics, scrollTop(), vh);
    setPalette(c);
    var maxScroll = Math.max(1, scrollHeight() - vh);
    scrollP = clamp(scrollTop() / maxScroll, 0, 1);
    if (reduced) {
      sp = scrollP;
      drawStatic();
    }
    var active = clamp(Math.round(c), 0, Math.max(0, metrics.sections.length - 1));
    if (active !== lastActive) {
      lastActive = active;
      if (onActiveChapterChange) onActiveChapterChange(active);
    }
  }
  var tickingRaf = 0;
  var onScroll = function () {
    if (ticking) return;
    ticking = true;
    tickingRaf = window.requestAnimationFrame(function () {
      ticking = false; tickingRaf = 0;
      update();
    });
  };

  /* 尺寸变化、可见性与减弱动态 */
  function drawStatic() {
    bgCtx.clearRect(0, 0, gw, gh);
    flowerLayers.forEach(function (layer) {
      layer.liveFlowers.forEach(function (f) { f.bend = f.lean; f.vel = 0; });
    });
    drawGlowsky(0, sp); drawMeadow(0, 0, 0, sp); drawFlutter(0, 0, 0, sp); drawMist(0, 0, sp);
  }
  function rebuildAll() {
    if (disposed) return;
    sizeGlowsky(); sizeMeadow(); sizeFlutter(); sizeMist();
    update();
  }
  var rzTimer = 0;
  var onResize = function () { window.clearTimeout(rzTimer); rzTimer = window.setTimeout(rebuildAll, 150); };
  var onVisibility = function () { if (!document.hidden) startLoop(); };
  var onReducedChange = function (e) {
    if (disposed) return;
    reduced = e.matches;
    if (reduced) {
      if (loopId) { window.cancelAnimationFrame(loopId); loopId = 0; }
      drawStatic();
    } else startLoop();
  };

  rebuildAll();
  startLoop();
  (scroller ?? window).addEventListener('scroll', onScroll, { passive: true, capture: true });
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', onVisibility);
  reducedMQ.addEventListener?.('change', onReducedChange);

  return function () {
    disposed = true;
    if (loopId) window.cancelAnimationFrame(loopId);
    if (tickingRaf) window.cancelAnimationFrame(tickingRaf);
    window.clearTimeout(rzTimer);
    (scroller ?? window).removeEventListener('scroll', onScroll, true);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', onVisibility);
    reducedMQ.removeEventListener?.('change', onReducedChange);
    [bgCanvas, flCanvas].forEach(function (cv) { cv.width = 0; cv.height = 0; });
    cloudPuffs = [];
    clouds = [];
    hills = [];
    flowerLayers = [];
    bokeh = [];
    farCarpet = null;
    groundTex = null;
    beamTex = null;
    butterflies = [];
    clearStageVars(root);
  };
}

