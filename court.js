"use strict";

const Court = (() => {
  const width = 1200;
  const height = 650;
  const depth = 16;
  const span = 12;
  const dimensions = {
    width: 6.40, length: 9.75, frontOut: 4.57, backOut: 2.13, clearHeight: 5.64,
    serviceLine: 1.78, tin: 0.48, rearToShortLine: 4.26, serviceBox: 1.60, line: 0.05,
    frontGlass: 5.25, backGlass: 2.18,
  };
  const playerHeight = 1.40;
  const playerReach = 1.14;
  const playerVolleyReach = 1.46;
  const xMetres = dimensions.width / span;
  const zMetres = dimensions.length / depth;
  const tilt = Math.PI / 6;
  const sinTilt = Math.sin(tilt);
  const cosTilt = Math.cos(tilt);
  const lime = "#d5ff78";
  const peach = "#ffad91";

  // Camera coordinates and court markings share the same metre scale.
  function projectMetres(x, z, y = 0) {
    const forward = 18.15116944 - z;
    const elevation = y - 7.665;
    const pixelsPerMetre = 944.5763 / (forward * cosTilt - elevation * sinTilt);
    return {
      x: width / 2 + (x - dimensions.width / 2) * pixelsPerMetre,
      y: 397.72789 - (forward * sinTilt + elevation * cosTilt) * pixelsPerMetre,
      scale: pixelsPerMetre / 100,
    };
  }

  function project({ x, z, y = 0 }) {
    return projectMetres(x * xMetres, z * zMetres, y);
  }

  function groundDistance(a, b) {
    return Math.hypot((a.x - b.x) * xMetres, (a.z - b.z) * zMetres);
  }

  function playerScale(actor, foot) {
    const head = project({ x: actor.x, z: actor.z, y: playerHeight });
    return (foot.y - head.y) / 88;
  }

  function projected(points) {
    return points.map(([x, z, y]) => {
      const point = projectMetres(x, z, y);
      return [point.x, point.y];
    });
  }

  function polygon(ctx, points, fill, stroke, lineWidth = 1) {
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }

  function line(ctx, points, color, thickness = 1) {
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.strokeStyle = color;
    ctx.lineWidth = thickness;
    ctx.stroke();
  }

  function oval(ctx, x, y, rx, ry, fill, stroke, angle = 0) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
  }

  function gradient(ctx, from, to, colors) {
    const paint = ctx.createLinearGradient(...from, ...to);
    colors.forEach(([position, color]) => paint.addColorStop(position, color));
    return paint;
  }

  const floorCorners = [[0, 0], [dimensions.width, 0],
    [dimensions.width, dimensions.length], [0, dimensions.length]];

  // Hand-authored opaque sprite cells; the court, ball and effects keep their normal renderer.
  function pixelBox(ctx, x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
  }

  function pixelPath(ctx, points, color, size = 1) {
    ctx.fillStyle = color;
    const pad = Math.floor(size / 2);
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1];
      const [bx, by] = points[i];
      const steps = Math.max(1, Math.round(Math.max(Math.abs(bx - ax), Math.abs(by - ay))));
      for (let j = 0; j <= steps; j++) {
        ctx.fillRect(Math.round(ax + (bx - ax) * j / steps) - pad,
          Math.round(ay + (by - ay) * j / steps) - pad, size, size);
      }
    }
  }

  function pixelShape(ctx, points, color) {
    ctx.fillStyle = color;
    const minY = Math.max(0, Math.floor(Math.min(...points.map(([, y]) => y))));
    const maxY = Math.min(height, Math.ceil(Math.max(...points.map(([, y]) => y))));
    for (let y = minY; y < maxY; y++) {
      const crossings = [];
      for (let i = 0; i < points.length; i++) {
        const [ax, ay] = points[i];
        const [bx, by] = points[(i + 1) % points.length];
        if ((ay <= y + .5) !== (by <= y + .5)) crossings.push(ax + (bx - ax) * (y + .5 - ay) / (by - ay));
      }
      crossings.sort((a, b) => a - b);
      for (let i = 0; i < crossings.length; i += 2) {
        const x = Math.ceil(crossings[i] - .5);
        ctx.fillRect(x, y, Math.ceil(crossings[i + 1] - .5) - x, 1);
      }
    }
  }

  function pixelEllipse(x, y, rx, ry, count = 40) {
    return Array.from({ length: count }, (_, i) => {
      const a = i * Math.PI * 2 / count;
      return [x + rx * Math.cos(a), y + ry * Math.sin(a)];
    });
  }

  function pixelClosed(ctx, points, color, size = 1) {
    pixelPath(ctx, [...points, points[0]], color, size);
  }

  function spriteCells(ctx, cells, palette, x, y, scale, flipped = false) {
    const left = Math.round(x - cells[0].length * scale / 2);
    const top = Math.round(y);
    for (let row = 0; row < cells.length; row++) {
      const line = cells[row];
      const y0 = top + Math.round(row * scale);
      const h = top + Math.round((row + 1) * scale) - y0;
      if (!h) continue;
      for (let col = 0; col < line.length;) {
        const color = palette[line[col]];
        let end = col + 1;
        while (line[end] === line[col]) end++;
        const first = flipped ? line.length - end : col;
        const last = flipped ? line.length - col : end;
        const x0 = left + Math.round(first * scale);
        const w = Math.round(last * scale) - Math.round(first * scale);
        if (color && w) {
          ctx.fillStyle = color;
          ctx.fillRect(x0, y0, w, h);
        }
        col = end;
      }
    }
  }

  const fan = [
    "...iiiii...", "..ihhhhhi..", ".ihHHhhhhi.", ".ihhhssssi.",
    ".idssesesi.", "..idssssdi.", "...iddmdi..", "..iccccci..",
    ".icCCcccci.", ".issccCssi.", "..isccssi..", "..innnnni..",
    "..ininii...", "..iniini...", "..iwiwwi...",
  ];
  const fanShirts = [
    ["#3c7797", "#69a7ba"], ["#ae654e", "#dd9165"], ["#a38347", "#d4ae66"],
    ["#507b68", "#7ea483"], ["#916d92", "#b795af"], ["#43638d", "#7899be"],
  ];
  const fanSkin = [["#d99979", "#98645c"], ["#f2ba8a", "#bc7e68"], ["#a56c54", "#69443e"]];

  function sceneTheme(scene) {
    const white = ["club", "city", "national", "kl"].includes(scene);
    const themes = {
      club: { label: "尼克青少年壁球俱乐部", sign: "青少年壁球训练营", sub: "每一拍，都是新的开始", accent: "#718b49" },
      city: { label: "上海市青少年壁球赛", sign: "上海 · 青少年赛场", sub: "市级挑战赛 / 运动员入口", accent: "#b45451" },
      national: { label: "全国青少年壁球挑战赛", sign: "全国青少年赛事", sub: "上海 / 青少年组", accent: "#a3434a" },
      hk: { label: "HONG KONG", sign: "香港青少年壁球公開賽", sub: "HONG KONG JUNIOR OPEN", accent: "#559c9d" },
      kl: { label: "KUALA LUMPUR", sign: "SELAMAT DATANG", sub: "JUNIOR OPEN · MALAYSIA", accent: "#478778" },
      usjo: { label: "U.S. JUNIOR OPEN", sign: "PHILADELPHIA", sub: "USJO / JUNIOR SQUASH", accent: "#789abf" },
      bjo: { label: "BRITISH JUNIOR OPEN", sign: "BIRMINGHAM", sub: "BJO / UNIVERSITY QUARTER", accent: "#a391c9" },
    };
    return { white, scene, ...(themes[scene] || { label: "Go!Nick", sign: "SQUASH", sub: "SHOW COURT", accent: "#82acbd" }) };
  }

  function paintVenue(ctx, theme) {
    const light = theme.white;
    const ink = light ? "#374958" : "#b9cbe1";
    // Venue architecture and signage are outside the playable area, behind the glass.
    ctx.save();
    if (theme.scene === "usjo") {
      ctx.fillStyle = "#633f3d";
      ctx.fillRect(0, 0, 1200, 250);
      for (let y = 12; y < 240; y += 18) {
        line(ctx, [[0,y],[1200,y]], "#a67f6555", 1);
        for (let x = y % 36 ? 10 : 40; x < 1200; x += 60) line(ctx, [[x,y],[x,y+18]], "#a67f6544", 1);
      }
    }
    if (["usjo", "bjo", "national"].includes(theme.scene)) {
      for (let x = 0; x < 1200; x += 160) {
        line(ctx, [[x,0],[x+80,90],[x+160,0]], light ? "#80919b55" : "#35465a", 9);
        line(ctx, [[x,3],[x+80,90]], light ? "#d5ddd9" : "#8493a655", 2);
      }
    }
    if (["club", "city", "kl"].includes(theme.scene)) {
      for (const x of [24, 1060]) {
        ctx.fillStyle = "#d0e0d9";
        ctx.fillRect(x, 20, 116, 150);
        for (let y = 35; y < 170; y += 37) line(ctx, [[x,y],[x+116,y]], "#fbf1d2", 5);
        line(ctx, [[x+58,20],[x+58,170]], "#f6eedc", 6);
      }
    }
    const banner = (x, title, sub) => {
      ctx.fillStyle = light ? "#f4f0e6" : "#172a3e";
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = 2;
      ctx.fillRect(x, 180, 228, 112);
      ctx.strokeRect(x, 180, 228, 112);
      ctx.fillStyle = theme.accent;
      ctx.fillRect(x, 180, 5, 112);
      ctx.fillStyle = ink;
      ctx.textAlign = "center";
      ctx.font = "700 17px system-ui, sans-serif";
      ctx.fillText(title, x+114, 218, 208);
      ctx.font = "12px system-ui, sans-serif";
      ctx.fillText(sub, x+114, 243, 208);
      line(ctx, [[x+34,263],[x+194,263]], theme.accent, 2);
    };
    banner(28, theme.sign, theme.sub);
    banner(944, theme.scene === "hk" ? "中環 CENTRAL" : theme.scene === "kl" ? "KUALA LUMPUR" :
      light ? "专注 · 训练 · 成长" : "JUNIOR SQUASH", theme.scene === "bjo" ? "THE WORLD STAGE" :
      theme.scene === "kl" ? "SKUASY REMAJA" : theme.scene === "hk" ? "香港壁球中心" : light ? "候场区 / 请保持安静" : "PLAY. LEARN. GROW.");
    ctx.restore();
  }

  function paintAudience(ctx, theme, smoothPeople = false) {
    const w = dimensions.width;
    const paint = (shape, fill, stroke, thick) =>
      polygon(ctx, projected(shape), fill, stroke, thick);
    const clothing = ["#6d8998", "#aa8054", "#ab786d", "#6e7c9c", "#809482", "#b3a181"];
    const skins = ["#b98266", "#ce9b79", "#a46e59", "#d3a282"];
    for (const side of [-1, 1]) {
      const x = (distance) => side < 0 ? -distance : w + distance;
      paint([[x(.10), .1], [x(3.7), .1], [x(3.7), 10.5], [x(.10), 10.5]], theme.white ? "#bebfb4" : "#182737");
      for (let row = theme.white ? 1 : 3; row >= 0; row--) {
        const inner = .72 + row * .66;
        const outer = inner + .65;
        const elevation = .20 + row * .55;
        paint([[x(inner), .3, elevation], [x(outer), .3, elevation],
          [x(outer), 10.35, elevation], [x(inner), 10.35, elevation]], theme.white ? "#c8c6b8" : "#2c3c4c");
        paint([[x(inner), 10.35], [x(outer), 10.35],
          [x(outer), 10.35, elevation], [x(inner), 10.35, elevation]], "#182735");
        for (let seat = 0; seat < 13; seat++) {
          const z = .65 + seat * .72;
          const center = x(inner + .32);
          const p = projectMetres(center, z, elevation + .08);
          const s = p.scale * 1.50;
          const seed = seat * 7 + row * 11 + (side > 0 ? 3 : 0);
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.scale(s, s);
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          polygon(ctx, [[-15,-18],[14,-18],[16,6],[-16,6]], "#234b60", "#122b40", 2);
          polygon(ctx, [[-15,6],[16,6],[12,13],[-18,13]], "#326277");
          if (row > 0 && seed % (theme.white ? 3 : 17) !== 0) {
            if (smoothPeople) {
            const lean = side * 3;
            const skin = skins[seed % skins.length];
            line(ctx, [[-5,-2],[-6,12],[-12,14]], "#14263a", 7);
            line(ctx, [[6,-2],[9,11],[15,13]], "#1e3044", 7);
            polygon(ctx, [[-11,-28],[9,-28],[13,-7],[-13,-7]],
              clothing[seed % clothing.length], "#233243", 1.6);
            line(ctx, [[-10,-24],[-14,-12],[-4,-9]], skin, 4.6);
            line(ctx, [[10,-24],[15,-15],[5,-9]], skin, 4.6);
            oval(ctx, lean, -35, 9.2, 10.2, skin);
            oval(ctx, lean - 1, -41, 10, 5.6, "#263449");
            const look = -side;
            oval(ctx, lean + look * 4.5, -34, 1.1, 1.3, "#203041");
            polygon(ctx, [[lean+look*8,-35],[lean+look*11,-31],[lean+look*7,-31]], skin);
            if (seed % 3 === 0) {
              line(ctx, [[lean-10,-39],[lean+look*14,-38]], "#38536b", 2.3);
            }
            if (seed % 5 === 0) oval(ctx, lean-look*9, -37, 5, 7, "#263449");
            if (seed % 4 === 0) {
              line(ctx, [[10,-23],[18,-35],[21,-50]], skin, 4.2);
              oval(ctx,21,-51,3.1,3.5,skin);
            }

            } else {
              const [shirt, highlight] = fanShirts[seed % fanShirts.length];
              const [skin, shade] = fanSkin[seed % fanSkin.length];
              if (seed % 4 === 0) {
                pixelPath(ctx, [[9,-22],[20,-33],[20,-48]], "#081628", 7);
                pixelPath(ctx, [[9,-22],[20,-33],[20,-48]], skin, 4);
              }
              spriteCells(ctx, fan, { i: "#081628", h: seed % 4 ? "#27334e" : "#513b48", H: "#536478",
                s:skin, d:shade, e:"#192032", m:"#844351", c:shirt, C:highlight, n:"#203653", w:"#b7cbd6" },
                0, -45, 3, side > 0);
            }
          }
          ctx.restore();
        }
      }
      for (let z = .8; z < 10; z += 1.9) {
        const p = projectMetres(x(.46), z, .14);
        ctx.save();
        ctx.translate(p.x, p.y);
        const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, 17 * p.scale);
        glow.addColorStop(0, "#ffd69e69");
        glow.addColorStop(1, "#ffd69e00");
        ctx.fillStyle = glow;
        ctx.fillRect(-24, -24, 48, 48);
        ctx.fillStyle = "#ffe1b0";
        ctx.fillRect(-2 * p.scale, -3 * p.scale, 4 * p.scale, 6 * p.scale);
        ctx.restore();
      }
    }
  }

  function paintStage(ctx, scene, smoothPeople = false) {
    const theme = sceneTheme(scene);
    const { width: w, length, frontOut, backOut, frontGlass, backGlass, serviceLine, tin,
      rearToShortLine, serviceBox, line: stripe } = dimensions;
    const paint = (points, color, stroke, thick) => polygon(ctx, projected(points), color, stroke, thick);
    const seam = (points, color, thickness = 1) => line(ctx, projected(points), color, thickness);
    const wallBand = (z, bottom, top, color) => paint(
      [[0, z, bottom], [w, z, bottom], [w, z, top], [0, z, top]], color);
    const floorBand = (left, right, front, rear, color) => paint(
      [[left, front], [right, front], [right, rear], [left, rear]], color);
    const front = projectMetres(0, 0);
    const rear = projectMetres(0, length);
    const wallLine = theme.white ? "#bc5159" : "#f27f87";
    const floorMark = theme.white ? "#be555b" : "#f18c91";
    const glassTop = (z) => frontGlass + (backGlass - frontGlass) * z / length;

    ctx.fillStyle = gradient(ctx, [0, 0], [0, height], [
      [0, theme.white ? "#b7c6ca" : "#0c192b"], [.7, theme.white ? "#dad9cb" : "#1b2d42"], [1, theme.white ? "#a6b2b2" : "#101d2e"],
    ]);
    ctx.fillRect(0, 0, width, height);
    for (let x = 45; x < width; x += 135) {
      ctx.fillStyle = "#3951690c";
      ctx.fillRect(x, 0, 29, height);
    }
    paintVenue(ctx, theme);
    paintAudience(ctx, theme, smoothPeople);
    paint([[-.14, -.14], [w+.14, -.14], [w+.25, length+.20], [-.25, length+.20]], "#0b1b2d");

    wallBand(0, 0, frontGlass, gradient(ctx, [0, 0], [0, front.y], [
      [0, theme.white ? "#ecebe3" : scene === "bjo" ? "#302f59" : "#182f57"], [.6, theme.white ? "#f5f2e9" : "#193d68"], [1, theme.white ? "#d9ded7" : "#20466c"],
    ]));
    // The small ceramic-print dots give the glass depth without becoming a visual grid.
    for (let x = .08; !theme.white && x < w; x += .14) {
      for (let y = .65; y < frontGlass; y += .14) {
        const p = projectMetres(x, 0, y);
        oval(ctx, p.x, p.y, .65, .65, "#9dc9e718");
      }
    }
    for (const x of [0, 1.60, 3.20, 4.80, w]) {
      seam([[x, 0], [x, 0, frontGlass]], "#b7deed16", 1);
    }
    const brand = projectMetres(w / 2, 0, 3.7);
    ctx.save();
    ctx.textAlign = "center";
    ctx.fillStyle = theme.white ? "#526773" : "#d3e8f2";
    ctx.font = "700 17px system-ui, sans-serif";
    ctx.fillText(theme.label, brand.x, brand.y, 280);
    ctx.restore();
    wallBand(0, frontOut, frontOut + stripe, wallLine);
    wallBand(0, serviceLine, serviceLine + stripe, wallLine);
    wallBand(0, 0, tin, gradient(ctx, [0, front.y-25], [0, front.y], [
      [0, theme.white ? "#bac3c0" : "#173453"], [1, theme.white ? "#aab5b3" : "#102942"],
    ]));
    wallBand(0, tin-stripe, tin, wallLine);
    seam([[0, 0, frontGlass], [w, 0, frontGlass]], "#b0d9e483", 1.7);

    for (const x of [0, w]) {
      const sideShape = [[x, 0], [x, length], [x, length, backGlass], [x, 0, frontGlass]];
      paint(sideShape, gradient(ctx, [x === 0 ? 260 : 940, 0], [600, 520], [
        [0, theme.white ? "#e9ece6c9" : "#548ab73f"], [.6, theme.white ? "#d5ddd8aa" : "#3c80b451"], [1, theme.white ? "#cad6d17d" : "#62b6d548"],
      ]), "#8dccdf68", 1.6);
      // All height coordinates stay physical. Transparency opens the view rather than lowering walls.
      for (const z of [0, 1.625, 3.25, 4.875, 6.5, 8.125, length]) {
        const top = glassTop(z);
        seam([[x, z], [x, z, top]], "#abdbea40", 1);
        for (const y of [.18, top - .14]) {
          const p = projectMetres(x, z, y);
          ctx.fillStyle = "#b7d0dd";
          ctx.fillRect(p.x-2, p.y-3, 4, 6);
          ctx.fillStyle = "#e8f8ff";
          ctx.fillRect(p.x-1, p.y-3, 1, 4);
        }
      }
      paint([[x, 0, frontOut], [x, length, backOut],
        [x, length, backOut+stripe], [x, 0, frontOut+stripe]], wallLine);
      seam([[x, 0, frontGlass], [x, length, backGlass]], "#b6e7f2c0", 2.1);
      // Long, restrained reflections keep the spectator silhouettes visible through the sides.
      for (const z of [1.15, 4.6, 7.7]) {
        paint([[x, z, .3], [x, z+.23, .3],
          [x, z+.85, glassTop(z+.85)-.1], [x, z+.51, glassTop(z+.51)-.1]], "#d4f4ff09");
      }
    }

    floorBand(0, w, 0, length, gradient(ctx, [0, front.y], [0, rear.y], [
      [0, theme.white ? "#e9e5d7" : scene === "bjo" ? "#303951" : "#1e3e5b"], [.52, theme.white ? "#eee9da" : scene === "bjo" ? "#394361" : "#274b68"], [1, theme.white ? "#dbd8c8" : scene === "bjo" ? "#454e6d" : "#315773"],
    ]));
    ctx.save();
    polygon(ctx, projected(floorCorners));
    ctx.clip();
    if (theme.white) {
      for (let x = .13; x < w; x += .18) seam([[x,0],[x,length]], "#ac9e7d24", .7);
      for (let z = .6; z < length; z += .83) seam([[0,z],[w,z]], "#b7ad9720", .6);
    }
    let seed = 7719;
    for (let i = 0; i < 18000; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const x = (seed / 4294967296) * width;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const y = (seed / 4294967296) * height;
      ctx.fillStyle = i % 2 ? "#c4e7f00b" : "#041c3210";
      ctx.fillRect(x, y, .8, .8);
    }
    ctx.restore();
    const shortLine = length - rearToShortLine;
    const boxEnd = shortLine + serviceBox;
    floorBand(0, w, shortLine-stripe, shortLine, floorMark);
    floorBand(w/2-stripe/2, w/2+stripe/2, shortLine, length, floorMark);
    floorBand(serviceBox, serviceBox+stripe, shortLine, boxEnd+stripe, floorMark);
    floorBand(0, serviceBox, boxEnd, boxEnd+stripe, floorMark);
    floorBand(w-serviceBox-stripe, w-serviceBox, shortLine, boxEnd+stripe, floorMark);
    floorBand(w-serviceBox, w, boxEnd, boxEnd+stripe, floorMark);
    for (const x of [0, w]) seam([[x, 0], [x, length]], "#99c8de7b", 1.5);
    seam([[0, 0], [w, 0]], "#a4d7eb67", 1.2);
    seam([[0, length], [w, length]], "#b7deed89", 1.5);

    const vignette = ctx.createRadialGradient(600, 340, 280, 600, 340, 660);
    vignette.addColorStop(0, "#07132800");
    vignette.addColorStop(1, theme.white ? "#2b3c342b" : "#07132879");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
  }

  function paintRearGlass(ctx) {
    const { width: w, length, backOut, backGlass } = dimensions;
    const paint = (points, color) => polygon(ctx, projected(points), color);
    const seam = (points, color, thick = 1) => line(ctx, projected(points), color, thick);
    // Foreground glass is drawn after the players, so its height is visible at the correct depth.
    paint([[0, length], [w, length], [w, length, backGlass], [0, length, backGlass]],
      gradient(ctx, [0, 450], [0, 610], [[0, "#9fd4ed07"], [1, "#7cbedf12"]]));
    paint([[0, length, backOut], [w, length, backOut],
      [w, length, backGlass], [0, length, backGlass]], "#f18c919e");
    for (const x of [0, 2.75, 3.65, w]) {
      const door = x === 2.75 || x === 3.65;
      seam([[x, length], [x, length, door ? backOut : backGlass]], "#b9deec6d", 1.3);
      for (const y of [.10, backOut-.12]) {
        const p = projectMetres(x, length, y);
        ctx.fillStyle = "#8caec1";
        ctx.fillRect(p.x-3, p.y-3, 6, 6);
        ctx.fillStyle = "#d7e9f1";
        ctx.fillRect(p.x-2, p.y-3, 4, 2);
      }
    }
    seam([[0, length], [w, length]], "#b5dce7af", 1.5);
    seam([[0, length, backGlass], [w, length, backGlass]], "#c7eaf0bc", 1);
    const handle = projectMetres(3.59, length, 1.0);
    oval(ctx, handle.x, handle.y, 2.3, 3, "#c9e6efb0");
  }

  function paintRacket(ctx, handX, handY, angle, color) {
    ctx.save();
    ctx.translate(handX, handY);
    ctx.rotate(angle);
    ctx.scale(0.68, 0.68);
    ctx.lineCap = "round";
    line(ctx, [[0, 7], [0, -22]], "#152035", 7);
    line(ctx, [[0, 7], [0, -22]], "#d9e9f5", 3);
    ctx.lineWidth = 5;
    oval(ctx, 0, -34, 12, 17, "#203957", "#13243a");
    ctx.lineWidth = 2.5;
    oval(ctx, 0, -34, 11, 16, "#bad4e433", color);
    ctx.save();
    ctx.clip();
    for (let x = -8; x <= 8; x += 4) {
      line(ctx, [[x, -52], [x, -17]], "#e9f7ff8e");
    }
    for (let y = -46; y <= -23; y += 4) {
      line(ctx, [[-13, y], [13, y]], "#e9f7ff6e");
    }
    ctx.restore();
    ctx.restore();
  }

  function paintReach(ctx, actor, radius, color, fill) {
    const ring = Array.from({ length: 36 }, (_, index) => {
      const angle = index / 36 * Math.PI * 2;
      return [actor.x * xMetres + Math.cos(angle) * radius, actor.z * zMetres + Math.sin(angle) * radius];
    });
    ctx.save();
    polygon(ctx, projected(floorCorners));
    ctx.clip();
    polygon(ctx, projected(ring), fill, color, 2.6);
    ctx.restore();
  }

  // These PNGs contain the user's supplied character pixels, not a procedural interpretation.
  const suppliedPlayers = {};
  if (typeof Image !== "undefined") {
    for (const key of ["nick", "rival"]) {
      suppliedPlayers[key] = {};
      for (const part of ["full", "body", "arm"]) {
        const image = new Image();
        image.src = "assets/players/" + key + (part === "full" ? "" : "-" + part) + ".png";
        suppliedPlayers[key][part] = image;
      }
    }
  }

  function paintPlayer(ctx, actor, human, reach, ready, serve, time, incoming, reduced) {
    const sprites = suppliedPlayers[human ? "nick" : "rival"];
    if (!sprites?.full.complete || !sprites.full.naturalWidth) return;
    const foot = project(actor);
    const top = project({ ...actor, y: playerHeight });
    const anchor = human ? [27, 77] : [53, 91];
    const s = (foot.y - top.y) / (human ? 76 : 89);
    const color = human ? lime : peach;
    // The shadow and hit-radius remain normal, smooth court elements.
    oval(ctx, foot.x+1, foot.y+2, 23*s, 5*s, "#091b32aa");
    if (reach) paintReach(ctx, actor, reach, color, color + (ready ? "32" : "18"));
    if (serve) paintReach(ctx, actor, .53 + (reduced ? 0 : .08*Math.sin(time*5)), color, color+"24");
    const striking = actor.swing > 0 && actor.contact;
    const progress = striking ? 1 - actor.swing / .27 : 0;
    const step = reduced ? 0 : Math.round(Math.sin(actor.stride) * actor.motion * 2);
    const cheer = actor.celebrate > 0 && !reduced ?
      Math.max(0, Math.sin((1-actor.celebrate/.72)*Math.PI*2))*10 : 0;
    const direction = striking ? Math.sign(actor.contact.x-actor.x) : 0;
    const lean = striking ? direction * Math.sin(progress*Math.PI) * 5 : 0;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(Math.round(foot.x + lean*s), Math.round(foot.y - (Math.abs(step)+cheer)*s));
    const lunge = reduced ? 0 : actor.lunge || 0;
    const run = actor.runDirection;
    const ahead = run ? project({ x:actor.x+run.x*.6,z:actor.z+run.z*.6 }) : foot;
    const strideX = (ahead.x-foot.x)*lunge*.55;
    const strideY = (ahead.y-foot.y)*lunge*.55;
    const exhausted = (actor.stamina ?? 100) < 100/3;
    const panting = exhausted && !reduced;
    const breathPhase = (time/1.15+(human ? 0 : .3))%1;
    const fatigue = Math.max(0, 1-(actor.stamina ?? 100)/(100/3));
    const breath = panting ? (1-Math.cos(breathPhase*Math.PI*2))*.5*(2+1.2*fatigue)*
      (1-.55*actor.motion)*(striking ? .25 : 1) : 0;
    const postureGain = striking ? .45 : 1;
    const slump = exhausted ? (5+2*fatigue)*postureGain : 0;
    const bend = exhausted ? -.095*(actor.face || 1)*postureGain : 0;
    const draw = image => {
      if (lunge < .05 && !exhausted) {
        ctx.drawImage(image,-anchor[0]*s,-anchor[1]*s,image.naturalWidth*s,image.naturalHeight*s);
        return;
      }
      // Lift the original upper-body pixels with the breath; feet stay planted.
      // The original leg crops also retain their existing last-stride animation.
      const split = human ? 57 : 66;
      const mid = anchor[0];
      const waistY = (split-anchor[1])*s;
      const upperY = (-anchor[1]+2*lunge-breath+slump)*s;
      const upperHeight = (split+breath-slump)*s;
      ctx.save();
      ctx.translate(0,waistY);
      ctx.transform(1,0,bend,1,0,0);
      ctx.translate(0,-waistY);
      ctx.drawImage(image,0,0,image.naturalWidth,split,-anchor[0]*s,upperY,
        image.naturalWidth*s,upperHeight);
      if (exhausted && image !== sprites.arm) {
        // A larger open mouth remains an expression overlay on the original face.
        const mx = ((human ? 27 : 46)-anchor[0])*s;
        const my = upperY+(human ? 27 : 33)*upperHeight/split;
        const h = breath > 1.2 ? 5 : 4;
        ctx.fillStyle = "#432a31";
        ctx.fillRect(mx+s,my,4*s,s);
        ctx.fillRect(mx,my+s,6*s,(h-2)*s);
        ctx.fillRect(mx+s,my+(h-1)*s,4*s,s);
        ctx.fillStyle = "#e58d8a";
        ctx.fillRect(mx+2*s,my+(h-1)*s,2*s,s);
      }
      ctx.restore();
      for (const leg of [-1,1]) {
        const left = leg < 0 ? 0 : mid;
        const w = leg < 0 ? mid : image.naturalWidth-mid;
        ctx.drawImage(image,left,split,w,image.naturalHeight-split,
          (left-anchor[0])*s+leg*(strideX+4*lunge*s),
          (split-anchor[1])*s+leg*strideY,w*s,(image.naturalHeight-split)*s);
      }
    };
    const layersReady = sprites.body.complete && sprites.body.naturalWidth && sprites.arm.complete && sprites.arm.naturalWidth;
    if (!striking || !layersReady) {
      draw(sprites.full);
    } else {
      draw(sprites.body);
      const pivot = human ? [43, 37] : [35, 44];
      const racket = human ? [57, 19] : [13, 23];
      const target = project(actor.contact);
      const px = (pivot[0]-anchor[0])*s;
      const py = (pivot[1]-anchor[1])*s;
      const rest = Math.atan2(racket[1]-pivot[1],racket[0]-pivot[0]);
      const desired = Math.atan2(target.y-foot.y-py,target.x-foot.x-px);
      const delta = Math.atan2(Math.sin(desired-rest),Math.cos(desired-rest));
      const swing = Math.max(-1.25,Math.min(1.25,delta)) * (1-progress) + direction*progress*.65;
      ctx.translate(px,py);
      ctx.rotate(swing);
      ctx.translate(-px,-py);
      draw(sprites.arm);
    }
    ctx.restore();
    if (panting && breathPhase > .5 && !striking) {
      const exhale = (breathPhase-.5)*2;
      const pixel = Math.max(1,Math.round(s));
      const x = Math.round(foot.x+(19+exhale*12)*s);
      const y = Math.round(foot.y-(human ? 49 : 59)*s-breath*s);
      ctx.save();
      ctx.globalAlpha = Math.sin(exhale*Math.PI)*.60*(1-.5*actor.motion);
      ctx.fillStyle = "#e7eff7";
      ctx.fillRect(x,y,(3+Math.round(exhale*3))*pixel,pixel);
      ctx.fillRect(x+2*pixel,y+3*pixel,3*pixel,pixel);
      ctx.restore();
    }
    if ((actor.stamina ?? 100) <= 100/3) {
      // Separate pixel droplets leave the supplied character artwork untouched.
      const count = actor.stamina <= 10 ? 3 : 2;
      const pixel = Math.max(1, Math.round(2*s));
      ctx.save();
      for (let i=0;i<count;i++) {
        const phase = reduced ? .35 : (time*.65+i*.37+(human ? 0 : .18))%1;
        const side = i%2 ? -1 : 1;
        const x = Math.round(foot.x+side*(18+phase*5)*s);
        const y = Math.round(foot.y-(human ? 62 : 72)*s+phase*22*s);
        ctx.globalAlpha = reduced ? .9 : .25+.70*Math.sin(Math.PI*phase);
        ctx.fillStyle = "#def8ff";
        ctx.fillRect(x,y,pixel,pixel);
        ctx.fillStyle = "#58c8f5";
        ctx.fillRect(x-pixel,y+pixel,3*pixel,2*pixel);
        ctx.fillStyle = "#2597d0";
        ctx.fillRect(x,y+3*pixel,pixel,pixel);
      }
      ctx.restore();
    }
  }

  function paintCartoonPlayer(ctx, actor, isHuman, reach, ready, server, elapsed, incoming) {
    const foot = project(actor);
    const scale = playerScale(actor, foot);
    const color = isHuman ? lime : peach;
    const shadowColor = isHuman ? "#709f45" : "#bc5f59";
    const pose = actor.swing > 0 ? 1 - actor.swing / 0.27 : 1;
    const step = Math.sin(actor.stride) * 10 * actor.motion;
    const cheer = actor.celebrate > 0;
    const hop = cheer ? Math.max(0, Math.sin((1 - actor.celebrate / 0.72) * Math.PI * 2)) * 17 : 0;
    const striking = actor.swing > 0 && actor.contact;
    const side = striking ? actor.strokeSide : incoming ?
      (Math.abs(incoming.position.x-actor.x) > .08 ? Math.sign(incoming.position.x-actor.x) : actor.strokeSide) : actor.face;
    const backhand = side < 0;
    const prepared = Boolean(striking || incoming);
    const turn = prepared ? (striking ? .80 * (1-pose) : .50) : 0;

    oval(ctx, foot.x + 5, foot.y + 3, 26 * scale, 6.6 * scale, "#081b3993");
    if (reach) {
      ctx.save();
      ctx.globalAlpha = ready ? 1 : 0.54;
      paintReach(ctx, actor, reach, color, color + (ready ? "32" : "18"));
      ctx.restore();
    }
    if (server) {
      paintReach(ctx, actor, 0.48, color, color + "24");
      const pulse = (elapsed % 1.4) / 1.4;
      ctx.globalAlpha = (1 - pulse) * 0.6;
      paintReach(ctx, actor, 0.49 + 0.19 * pulse, color);
      ctx.globalAlpha = 1;
    }

    const contact = actor.swing > 0.15 && actor.contact ? project(actor.contact) : null;
    const contactWeight = contact ? (actor.swing - 0.15) / 0.12 : 0;
    const lean = actor.motion * 4 * side;
    const contactX = contact ? (contact.x - foot.x) / scale - lean : 0;
    const contactY = contact ? (contact.y - foot.y) / scale : 0;
    const lunge = Math.sign(contactX) * Math.min(28, Math.max(0, Math.abs(contactX) - 47)) * contactWeight;
    const rise = Math.min(22, Math.max(0, -contactY - 116)) * contactWeight;
    const lowContact = actor.contact ? Math.max(0, Math.min(1, (0.62 - actor.contact.y) / 0.54)) : 0;
    const rescue = 1 - actor.strikeQuality;
    const crouch = (lowContact * 16 + rescue * 4) * (1 - pose);
    const bob = -Math.abs(step) * 0.35;

    ctx.save();
    ctx.translate(foot.x, foot.y - (hop + rise) * scale);
    ctx.scale(scale, scale);
    // Both players are right-handed: a backhand crosses the chest instead of mirroring the racket arm.
    ctx.translate(lean + lunge, bob);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const skin = isHuman ? "#e3aa7b" : "#b67860";
    const hip = -28 + crouch;
    for (const side of [-1, 1]) {
      const x = side * 10 + side * step;
      const plant = prepared && side === (backhand ? 1 : -1) ? turn * 7 : 0;
      const y = -Math.max(0, side * step * 0.56) - plant;
      const knee = [side * (12 + crouch * 0.45) + step * side * 0.50, -17 + crouch * 0.35];
      line(ctx, [[side * 9, hip], knee, [x, y - 5]], "#0c223b", 12);
      line(ctx, [[side * 9, hip], knee, [x, y - 5]], "#253755", 8);
      oval(ctx, x + 3, y - 3, 10, 4.4, "#0d243b");
      oval(ctx, x + 3, y - 5, 9, 4.2, "#e2f1ff");
      line(ctx, [[x + 3, y - 6], [x + 9, y - 6]], shadowColor, 2);
    }

    let handX = cheer ? 19 : backhand && prepared ? -16 : 24;
    let handY = cheer ? -92 : prepared ? -61 : -48;
    let angle = cheer ? .08 : backhand && prepared ? -.38 : .27;
    if (striking && !cheer) {
      handX = backhand ? -26 + pose * 36 : 28 - pose * 16;
      handY = -50 - pose * 24;
      angle = backhand ? -.90 + pose * 1.15 : .90 - pose * .80;
    }
    if (contact) {
      const targetX = contactX - lunge;
      const targetY = contactY + hop + rise - bob - crouch;
      const aimX = targetX - 14;
      const aimY = targetY + 55;
      const heading = Math.atan2(aimX, -aimY);
      handX += (targetX - Math.sin(heading) * 23.12 - handX) * contactWeight;
      handY += (targetY + Math.cos(heading) * 23.12 - handY) * contactWeight;
      angle += Math.atan2(Math.sin(heading - angle), Math.cos(heading - angle)) * contactWeight;
    }
    ctx.translate(0, crouch);
    line(ctx, [[-12, -57], [-22, cheer ? -82 : -39 + step * 0.4]], "#11263d", 12);
    line(ctx, [[-12, -57], [-22, cheer ? -82 : -39 + step * 0.4]], skin, 8);

    ctx.save();
    ctx.scale(1-turn*.18, 1);
    polygon(ctx, [[-15, -61], [13, -61], [19, -48], [12, -29], [-13, -29], [-18, -48]], color, "#10233d", 3);
    polygon(ctx, [[-15,-61],[-7,-66],[10,-66],[13,-61],[19,-48],[10,-52],[-10,-52]], "#eaffc833");
    polygon(ctx, [[-12, -43], [12, -50], [11, -41], [-11, -34]], shadowColor);
    polygon(ctx, [[-12, -45], [12, -52], [12, -49], [-12, -42]], "#efffe1af");
    if (prepared) polygon(ctx, [[side*10,-60],[side*16,-55],[side*13,-30],[side*7,-33]], shadowColor);
    ctx.restore();

    const elbow = backhand && prepared ? [-4, -54-turn*5] : [24, -48-turn*5];
    line(ctx, [[14,-55], elbow, [handX,handY]], "#11263d", 12);
    line(ctx, [[14,-55], elbow, [handX,handY]], skin, 8);

    ctx.lineWidth = 3;
    oval(ctx, 0, -74, 19, 17, skin, "#142738");
    polygon(ctx, [[-16, -77], [-12, -87], [6, -88], [15, -83], [16, -74], [-16, -74]], "#192941");
    oval(ctx, -1, -82, 14, 5, "#273c54");
    line(ctx, [[-16, -76], [16, -76], [side*23, -73]], color, 4.4);
    ctx.strokeStyle = "#e7f6ff";
    ctx.lineWidth = 2;
    ctx.strokeRect(-13, -77, 12, 9);
    ctx.strokeRect(1, -77, 12, 9);
    for (const eye of [-7, 7]) oval(ctx, eye, -71, 2.2, 3, "#172436");
    ctx.fillStyle = "#f1b49b"; ctx.fillRect(-13, -66, 5, 3); ctx.fillRect(9, -66, 5, 3);
    paintRacket(ctx, handX, handY, angle, color);
    oval(ctx, handX, handY + 2, 4.4, 4.1, skin);
    ctx.restore();
  }

  function paintLanding(ctx, game) {
    const ball = game.ball;
    if (!ball || ball.receiver !== game.user || !ball.frontHit || ball.floorBounces > 0) return;
    const target = project(ball.firstBounce.to);
    ctx.lineWidth = 2;
    oval(ctx, target.x, target.y, 20 * target.scale, 7 * target.scale, "#0b244652", "#e9f4ffa3");
    oval(ctx, target.x, target.y, 3 * target.scale, 2 * target.scale, "#e9f4ffb0");
  }

  function chargeColor(power) {
    const amber = [255, 158, 62];
    const start = power < 0.5 ? [255, 243, 141] : amber;
    const end = power < 0.5 ? amber : [255, 70, 89];
    const blend = power < 0.5 ? power * 2 : (power - 0.5) * 2;
    return "#" + start.map((value, i) => Math.round(value + (end[i] - value) * blend)
      .toString(16).padStart(2, "0")).join("");
  }

  function paintCharge(ctx, actor, power, elapsed) {
    const foot = project(actor);
    const scale = playerScale(actor, foot);
    const color = chargeColor(power);
    ctx.save();
    ctx.translate(foot.x, foot.y);
    ctx.scale(scale, scale);
    const halo = ctx.createRadialGradient(0, -49, 6, 0, -49, 73 + power * 25);
    halo.addColorStop(0, color + "a8");
    halo.addColorStop(0.46, color + "42");
    halo.addColorStop(1, color + "00");
    ctx.globalAlpha = 0.36 + power * 0.64;
    ctx.fillStyle = halo;
    ctx.fillRect(-100, -152, 200, 205);

    ctx.lineCap = "round";
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2;
    oval(ctx, 0, 7, 45, 15, null, color);
    ctx.globalAlpha = 0.95;
    ctx.beginPath();
    ctx.ellipse(0, 7, 45, 15, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * power);
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.stroke();

    const rays = 7 + Math.floor(power * 8);
    for (let i = 0; i < rays; i += 1) {
      const angle = i * 2.4;
      const phase = (elapsed * (2.2 + 1.2 * power) + i * 0.179) % 1;
      const outer = 32 + (1 - phase) * (65 + 27 * power);
      const inner = Math.max(19, outer - (13 + 11 * power));
      const dx = Math.cos(angle);
      const dy = Math.sin(angle) * 0.66;
      ctx.globalAlpha = (0.35 + 0.65 * power) * Math.sin(phase * Math.PI);
      line(ctx, [[dx * outer, -47 + dy * outer], [dx * inner, -47 + dy * inner]], color, 2 + 2 * power);
      oval(ctx, dx * inner, -47 + dy * inner, 1.6 + power, 1.6 + power, "#fff5d0");
    }
    ctx.restore();
  }

  function wallDeformation(ball) {
    const previous = ball.legs[ball.leg - 1];
    const next = ball.legs[ball.leg];
    const recentWall = previous && previous.surface !== "floor" && ball.time - previous.endTime < 0.15;
    const approachingWall = next && next.surface !== "floor" && next.endTime - ball.time < 0.022;
    const contact = approachingWall ? next : recentWall ? previous : null;
    if (!contact) return null;

    const age = ball.time - contact.endTime;
    const side = contact.surface === "side";
    const speed = side ? Math.abs(contact.to.x - contact.from.x) * xMetres / contact.duration :
      Math.abs(contact.to.z - contact.from.z) * zMetres / contact.duration;
    const strength = 0.45 + 0.55 * Math.min(1, speed / 30);
    const center = project(contact.to);
    const inward = side ? { ...contact.to, x: contact.to.x + (contact.to.x < span / 2 ? 0.5 : -0.5) } :
      { ...contact.to, z: contact.to.z + (contact.surface === "front" ? 0.5 : -0.5) };
    const normal = project(inward);
    const normalAngle = Math.atan2(normal.y - center.y, normal.x - center.x);
    if (age < 0.035) {
      const compression = strength * (age < 0 ? 1 + age / 0.022 : 1 - age / 0.035);
      return { x: 1 - 0.62 * compression, y: 1 + 0.55 * compression, angle: normalAngle };
    }

    const outgoing = ball.legs[ball.legs.indexOf(contact) + 1];
    if (!outgoing) return null;
    const tip = project({
      x: outgoing.from.x + (outgoing.to.x - outgoing.from.x) * 0.025,
      z: outgoing.from.z + (outgoing.to.z - outgoing.from.z) * 0.025,
      y: outgoing.from.y + (outgoing.to.y - outgoing.from.y) * 0.025 + 4 * outgoing.lift * 0.025 * 0.975,
    });
    const stretch = Math.sin((age - 0.035) / 0.115 * Math.PI) * strength;
    return {
      x: 1 + stretch * 0.72, y: 1 - stretch * 0.29,
      angle: Math.atan2(tip.y - center.y, tip.x - center.x),
    };
  }

  function paintBall(ctx, game, theme) {
    const ball = game.ball;
    const initial = game.server === game.user ? { x: 2.95, z: 10.4, y: 0.77 } : { x: 9.1, z: 10.4, y: 0.77 };
    const ground = ball ? ball.position : initial;
    if (!ball && game.phase !== "serve") return;
    const p = project(ground);
    const shadow = project({ x: ground.x, z: ground.z });
    const radius = 6.2 * p.scale;
    oval(ctx, shadow.x, shadow.y + 1, radius * 1.42, radius * 0.57,
      ground.y < 0.45 ? "#07204098" : "#0b2d4b65");

    if (ball) {
      const points = ball.trail.map(project);
      const tail = points[Math.min(1, points.length - 1)];
      const angle = Math.atan2(p.y - tail.y, p.x - tail.x);
      const early = Math.max(0, 1 - ball.time / 0.13);
      const charged = ball.power > 0;
      const finesse = ball.type === "drop" && ball.frontHit ? (ball.dropPreparation ?? 0) : 0;
      const color = theme.white ? (ball.sweet ? "#6a8052" : "#5a7890") : ball.sweet ? "#d9ff95" : "#e3f5ff";
      const thickness = ((ball.sweet ? 5 : 2.7) + ball.power * 7) * (1 - 0.65 * finesse);
      ctx.save();
      ctx.lineCap = "round";
      for (let i = points.length - 1; i > 0; i -= 1) {
        const a = points[i];
        const b = points[i - 1];
        if (a.x === b.x && a.y === b.y) continue;
        const intensity = 1 - (i - 1) / (points.length - 1);
        const paint = gradient(ctx, [a.x, a.y], [b.x, b.y], [
          [0, color + (i === points.length - 1 ? "00" : "c0")], [1, color],
        ]);
        const segment = [[a.x, a.y], [b.x, b.y]];
        const taper = 0.25 + intensity * 0.75;
        if (charged) {
          ctx.globalAlpha = intensity * ball.power * 0.25 * (1 - 0.75 * finesse);
          line(ctx, segment, paint, (thickness + 10 * ball.power) * taper);
        }
        ctx.globalAlpha = intensity ** 1.2 * (0.66 + ball.power * 0.32);
        line(ctx, segment, paint, thickness * taper);
      }
      ctx.restore();
      ctx.lineWidth = 1.25;
      const deformation = wallDeformation(ball);
      const stretch = charged ? 0.45 + ball.power * 0.75 : ball.sweet ? 0.75 : 0.41;
      const shapeX = deformation ? deformation.x : 1.05 + early * stretch;
      const shapeY = deformation ? deformation.y : 0.95 - early * 0.22;
      const rotation = deformation ? deformation.angle : angle;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(rotation);
      if (charged) {
        ctx.globalAlpha = 1 - 0.65 * finesse;
        oval(ctx, 0, 0, radius * (shapeX + 0.40 + ball.power * 0.55),
          radius * (shapeY + 0.34), color + "47");
        ctx.globalAlpha = 1;
      }
      oval(ctx, 0, 0, radius * shapeX, radius * shapeY,
        theme.white ? "#192b3b" : ball.sweet && ball.time < 0.24 ? "#e4ffa0" : "#f7ffed", theme.white ? "#e8eddf" : "#183147");
      oval(ctx, -radius * shapeX * 0.25, -radius * shapeY * 0.25,
        1.2 * p.scale * shapeX, 1.2 * p.scale * shapeY, "#ffffff");
      ctx.restore();
    } else {
      ctx.lineWidth = 1;
      const pulse = Math.sin(game.elapsed * 5) * 2;
      oval(ctx, p.x, p.y, radius + 5 + pulse, radius + 5 + pulse, "#dcff794a");
      oval(ctx, p.x, p.y, radius, radius, theme.white ? "#192b3b" : "#ecffac", "#172941");
      oval(ctx, p.x - 1.5 * p.scale, p.y - 1.5 * p.scale, 1.2 * p.scale, 1.2 * p.scale, "#ffffff");
    }
  }

  function paintStrikeImpact(ctx, point, angle, { kind, power, life, duration }) {
    const elapsed = duration - life;
    const progress = elapsed / duration;
    const spread = 1 - (1 - progress) ** 3.5;
    const strength = kind === "power" ? 0.50 + 0.50 * power : kind === "serve" ? 0.62 : kind === "sweet" ? 0.57 : 0.36;
    const flash = Math.max(0, 1 - elapsed / (0.07 + 0.055 * strength));
    const size = point.scale * (0.60 + 0.80 * strength);

    ctx.save();
    ctx.translate(point.x, point.y);
    ctx.scale(size, size);
    ctx.lineCap = "round";

    if (flash > 0) {
      const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 57);
      glow.addColorStop(0, "#ffd62b");
      glow.addColorStop(0.28, "#ff8b16c9");
      glow.addColorStop(0.62, "#ff690056");
      glow.addColorStop(1, "#ff690000");
      ctx.globalAlpha = flash * (0.72 + 0.28 * strength);
      ctx.fillStyle = glow;
      ctx.fillRect(-57, -57, 114, 114);

      const star = Array.from({ length: 16 }, (_, i) => {
        const ray = angle + i * Math.PI / 8;
        const radius = (i % 2 ? 7 : i % 4 ? 19 : 32) * (0.65 + 0.35 * flash);
        return [Math.cos(ray) * radius, Math.sin(ray) * radius];
      });
      polygon(ctx, star, "#ff9a09", "#be390b", 2.5);
      polygon(ctx, star.map(([x, y]) => [x * 0.64, y * 0.64]), "#ffd72c");
      oval(ctx, 0, 0, 4 + 5 * flash, 4 + 5 * flash, "#fff6cc");
    }

    ctx.globalAlpha = (1 - progress) ** 2.1 * 0.74;
    ctx.lineWidth = 1.5 + strength * 1.6;
    const wave = 8 + spread * 42;
    oval(ctx, 0, 0, wave, wave, null, "#ff7b0b");

    ctx.globalAlpha = (1 - progress) ** 1.65;
    const sparks = 12 + Math.round(strength * 18);
    for (let i = 0; i < sparks; i += 1) {
      const ray = angle + i * 2.4;
      const distance = 8 + spread * (36 + i % 5 * 11 + 19 * Math.cos(ray - angle));
      const dx = Math.cos(ray);
      const dy = Math.sin(ray);
      const x = dx * distance;
      const y = dy * distance + progress * progress * 27;
      const length = (8 + i % 4 * 6) * (1 - progress);
      const tail = [x - dx * length, y - dy * length];
      line(ctx, [tail, [x, y]], "#bc3d0b", i % 2 ? 4.2 : 5.4);
      line(ctx, [tail, [x, y]], i % 3 ? "#ff8b00" : "#ffca18", i % 2 ? 2.5 : 3.8);
      line(ctx, [[x - dx * length * 0.31, y - dy * length * 0.31], [x, y]], "#ffe85e", 1.6);
    }
    if (kind === "sweet") {
      ctx.globalAlpha = 1 - progress;
      ctx.font = "800 20px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#162337";
      ctx.strokeText("甜点球", 0, -45 - 16 * progress);
      ctx.fillStyle = "#ffda38";
      ctx.fillText("甜点球", 0, -45 - 16 * progress);
    }
    ctx.restore();
  }

  function paintImpact(ctx, impact) {
    const p = project(impact.position);
    const direction = project(impact.toward);
    const angle = Math.atan2(direction.y - p.y, direction.x - p.x);
    if (["power", "hit", "serve", "sweet"].includes(impact.kind)) {
      paintStrikeImpact(ctx, p, angle, impact);
      return;
    }
    const progress = 1 - impact.life / impact.duration;
    const power = impact.power;
    const color = "#e8f4ff";
    const rays = 4;
    ctx.save();
    ctx.globalAlpha = (1 - progress) * (impact.kind === "wall" ? 0.52 : 1);
    ctx.lineCap = "round";
    ctx.lineWidth = 1.8 + power * 2.2;
    const wave = (5 + progress * (20 + power * 30)) * p.scale;
    oval(ctx, p.x, p.y, wave, wave, null, color);
    if (progress < 0.28) {
      const flash = (9 - progress * 18) * p.scale * (1 + power * 0.70);
      oval(ctx, p.x, p.y, flash, flash, "#ffffffdc");
    }
    for (let index = 0; index < rays; index += 1) {
      const ray = angle + (index / (rays - 1) - 0.5) * 1.85;
      const reach = (13 + (index % 3) * 5) * (0.36 + progress * (2 + power * 1.4));
      const length = (5 + (index % 4) * 3) * (1 + 0.8 * power);
      const x = p.x + Math.cos(ray) * reach;
      const y = p.y + Math.sin(ray) * reach;
      line(ctx, [[x, y], [x + Math.cos(ray) * length, y + Math.sin(ray) * length]], color, index % 2 ? 2 : 3);
    }
    ctx.restore();
  }

  function paintPoint(ctx, point) {
    const p = project(point.position);
    const progress = 1 - point.life / point.duration;
    const color = point.human ? lime : peach;
    ctx.save();
    ctx.globalAlpha = (1 - progress) * 0.8;
    ctx.lineWidth = 2;
    oval(ctx, p.x, p.y, (26 + progress * 93) * p.scale, (8 + progress * 28) * p.scale, null, color);
    if (point.human) {
      const count = point.finalPoint ? 23 : 10;
      const spread = point.finalPoint ? 1.45 : 1;
      for (let i = 0; i < count; i += 1) {
        const a = i * 2.4;
        const x = p.x + Math.cos(a) * (36 + progress * (65 + (i % 3) * 13) * spread);
        const y = p.y - 49 - Math.abs(Math.sin(a)) * (17 + 90 * progress * spread) + 24 * progress * progress;
        ctx.fillStyle = i % 3 === 0 ? "#edf6ff" : color;
        ctx.fillRect(x, y, 5, 3);
      }
    }
    ctx.restore();
  }

  function renderer(canvas) {
    const ctx = canvas.getContext("2d");
    const stage = document.createElement("canvas");
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    stage.width = width;
    stage.height = height;
    let stageScene = null;
    const rearGlass = document.createElement("canvas");
    rearGlass.width = width;
    rearGlass.height = height;
    paintRearGlass(rearGlass.getContext("2d"));
    let density = 0;

    return (game) => {
      const scene = game.scene || "glass";
      const stageKey = scene + ":" + Boolean(game.previewOnly);
      const theme = sceneTheme(scene);
      if (stageKey !== stageScene) {
        const background = stage.getContext("2d");
        background.clearRect(0, 0, width, height);
        paintStage(background, scene, Boolean(game.previewOnly));
        stageScene = stageKey;
      }
      const nextDensity = Math.min(2, Math.max(0.55, canvas.clientWidth * (devicePixelRatio || 1) / width));
      if (density !== nextDensity) {
        density = nextDensity;
        canvas.width = Math.round(width * density);
        canvas.height = Math.round(height * density);
        ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
      }
      ctx.save();
      if (game.shake && !reducedMotion.matches) {
        const { strength, life, duration } = game.shake;
        const elapsed = duration - life;
        const amplitude = strength * (life / duration) ** 1.45;
        const scale = 1 + amplitude * 2.1 / height;
        ctx.translate(width / 2 + Math.cos(elapsed * 122) * amplitude,
          height / 2 + Math.sin(elapsed * 154) * amplitude * 0.65);
        ctx.scale(scale, scale);
        ctx.translate(-width / 2, -height / 2);
      }
      ctx.drawImage(stage, 0, 0);
      if (game.previewOnly) {
        ctx.drawImage(rearGlass, 0, 0);
        ctx.restore();
        return;
      }
      paintLanding(ctx, game);
      const actors = [game.user, game.bot].sort((a, b) => a.z - b.z);
      const power = game.chargePower();
      const receiver = game.phase === "rally" ? game.ball?.receiver : null;
      const hitRadius = receiver ? game.hitRadius(receiver) : 0;
      const ready = receiver ? game.reachable(receiver) : false;
      for (const actor of actors) {
        const human = actor === game.user;
        if (human && power > 0) paintCharge(ctx, actor, power, game.elapsed);
        paintPlayer(ctx, actor, human, actor === receiver ? hitRadius : 0, actor === receiver && ready,
          game.phase === "serve" && game.server === actor, game.elapsed, actor === receiver ? game.ball : null, reducedMotion.matches);
      }
      paintBall(ctx, game, theme);
      ctx.drawImage(rearGlass, 0, 0);
      for (const impact of game.impacts) paintImpact(ctx, impact);
      if (game.pointEffect) paintPoint(ctx, game.pointEffect);
      ctx.restore();
    };
  }

  renderer.portrait = (canvas) => {
    canvas.width = 480; canvas.height = 560;
    const ctx = canvas.getContext("2d");
    const actor = { x:6,z:10.4,face:1,stride:0,motion:0,swing:0,celebrate:0,strokeSide:1,strikeQuality:1 };
    const foot = project(actor);
    ctx.clearRect(0,0,480,560);
    ctx.setTransform(5.3,0,0,5.3,220-foot.x*5.3,500-foot.y*5.3);
    paintCartoonPlayer(ctx,actor,true,0,false,false,0,null);
    ctx.setTransform(1,0,0,1,0,0);
  };

  return { depth, span, dimensions, playerReach, playerVolleyReach, groundDistance, renderer };
})();
