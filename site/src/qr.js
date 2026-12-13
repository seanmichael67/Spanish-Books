/* Compact zero-dependency QR Code SVG generator (ISO/IEC 18004 byte mode, EC Level L). */
(function (root) {
  var EXP = new Uint8Array(512);
  var LOG = new Uint8Array(256);
  for (var i = 0, v = 1; i < 255; i++) {
    EXP[i] = v;
    LOG[v] = i;
    v <<= 1;
    if (v & 256) v ^= 285;
  }
  for (var j = 255; j < 512; j++) EXP[j] = EXP[j - 255];

  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
  }
  function rsGenPoly(deg) {
    var p = [1];
    for (var d = 0; d < deg; d++) {
      var next = new Array(p.length + 1).fill(0);
      for (var k = 0; k < p.length; k++) {
        next[k] ^= p[k];
        next[k + 1] ^= gfMul(p[k], EXP[d]);
      }
      p = next;
    }
    return p;
  }
  function rsEncode(data, ecCount) {
    var gen = rsGenPoly(ecCount);
    var res = data.slice().concat(new Array(ecCount).fill(0));
    for (var i = 0; i < data.length; i++) {
      var coef = res[i];
      if (coef !== 0) {
        for (var j = 0; j < gen.length; j++) res[i + j] ^= gfMul(gen[j], coef);
      }
    }
    return res.slice(data.length);
  }

  // Versions 1..6 EC Level L: [size, dataCodewords, ecCodewords, alignPos]
  var VERSIONS = [
    null,
    [21, 19, 7, []],
    [25, 34, 10, [6, 18]],
    [29, 55, 15, [6, 22]],
    [33, 80, 20, [6, 26]],
    [37, 108, 26, [6, 30]],
    [41, 136, 18, [6, 34]], // note: v6 L has 2 blocks of 68 data + 18 ec
  ];

  function makeQrSvg(text, px) {
    var bytes = [];
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      if (c < 128) bytes.push(c);
      else if (c < 2048) bytes.push(192 | (c >> 6), 128 | (c & 63));
      else bytes.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63));
    }

    var ver = 1;
    for (var v = 1; v <= 5; v++) {
      if (bytes.length + 2 <= VERSIONS[v][1]) { ver = v; break; }
      ver = 5;
    }
    var spec = VERSIONS[ver];
    var N = spec[0];
    var dataCap = spec[1];
    var ecCount = spec[2];
    var align = spec[3];

    var bits = [0, 1, 0, 0]; // 0100 = byte mode
    for (var b = 7; b >= 0; b--) bits.push((bytes.length >> b) & 1);
    for (var idx = 0; idx < bytes.length; idx++) {
      for (var b2 = 7; b2 >= 0; b2--) bits.push((bytes[idx] >> b2) & 1);
    }
    for (var z = 0; z < 4 && bits.length < dataCap * 8; z++) bits.push(0);
    while (bits.length % 8) bits.push(0);
    var pad = [0xec, 0x11], pi = 0;
    while (bits.length < dataCap * 8) {
      var pv = pad[pi++ % 2];
      for (var b3 = 7; b3 >= 0; b3--) bits.push((pv >> b3) & 1);
    }
    var codewords = [];
    for (var k = 0; k < bits.length; k += 8) {
      var val = 0;
      for (var b4 = 0; b4 < 8; b4++) val = (val << 1) | bits[k + b4];
      codewords.push(val);
    }
    var all = codewords.concat(rsEncode(codewords, ecCount));
    var stream = [];
    for (var c2 = 0; c2 < all.length; c2++) {
      for (var b5 = 7; b5 >= 0; b5--) stream.push((all[c2] >> b5) & 1);
    }

    var grid = Array.from({ length: N }, function () { return new Int8Array(N).fill(-1); });
    var fixed = Array.from({ length: N }, function () { return new Uint8Array(N); });
    function set(r, c, v) { grid[r][c] = v; fixed[r][c] = 1; }
    function finder(r0, c0) {
      for (var dr = -1; dr <= 7; dr++) {
        for (var dc = -1; dc <= 7; dc++) {
          var r = r0 + dr, c = c0 + dc;
          if (r < 0 || c < 0 || r >= N || c >= N) continue;
          var on = (dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6) &&
            (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          set(r, c, on ? 1 : 0);
        }
      }
    }
    finder(0, 0); finder(0, N - 7); finder(N - 7, 0);
    for (var t = 8; t < N - 8; t++) { set(6, t, t % 2 === 0 ? 1 : 0); set(t, 6, t % 2 === 0 ? 1 : 0); }
    set(N - 8, 8, 1);
    if (align.length === 2) {
      var ar = align[1], ac = align[1];
      for (var dr2 = -2; dr2 <= 2; dr2++) {
        for (var dc2 = -2; dc2 <= 2; dc2++) {
          set(ar + dr2, ac + dc2, Math.max(Math.abs(dr2), Math.abs(dc2)) !== 1 ? 1 : 0);
        }
      }
    }
    for (var f = 0; f < 9; f++) {
      if (f !== 6) { fixed[8][f] = 1; fixed[f][8] = 1; }
    }
    for (var f2 = N - 8; f2 < N; f2++) { fixed[8][f2] = 1; fixed[f2][8] = 1; }

    var si = 0, up = true;
    for (var col = N - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (var step = 0; step < N; step++) {
        var row = up ? N - 1 - step : step;
        for (var dx = 0; dx < 2; dx++) {
          var cc = col - dx;
          if (!fixed[row][cc]) {
            var bit = si < stream.length ? stream[si++] : 0;
            if ((row + cc) % 2 === 0) bit ^= 1; // mask 0
            grid[row][cc] = bit;
          }
        }
      }
      up = !up;
    }

    // Format bits for EC Level L (01) + Mask 0 (000) -> 0x77c4 (15 bits MSB first)
    var fmt = 0x77c4;
    for (var fb = 0; fb < 15; fb++) {
      var bit2 = (fmt >> (14 - fb)) & 1;
      if (fb < 6) grid[8][fb] = bit2;
      else if (fb < 8) grid[8][fb + 1] = bit2;
      else grid[14 - fb][8] = bit2;
      if (fb < 8) grid[N - 1 - fb][8] = bit2;
      else if (fb === 8) grid[8][N - 7] = bit2;
      else grid[8][N - 15 + fb] = bit2;
    }

    var size = px || 180;
    var rects = '';
    for (var r2 = 0; r2 < N; r2++) {
      for (var c3 = 0; c3 < N; c3++) {
        if (grid[r2][c3] === 1) rects += '<rect x="' + (c3 + 4) + '" y="' + (r2 + 4) + '" width="1" height="1"/>';
      }
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + (N + 8) + ' ' + (N + 8) + '" width="' + size + '" height="' + size + '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><g fill="#1f2a44">' + rects + '</g></svg>';
  }

  root.makeQrSvg = makeQrSvg;
})(typeof window === 'undefined' ? module.exports : window);
