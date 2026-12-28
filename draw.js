'use strict';

/* Вся графика игры рисуется на Canvas 2D: поезд, сцена, станции и превью. */
const TrainArt = (() => {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  function hash(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }
  function hexRgb(hex) {
    let h = String(hex || '#888888').replace('#', '');
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
  }
  function shade(hex, amt) {
    const [r, g, b] = hexRgb(hex);
    const f = v => Math.round(amt >= 0 ? lerp(v, 255, amt) : lerp(v, 0, -amt));
    return `rgb(${f(r)},${f(g)},${f(b)})`;
  }
  function rgba(hex, a) {
    const [r, g, b] = hexRgb(hex);
    return `rgba(${r},${g},${b},${a})`;
  }
  function lum(hex) {
    const [r, g, b] = hexRgb(hex);
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  }
  function rrPath(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
  function fillRR(ctx, x, y, w, h, r, fill) {
    rrPath(ctx, x, y, w, h, r);
    ctx.fillStyle = fill;
    ctx.fill();
  }
  function circle(ctx, x, y, r, fill) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  }

  /* ---------- Геометрия состава ---------- */
  function metrics(bodyH, cars) {
    const carW = bodyH * 2.55;
    const gap = Math.max(3, bodyH * 0.07);
    return { bodyH, carW, gap, cars, totalW: cars * carW + (cars - 1) * gap };
  }

  /* ---------- Отрисовка поезда ---------- */
  function drawTrain(ctx, o) {
    const { cfg, frontX, bottomY, bodyH } = o;
    const open = clamp(o.doorOpen || 0, 0, 1);
    const occupancy = clamp(o.occupancy ?? 0.4, 0, 1);
    const time = o.time || 0;
    const liv = cfg.livery;
    const m = metrics(bodyH, cfg.cars);
    const { carW, gap } = m;
    const topY = bottomY - bodyH;
    const wheelR = bodyH * 0.14;
    const doorW = bodyH * 0.44;
    const doorH = bodyH * 0.74;
    const doorTop = topY + bodyH * 0.13;
    const pad = Math.max(1, bodyH * 0.018);

    ctx.save();

    /* Колёсные пары и тележки */
    for (let i = 0; i < cfg.cars; i++) {
      const xRight = frontX - i * (carW + gap);
      const xLeft = xRight - carW;
      const bogieY = bottomY + bodyH * 0.07;
      [0.2, 0.8].forEach(pos => {
        const bx = xLeft + carW * pos;
        fillRR(ctx, bx - carW * 0.115, bogieY, carW * 0.23, bodyH * 0.13, bodyH * 0.03, '#1a2433');
        [-0.075, 0.075].forEach(dx => {
          const wx = bx + carW * dx;
          const wy = bottomY + bodyH * 0.16;
          circle(ctx, wx, wy, wheelR, '#141c29');
          circle(ctx, wx, wy, wheelR * 0.52, '#4a566a');
          circle(ctx, wx, wy, wheelR * 0.2, '#1a2433');
        });
      });
    }

    /* Вагоны: от хвоста к голове */
    for (let i = cfg.cars - 1; i >= 0; i--) {
      const xRight = frontX - i * (carW + gap);
      const xLeft = xRight - carW;
      const isFront = i === 0;
      const isRear = i === cfg.cars - 1;
      const radius = bodyH * (isFront ? 0.2 : 0.15);

      /* Кузов */
      const bodyGrad = ctx.createLinearGradient(0, topY, 0, bottomY);
      bodyGrad.addColorStop(0, shade(liv.body, 0.16));
      bodyGrad.addColorStop(0.45, liv.body);
      bodyGrad.addColorStop(0.82, liv.shade);
      bodyGrad.addColorStop(1, shade(liv.shade, -0.22));
      rrPath(ctx, xLeft, topY, carW, bodyH, radius);
      ctx.fillStyle = bodyGrad;
      ctx.fill();

      /* Крыша */
      fillRR(ctx, xLeft + bodyH * 0.06, topY - bodyH * 0.035, carW - bodyH * 0.12, bodyH * 0.17, bodyH * 0.07, liv.roof);
      fillRR(ctx, xLeft + bodyH * 0.16, topY - bodyH * 0.028, carW - bodyH * 0.32, bodyH * 0.035, bodyH * 0.017, shade(liv.roof, 0.22));

      /* Кондиционер на крыше */
      if (cfg.windowBand && i % 2 === 1) {
        fillRR(ctx, xLeft + carW * 0.36, topY - bodyH * 0.115, carW * 0.28, bodyH * 0.1, bodyH * 0.04, shade(liv.roof, -0.12));
      }

      /* Клип по кузову для ливреи */
      ctx.save();
      rrPath(ctx, xLeft, topY, carW, bodyH, radius);
      ctx.clip();

      /* Полосы ливреи */
      const stripeY = topY + bodyH * 0.585;
      ctx.fillStyle = liv.stripe;
      ctx.fillRect(xLeft, stripeY, carW, bodyH * 0.135);
      ctx.fillStyle = liv.stripe2;
      ctx.fillRect(xLeft, stripeY + bodyH * 0.135, carW, bodyH * 0.05);
      ctx.fillStyle = rgba(liv.accent, 0.9);
      ctx.fillRect(xLeft, topY + bodyH * 0.86, carW, bodyH * 0.022);

      /* Тёмная полоса окна для современных поездов */
      if (cfg.windowBand) {
        ctx.fillStyle = 'rgba(12,22,38,0.82)';
        ctx.fillRect(xLeft, topY + bodyH * 0.135, carW, bodyH * 0.36);
      }

      /* Блики на кузове */
      const gloss = ctx.createLinearGradient(0, topY, 0, topY + bodyH * 0.45);
      gloss.addColorStop(0, 'rgba(255,255,255,0.22)');
      gloss.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gloss;
      ctx.fillRect(xLeft, topY, carW, bodyH * 0.32);

      /* Эмблема на кузове */
      if (i % 2 === 0 && carW > 70) {
        const fs = Math.max(7, bodyH * 0.115);
        ctx.font = `800 ${fs}px Inter, "Segoe UI", Roboto, Arial, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = lum(liv.stripe) > 0.62 ? 'rgba(13,24,42,0.86)' : 'rgba(255,255,255,0.92)';
        ctx.fillText(cfg.emblem, xLeft + carW * 0.5, stripeY + bodyH * 0.07);
      }
      ctx.restore();

      /* Окна */
      const doorC1 = xLeft + carW * 0.25;
      const doorC2 = xLeft + carW * 0.75;
      const dh = doorW / 2;
      const wGap = carW * 0.016;
      const winRanges = [
        [xLeft + carW * 0.035, doorC1 - dh - carW * 0.032],
        [doorC1 + dh + carW * 0.032, xLeft + carW * 0.5 - wGap / 2],
        [xLeft + carW * 0.5 + wGap / 2, doorC2 - dh - carW * 0.032],
        [doorC2 + dh + carW * 0.032, xLeft + carW * 0.965]
      ];
      const winTop = topY + bodyH * 0.185;
      const winH = bodyH * 0.28;
      winRanges.forEach(([wx0, wx1], wi) => {
        const ww = wx1 - wx0;
        if (ww < 3) return;
        const wr = bodyH * 0.055;
        const wg = ctx.createLinearGradient(0, winTop, 0, winTop + winH);
        wg.addColorStop(0, '#ffe3a8');
        wg.addColorStop(0.55, '#f3bd63');
        wg.addColorStop(1, '#b97a35');
        rrPath(ctx, wx0, winTop, ww, winH, wr);
        ctx.fillStyle = wg;
        ctx.fill();
        ctx.lineWidth = Math.max(1, bodyH * 0.016);
        ctx.strokeStyle = 'rgba(9,17,31,0.62)';
        ctx.stroke();

        /* Силуэты пассажиров */
        const h = hash(i * 19 + wi * 7 + 2);
        const vis = 0.02 + occupancy * 0.95;
        if (h < vis) {
          ctx.save();
          rrPath(ctx, wx0, winTop, ww, winH, wr);
          ctx.clip();
          const px = wx0 + ww * (0.35 + hash(i * 5 + wi * 11) * 0.3);
          const headR = winH * 0.2;
          circle(ctx, px, winTop + winH * 0.42, headR, 'rgba(36,27,22,0.72)');
          ctx.beginPath();
          ctx.ellipse(px, winTop + winH * 1.02, winH * 0.33, winH * 0.42, 0, Math.PI, 0);
          ctx.fillStyle = 'rgba(36,27,22,0.72)';
          ctx.fill();
          if (ww > winH * 0.9 && hash(i * 13 + wi * 3) > 0.45) {
            const px2 = wx0 + ww * 0.76;
            circle(ctx, px2, winTop + winH * 0.5, headR * 0.9, 'rgba(36,27,22,0.62)');
            ctx.beginPath();
            ctx.ellipse(px2, winTop + winH * 1.06, winH * 0.3, winH * 0.38, 0, Math.PI, 0);
            ctx.fillStyle = 'rgba(36,27,22,0.62)';
            ctx.fill();
          }
          ctx.restore();
        }
        /* Блик стекла */
        ctx.beginPath();
        ctx.moveTo(wx0 + ww * 0.12, winTop + winH * 0.9);
        ctx.lineTo(wx0 + ww * 0.42, winTop + winH * 0.08);
        ctx.lineTo(wx0 + ww * 0.56, winTop + winH * 0.08);
        ctx.lineTo(wx0 + ww * 0.26, winTop + winH * 0.9);
        ctx.closePath();
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.fill();
      });

      /* Двери */
      [doorC1, doorC2].forEach(dc => {
        const dx = dc - doorW / 2;
        /* Проём */
        fillRR(ctx, dx, doorTop, doorW, doorH, bodyH * 0.05, '#17202e');
        if (open > 0.01) {
          const ig = ctx.createLinearGradient(0, doorTop, 0, doorTop + doorH);
          ig.addColorStop(0, '#4a321d');
          ig.addColorStop(0.45, '#ffd98e');
          ig.addColorStop(1, '#d69746');
          fillRR(ctx, dx + pad, doorTop + pad, doorW - pad * 2, doorH - pad * 2, bodyH * 0.035, ig);
          /* Светящийся проём */
          ctx.save();
          ctx.globalAlpha = open * 0.55;
          const glow = ctx.createLinearGradient(0, doorTop + doorH * 0.1, 0, doorTop + doorH * 0.95);
          glow.addColorStop(0, 'rgba(255,244,205,0.95)');
          glow.addColorStop(1, 'rgba(255,196,108,0)');
          fillRR(ctx, dx + pad, doorTop + pad, doorW - pad * 2, doorH - pad * 2, bodyH * 0.035, glow);
          ctx.restore();
        }
        /* Створки */
        const halfW = doorW / 2;
        const shift = open * (doorW * 0.46);
        [-1, 1].forEach(side => {
          const panelX = dc + (side < 0 ? -halfW - shift : shift);
          const panelW = halfW + 0.5;
          const dg = ctx.createLinearGradient(0, doorTop, 0, doorTop + doorH);
          dg.addColorStop(0, shade(liv.door, 0.16));
          dg.addColorStop(0.6, liv.door);
          dg.addColorStop(1, shade(liv.door, -0.24));
          fillRR(ctx, panelX, doorTop, panelW, doorH, bodyH * 0.045, dg);
          /* Окошко в двери */
          const ww = halfW * 0.52;
          fillRR(ctx, panelX + (halfW - ww) / 2, doorTop + doorH * 0.13, ww, doorH * 0.34, bodyH * 0.035, '#152234');
          ctx.fillStyle = 'rgba(255,214,150,0.5)';
          ctx.fillRect(panelX + (halfW - ww) / 2 + ww * 0.15, doorTop + doorH * 0.17, ww * 0.3, doorH * 0.24);
          /* Ручка-линия */
          ctx.fillStyle = 'rgba(10,18,32,0.45)';
          ctx.fillRect(dc + (side < 0 ? -2.2 - shift : shift), doorTop + doorH * 0.55, Math.max(1.5, bodyH * 0.035), doorH * 0.2);
          /* Контур створки */
          rrPath(ctx, panelX, doorTop, panelW, doorH, bodyH * 0.045);
          ctx.lineWidth = Math.max(1, bodyH * 0.014);
          ctx.strokeStyle = 'rgba(10,18,32,0.45)';
          ctx.stroke();
        });
        /* Рамка двери */
        rrPath(ctx, dx, doorTop, doorW, doorH, bodyH * 0.05);
        ctx.lineWidth = Math.max(1, bodyH * 0.018);
        ctx.strokeStyle = 'rgba(10,18,32,0.55)';
        ctx.stroke();
      });

      /* Межвагонная гармошка */
      if (!isFront) {
        fillRR(ctx, xLeft - gap * 0.5, topY + bodyH * 0.15, gap + 1, bodyH * 0.74, 1, 'rgba(10,17,30,0.75)');
      }

      /* Торцевая стена с красными фонарями */
      if (isRear) {
        circle(ctx, xLeft + bodyH * 0.06, topY + bodyH * 0.5, bodyH * 0.045, '#ff5348');
        circle(ctx, xLeft + bodyH * 0.06, topY + bodyH * 0.68, bodyH * 0.045, '#ff5348');
      }

      /* Кабина головного вагона */
      if (isFront) drawCab(ctx, xLeft, xRight, topY, bottomY, bodyH, carW, cfg, o);
    }

    /* Токоприёмник на втором вагоне */
    if (cfg.cars > 1) {
      const xR = frontX - (carW + gap);
      const xL = xR - carW;
      const px = xL + carW * 0.66;
      const baseY = topY - bodyH * 0.03;
      const topContact = baseY - bodyH * 0.62;
      ctx.strokeStyle = '#93a0b5';
      ctx.lineWidth = Math.max(1.2, bodyH * 0.022);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px - bodyH * 0.16, baseY);
      ctx.lineTo(px + bodyH * 0.1, baseY - bodyH * 0.12);
      ctx.lineTo(px - bodyH * 0.12, baseY - bodyH * 0.44);
      ctx.lineTo(px + bodyH * 0.16, topContact);
      ctx.moveTo(px + bodyH * 0.16, baseY - bodyH * 0.12);
      ctx.lineTo(px - bodyH * 0.12, baseY - bodyH * 0.44);
      ctx.stroke();
      fillRR(ctx, px + bodyH * 0.16 - bodyH * 0.2, topContact - bodyH * 0.025, bodyH * 0.4, bodyH * 0.045, bodyH * 0.02, '#c6d0df');
      fillRR(ctx, px - bodyH * 0.26, baseY - bodyH * 0.03, bodyH * 0.52, bodyH * 0.07, bodyH * 0.025, '#2a3649');
    }

    ctx.restore();
    return m;
  }

  /* ---------- Кабина (нос) ---------- */
  function drawCab(ctx, xLeft, xRight, topY, bottomY, bodyH, carW, cfg, o) {
    const liv = cfg.livery;
    const w = carW;
    const style = cfg.nose;
    ctx.save();

    /* Клип по габаритам вагона, чтобы нос не вылезал за frontX */
    ctx.beginPath();
    ctx.rect(xLeft, topY - bodyH * 0.2, carW, bodyH * 1.45);
    ctx.clip();

    let noseStart = xLeft + w * 0.58;
    let bodyPath = new Path2D();

    if (style === 'sleek' || style === 'aero') {
      noseStart = xLeft + w * (style === 'aero' ? 0.58 : 0.6);
      bodyPath.moveTo(noseStart, topY);
      bodyPath.lineTo(xRight - w * 0.16, topY);
      bodyPath.quadraticCurveTo(xRight - w * 0.035, topY + bodyH * 0.14, xRight - w * 0.005, topY + bodyH * 0.44);
      bodyPath.quadraticCurveTo(xRight + bodyH * 0.03, topY + bodyH * 0.7, xRight, bottomY);
      bodyPath.lineTo(noseStart, bottomY);
      bodyPath.closePath();
    } else if (style === 'rounded') {
      noseStart = xLeft + w * 0.6;
      bodyPath.moveTo(noseStart, topY);
      bodyPath.lineTo(xRight - w * 0.2, topY);
      bodyPath.bezierCurveTo(xRight - w * 0.04, topY + bodyH * 0.05, xRight + bodyH * 0.02, topY + bodyH * 0.32, xRight, topY + bodyH * 0.62);
      bodyPath.lineTo(xRight, bottomY);
      bodyPath.lineTo(noseStart, bottomY);
      bodyPath.closePath();
    } else {
      /* classic / flat / boxy */
      noseStart = xLeft + w * (style === 'boxy' ? 0.68 : 0.64);
      const topInset = style === 'boxy' ? w * 0.015 : w * 0.035;
      bodyPath.moveTo(noseStart, topY);
      bodyPath.lineTo(xRight - topInset, topY);
      bodyPath.quadraticCurveTo(xRight, topY + bodyH * 0.06, xRight, topY + bodyH * 0.2);
      bodyPath.lineTo(xRight, bottomY);
      bodyPath.lineTo(noseStart, bottomY);
      bodyPath.closePath();
    }

    const ng = ctx.createLinearGradient(0, topY, 0, bottomY);
    ng.addColorStop(0, shade(liv.body, 0.16));
    ng.addColorStop(0.5, liv.body);
    ng.addColorStop(0.85, liv.shade);
    ng.addColorStop(1, shade(liv.shade, -0.2));
    ctx.fillStyle = ng;
    ctx.fill(bodyPath);

    /* Полосы ливреи на носе */
    ctx.save();
    ctx.clip(bodyPath);
    const stripeY = topY + bodyH * 0.585;
    ctx.fillStyle = liv.stripe;
    ctx.fillRect(noseStart, stripeY, w, bodyH * 0.135);
    ctx.fillStyle = liv.stripe2;
    ctx.fillRect(noseStart, stripeY + bodyH * 0.135, w, bodyH * 0.05);
    if (style === 'aero') {
      ctx.fillStyle = liv.noseStripe;
      ctx.fillRect(noseStart, topY + bodyH * 0.09, w, bodyH * 0.05);
    }
    if (style === 'sleek' || style === 'rounded' || style === 'aero') {
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.moveTo(noseStart, topY);
      ctx.lineTo(xRight, topY + bodyH * 0.1);
      ctx.lineTo(xRight, topY + bodyH * 0.3);
      ctx.lineTo(noseStart, topY + bodyH * 0.15);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    /* Лобовое стекло */
    ctx.save();
    ctx.beginPath();
    if (style === 'sleek' || style === 'aero') {
      const sx0 = xRight - w * 0.3;
      ctx.moveTo(sx0, topY + bodyH * 0.16);
      ctx.quadraticCurveTo(xRight - w * 0.09, topY + bodyH * 0.2, xRight - w * 0.035, topY + bodyH * 0.44);
      ctx.lineTo(xRight - w * 0.2, topY + bodyH * 0.5);
      ctx.lineTo(sx0 - w * 0.03, topY + bodyH * 0.36);
      ctx.closePath();
    } else if (style === 'rounded') {
      const sx0 = xRight - w * 0.3;
      ctx.moveTo(sx0, topY + bodyH * 0.2);
      ctx.quadraticCurveTo(xRight - w * 0.1, topY + bodyH * 0.18, xRight - w * 0.035, topY + bodyH * 0.42);
      ctx.lineTo(xRight - w * 0.16, topY + bodyH * 0.52);
      ctx.lineTo(sx0 - w * 0.01, topY + bodyH * 0.42);
      ctx.closePath();
    } else {
      const inset = style === 'boxy' ? 0.08 : 0.09;
      ctx.moveTo(xRight - w * 0.29, topY + bodyH * 0.19);
      ctx.lineTo(xRight - w * (inset + 0.03), topY + bodyH * 0.19);
      ctx.quadraticCurveTo(xRight - w * inset, topY + bodyH * 0.21, xRight - w * inset, topY + bodyH * 0.34);
      ctx.lineTo(xRight - w * inset, topY + bodyH * 0.5);
      ctx.lineTo(xRight - w * 0.29, topY + bodyH * 0.5);
      ctx.closePath();
    }
    const glass = ctx.createLinearGradient(xRight - w * 0.28, topY + bodyH * 0.16, xRight - w * 0.06, topY + bodyH * 0.5);
    glass.addColorStop(0, '#1a3358');
    glass.addColorStop(0.5, '#0a172c');
    glass.addColorStop(1, '#060e1a');
    ctx.fillStyle = glass;
    ctx.fill();
    ctx.lineWidth = Math.max(1.2, bodyH * 0.025);
    ctx.strokeStyle = 'rgba(5,11,21,0.9)';
    ctx.stroke();
    /* Блик на стекле */
    ctx.beginPath();
    ctx.moveTo(xRight - w * 0.23, topY + bodyH * 0.46);
    ctx.lineTo(xRight - w * 0.16, topY + bodyH * 0.22);
    ctx.lineTo(xRight - w * 0.19, topY + bodyH * 0.22);
    ctx.lineTo(xRight - w * 0.26, topY + bodyH * 0.46);
    ctx.closePath();
    ctx.fillStyle = 'rgba(160,205,255,0.22)';
    ctx.fill();
    ctx.restore();

    /* Маршрутоуказатель */
    const destX = xRight - w * 0.2;
    fillRR(ctx, destX, topY + bodyH * 0.075, w * 0.13, bodyH * 0.07, bodyH * 0.02, 'rgba(8,15,27,0.85)');
    ctx.fillStyle = '#ff9a4d';
    ctx.font = `800 ${Math.max(5, bodyH * 0.06)}px Inter, Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('D3', destX + w * 0.065, topY + bodyH * 0.112);

    /* Фары */
    const lightY = bottomY - bodyH * 0.2;
    const lx = xRight - w * 0.045;
    const lr = bodyH * 0.075;
    if (o.lightsOn !== false) {
      const glow = ctx.createRadialGradient(lx, lightY, 0, lx, lightY, bodyH * 0.55);
      glow.addColorStop(0, 'rgba(255,236,180,0.85)');
      glow.addColorStop(0.35, 'rgba(255,214,140,0.28)');
      glow.addColorStop(1, 'rgba(255,200,110,0)');
      circle(ctx, lx, lightY, bodyH * 0.55, glow);
    }
    if (style === 'boxy') {
      /* Двойные круглые фары */
      circle(ctx, lx - bodyH * 0.16, lightY, lr * 0.75, '#fff3c9');
      circle(ctx, lx - bodyH * 0.16, lightY, lr * 0.34, '#d7a84f');
      circle(ctx, lx, lightY, lr * 0.75, '#fff3c9');
      circle(ctx, lx, lightY, lr * 0.34, '#d7a84f');
    } else if (style === 'aero') {
      fillRR(ctx, lx - bodyH * 0.24, lightY - lr * 0.3, bodyH * 0.3, lr * 0.62, lr * 0.3, '#fff4cf');
      fillRR(ctx, lx - bodyH * 0.055, lightY - lr * 0.3, bodyH * 0.085, lr * 0.62, lr * 0.2, '#ff7a24');
    } else {
      fillRR(ctx, lx - bodyH * 0.16, lightY - lr * 0.42, bodyH * 0.22, lr * 0.84, lr * 0.4, '#fff3c9');
      fillRR(ctx, lx - bodyH * 0.03, lightY - lr * 0.42, bodyH * 0.09, lr * 0.84, lr * 0.3, '#ffde9c');
    }

    /* Сцепка и контур низа */
    fillRR(ctx, xRight - bodyH * 0.12, bottomY - bodyH * 0.07, bodyH * 0.2, bodyH * 0.08, bodyH * 0.025, '#131c2a');

    ctx.restore();
  }

  /* ---------- Фон: небо и силуэт города ---------- */
  function drawSky(ctx, W, H, railY, time) {
    const sky = ctx.createLinearGradient(0, 0, 0, railY);
    sky.addColorStop(0, '#050f24');
    sky.addColorStop(0.38, '#0b2248');
    sky.addColorStop(0.68, '#1b4175');
    sky.addColorStop(0.88, '#4b4a67');
    sky.addColorStop(1, '#b25a30');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, railY + 4);

    /* Звёзды */
    ctx.save();
    for (let i = 0; i < 46; i++) {
      const sx = hash(i * 3.3 + 1) * W;
      const sy = hash(i * 7.7 + 4) * railY * 0.55;
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(time * 0.7 + i * 1.7));
      const r = hash(i * 1.9) > 0.82 ? 1.5 : 0.9;
      ctx.globalAlpha = tw * (0.35 + hash(i * 5.1) * 0.5);
      circle(ctx, sx, sy, r, '#e8f1ff');
    }
    ctx.restore();

    /* Тёплое свечение горизонта */
    const glow = ctx.createRadialGradient(W * 0.72, railY * 0.96, 0, W * 0.72, railY * 0.96, W * 0.62);
    glow.addColorStop(0, 'rgba(255,138,64,0.32)');
    glow.addColorStop(0.45, 'rgba(255,116,50,0.1)');
    glow.addColorStop(1, 'rgba(255,116,50,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, railY + 10);

    /* Луна */
    const mx = W * 0.14, my = railY * 0.2;
    const mg = ctx.createRadialGradient(mx, my, 0, mx, my, 52);
    mg.addColorStop(0, 'rgba(210,226,255,0.32)');
    mg.addColorStop(1, 'rgba(210,226,255,0)');
    circle(ctx, mx, my, 52, mg);
    circle(ctx, mx, my, 16, '#dfe9fb');
    circle(ctx, mx - 6, my - 4, 3, 'rgba(160,178,210,0.4)');
    circle(ctx, mx + 5, my + 5, 4, 'rgba(160,178,210,0.32)');
  }

  function drawSkyline(ctx, W, railY, H, scrollPx, layer) {
    const bw = layer.width;
    const scroll = scrollPx * layer.parallax;
    const start = Math.floor((scroll - bw * 1.5) / bw);
    const end = Math.ceil((scroll + W + bw) / bw);
    for (let i = start; i <= end; i++) {
      const seed = i * (layer.seed || 1);
      const r1 = hash(seed + 0.7);
      const r2 = hash(seed + 2.3);
      const w = bw * (0.62 + r1 * 0.34);
      const x = i * bw - scroll + (r2 - 0.5) * bw * 0.25;
      const h = layer.minH + hash(seed + 5.9) * (layer.maxH - layer.minH);
      const y = railY - h;
      ctx.fillStyle = layer.color;
      ctx.fillRect(x, y, w, h);
      /* крыша / антенна */
      if (hash(seed + 11.3) > 0.68 && layer.windows) {
        ctx.fillRect(x + w * 0.3, y - h * 0.1, w * 0.18, h * 0.1);
      }
      if (layer.windows) {
        const cols = Math.max(2, Math.floor(w / layer.winGap));
        const rows = Math.max(1, Math.floor(h / layer.winGap));
        for (let cx = 0; cx < cols; cx++) {
          for (let ry = 0; ry < rows; ry++) {
            if (hash(seed * 3.1 + cx * 7.3 + ry * 13.7) > 0.63) {
              ctx.fillStyle = hash(seed + cx + ry * 3) > 0.25 ? layer.winColor : 'rgba(255,190,110,0.35)';
              ctx.fillRect(
                x + layer.winGap * 0.35 + cx * layer.winGap,
                y + layer.winGap * 0.4 + ry * layer.winGap,
                Math.max(1.5, layer.winGap * 0.3),
                Math.max(1.5, layer.winGap * 0.42)
              );
            }
          }
        }
      }
      /* Деревья для среднего слоя */
      if (layer.trees && hash(seed + 17.1) > 0.62) {
        const tx = x + w + bw * 0.1;
        const th = h * 0.5 + 14;
        ctx.fillStyle = layer.treeColor;
        ctx.beginPath();
        ctx.ellipse(tx, railY - th * 0.55, th * 0.3, th * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(tx - 1.5, railY - th * 0.3, 3, th * 0.3);
      }
    }
  }

  /* ---------- Путь, опоры, провода ---------- */
  function drawTrack(ctx, W, H, railY, bodyH, camX, scaleX) {
    const ground = ctx.createLinearGradient(0, railY - 2, 0, H);
    ground.addColorStop(0, '#232b38');
    ground.addColorStop(0.35, '#172133');
    ground.addColorStop(1, '#0a1528');
    ctx.fillStyle = ground;
    ctx.fillRect(0, railY - 2, W, H - railY + 2);

    /* Щебень */
    const bal = ctx.createLinearGradient(0, railY - bodyH * 0.06, 0, railY + bodyH * 0.22);
    bal.addColorStop(0, '#3a4352');
    bal.addColorStop(1, '#242c3a');
    ctx.fillStyle = bal;
    ctx.fillRect(0, railY - bodyH * 0.02, W, bodyH * 0.2);
    for (let i = 0; i < 70; i++) {
      const gx = hash(i * 9.1 + 2) * W;
      const gy = railY + hash(i * 4.3 + 1) * bodyH * 0.17;
      ctx.fillStyle = hash(i * 2.7) > 0.5 ? 'rgba(160,178,205,0.16)' : 'rgba(6,12,22,0.35)';
      ctx.fillRect(gx, gy, 2.5, 1.5);
    }

    /* Шпалы */
    const spacing = 2.0 * scaleX;
    const offset = -((camX % 2.0) * scaleX);
    const sleeperW = Math.max(3, spacing * 0.28);
    ctx.fillStyle = '#3e3329';
    for (let x = offset - spacing; x < W + spacing; x += spacing) {
      ctx.fillRect(x, railY - 1, sleeperW, Math.max(3, bodyH * 0.06));
    }

    /* Рельсы */
    ctx.fillStyle = '#66768e';
    ctx.fillRect(0, railY - Math.max(2, bodyH * 0.032), W, Math.max(2, bodyH * 0.032));
    ctx.fillStyle = 'rgba(220,232,250,0.65)';
    ctx.fillRect(0, railY - Math.max(2, bodyH * 0.032), W, Math.max(1, bodyH * 0.012));
  }

  function drawCatenary(ctx, W, H, railY, bodyH, camX, scaleX, wireY) {
    const span = 55;
    const first = Math.floor(camX / span) - 1;
    const last = Math.ceil((camX + W / scaleX) / span) + 1;
    const groundY = railY + bodyH * 0.1;
    const poleTop = wireY - bodyH * 0.95;

    /* Провода */
    ctx.strokeStyle = 'rgba(190,208,236,0.42)';
    ctx.lineWidth = Math.max(1, bodyH * 0.018);
    ctx.beginPath();
    ctx.moveTo(0, wireY);
    ctx.lineTo(W, wireY);
    ctx.stroke();
    const wire2 = wireY - bodyH * 0.58;
    ctx.strokeStyle = 'rgba(170,192,226,0.26)';
    ctx.lineWidth = Math.max(1, bodyH * 0.012);
    ctx.beginPath();
    for (let i = first; i <= last; i++) {
      const x0 = (i * span - camX) * scaleX;
      const x1 = ((i + 1) * span - camX) * scaleX;
      const midX = (x0 + x1) / 2;
      if (i === first) ctx.moveTo(x0, wire2);
      ctx.quadraticCurveTo(midX, wire2 + bodyH * 0.28, x1, wire2);
    }
    ctx.stroke();

    /* Опоры */
    for (let i = first; i <= last; i++) {
      const px = (i * span - camX) * scaleX;
      if (px < -60 || px > W + 60) continue;
      const poleX = px + span * scaleX * 0.12;
      ctx.fillStyle = '#13233d';
      ctx.fillRect(poleX - 2, poleTop, 4, groundY - poleTop);
      ctx.fillStyle = 'rgba(120,150,195,0.35)';
      ctx.fillRect(poleX - 2, poleTop, 1.4, groundY - poleTop);
      /* Кронштейны */
      ctx.strokeStyle = '#1b3050';
      ctx.lineWidth = Math.max(1.6, bodyH * 0.035);
      ctx.beginPath();
      ctx.moveTo(poleX, poleTop + bodyH * 0.25);
      ctx.lineTo(poleX - span * scaleX * 0.12 + 3, wire2);
      ctx.moveTo(poleX, poleTop + bodyH * 0.1);
      ctx.lineTo(poleX - span * scaleX * 0.12 + 3, wireY);
      ctx.stroke();
      /* Изоляторы */
      ctx.fillStyle = '#7e8ea6';
      ctx.fillRect(poleX - 4, poleTop + bodyH * 0.08, 3, bodyH * 0.12);
    }
  }

  /* ---------- Фигурка пассажира ---------- */
  const PERSON_COLORS = ['#e9b17c', '#7fa9e0', '#e07a6a', '#7fcdb4', '#d9c27a', '#b39ae0', '#e890b4', '#8fb6d9'];
  function drawPerson(ctx, x, feetY, h, seed, alpha, walking) {
    ctx.save();
    ctx.globalAlpha *= alpha;
    const skin = ['#f1c9a5', '#d9a67c', '#b9825a', '#f6d7bd'][Math.floor(hash(seed * 3.7) * 4)];
    const coat = PERSON_COLORS[Math.floor(hash(seed * 5.1 + 2) * PERSON_COLORS.length)];
    const headR = h * 0.16;
    const bob = walking ? Math.sin(walking) * h * 0.025 : 0;
    /* Ноги */
    ctx.fillStyle = '#17233a';
    ctx.fillRect(x - h * 0.15, feetY - h * 0.3, h * 0.11, h * 0.3);
    ctx.fillRect(x + h * 0.04, feetY - h * 0.3, h * 0.11, h * 0.3);
    /* Пальто */
    fillRR(ctx, x - h * 0.21, feetY - h * 0.76 + bob, h * 0.42, h * 0.5, h * 0.12, coat);
    /* Голова */
    circle(ctx, x, feetY - h * 0.86 + bob, headR, skin);
    /* Шапка/волосы */
    ctx.beginPath();
    ctx.arc(x, feetY - h * 0.89 + bob, headR * 1.02, Math.PI, 0);
    ctx.fillStyle = hash(seed * 7.3) > 0.5 ? '#283652' : '#5a3b2c';
    ctx.fill();
    ctx.restore();
  }

  /* ---------- Станция: задний план (до поезда) ---------- */
  function drawStationBack(ctx, W, H, st, geo) {
    const { sx, bodyH, floorY, trainTop, trainPxLen, carW, gap, time } = geo;
    const platformLeft = sx - trainPxLen - bodyH * 0.5;
    const platformRight = sx + bodyH * 0.22;
    if (platformRight < -80 || platformLeft > W + 80) return;
    const canopyY = trainTop - bodyH * 0.5;
    const signH = Math.max(26, bodyH * 0.46);

    /* Колонны навеса */
    const colCount = Math.max(2, Math.round(trainPxLen / (bodyH * 2.7)));
    for (let i = 0; i <= colCount; i++) {
      const cx = platformLeft + bodyH * 0.6 + (platformRight - platformLeft - bodyH * 1.2) * (i / colCount);
      if (cx < -30 || cx > W + 30) continue;
      const cg = ctx.createLinearGradient(cx - 3, 0, cx + 3, 0);
      cg.addColorStop(0, '#1c3354');
      cg.addColorStop(1, '#12233f');
      ctx.fillStyle = cg;
      ctx.fillRect(cx - bodyH * 0.035, canopyY, bodyH * 0.07, floorY - canopyY + 4);
    }

    /* Навес */
    const canLeft = platformLeft + bodyH * 0.2;
    const canRight = platformRight - bodyH * 0.2;
    const canGrad = ctx.createLinearGradient(0, canopyY - 8, 0, canopyY + bodyH * 0.16);
    canGrad.addColorStop(0, '#31527f');
    canGrad.addColorStop(1, '#15294a');
    fillRR(ctx, canLeft, canopyY - bodyH * 0.08, canRight - canLeft, bodyH * 0.15, bodyH * 0.06, canGrad);
    ctx.fillStyle = 'rgba(233,91,12,0.85)';
    ctx.fillRect(canLeft + bodyH * 0.1, canopyY + bodyH * 0.055, canRight - canLeft - bodyH * 0.2, Math.max(1.5, bodyH * 0.025));

    /* Лампы под навесом */
    for (let i = 1; i < colCount; i += 2) {
      const lx = platformLeft + bodyH * 0.6 + (platformRight - platformLeft - bodyH * 1.2) * (i / colCount);
      if (lx < -40 || lx > W + 40) continue;
      const lampY = canopyY + bodyH * 0.12;
      const glow = ctx.createRadialGradient(lx, lampY, 0, lx, lampY, bodyH * 1.9);
      glow.addColorStop(0, 'rgba(255,224,160,0.36)');
      glow.addColorStop(0.4, 'rgba(255,206,130,0.12)');
      glow.addColorStop(1, 'rgba(255,200,120,0)');
      circle(ctx, lx, lampY, bodyH * 1.9, glow);
      ctx.fillStyle = '#ffe9b8';
      ctx.fillRect(lx - bodyH * 0.16, lampY - 2, bodyH * 0.32, 3);
    }

    /* Вывеска станции */
    const fs = Math.max(13, Math.min(bodyH * 0.3, 21));
    ctx.font = `800 ${fs}px Inter, "Segoe UI", Roboto, Arial, sans-serif`;
    const label = st.name;
    const tagText = 'МЦД-3';
    ctx.font = `800 ${Math.max(9, fs * 0.56)}px Inter, "Segoe UI", Roboto, Arial, sans-serif`;
    const tagW = ctx.measureText(tagText).width + fs * 0.7;
    ctx.font = `800 ${fs}px Inter, "Segoe UI", Roboto, Arial, sans-serif`;
    const nameW = ctx.measureText(label).width;
    const signW = tagW + nameW + fs * 1.5 + 14;
    const signOffset = Math.min(trainPxLen * 0.32, W * 0.34);
    let signX = Math.max(6, sx - signOffset - signW / 2);
    let signY = canopyY - signH - Math.max(10, bodyH * 0.22);
    const markerTop = trainTop - bodyH * 0.98;
    const bw = Math.max(54, bodyH * 1.05);
    const bh = Math.max(22, bodyH * 0.42);
    /* На узких экранах вывеска и знак «СТОП» не должны перекрывать друг друга */
    const hCollide = signX + signW > sx - bw / 2 - 6 && signX < sx + bw / 2 + 6;
    if (hCollide && signY + signH > markerTop - bh - 8) {
      signY = Math.max(6, markerTop - bh - signH - 8);
      signX = clamp(sx - signW - bw / 2 - 10, 6, Math.max(6, W - signW - 6));
    }
    if (signX > W - 10) return;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.4)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 5;
    fillRR(ctx, signX, signY, signW, signH, signH * 0.28, 'rgba(7,20,42,0.94)');
    ctx.restore();
    rrPath(ctx, signX, signY, signW, signH, signH * 0.28);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,132,54,0.9)';
    ctx.stroke();
    /* Оранжевый бейдж МЦД-3 */
    fillRR(ctx, signX + signH * 0.24, signY + signH * 0.24, tagW, signH * 0.52, signH * 0.2, '#e95b0c');
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${Math.max(9, fs * 0.56)}px Inter, "Segoe UI", Roboto, Arial, sans-serif`;
    ctx.fillText(tagText, signX + signH * 0.24 + tagW / 2, signY + signH * 0.5 + 0.5);
    ctx.font = `800 ${fs}px Inter, "Segoe UI", Roboto, Arial, sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f2f7ff';
    ctx.fillText(label, signX + signH * 0.24 + tagW + fs * 0.55, signY + signH * 0.5 + 0.5);

    /* Стойка «СТОП» (цель остановки) */
    ctx.fillStyle = '#8fa4c2';
    ctx.fillRect(sx - Math.max(1.5, bodyH * 0.035), markerTop, Math.max(3, bodyH * 0.07), floorY - markerTop);
    fillRR(ctx, sx - bw / 2, markerTop - bh, bw, bh, bh * 0.26, 'rgba(6,32,28,0.95)');
    rrPath(ctx, sx - bw / 2, markerTop - bh, bw, bh, bh * 0.26);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#38d39f';
    ctx.stroke();
    ctx.fillStyle = '#9ff3d8';
    ctx.font = `900 ${Math.max(10, bh * 0.5)}px Inter, "Segoe UI", Roboto, Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('СТОП', sx, markerTop - bh * 0.46);

    /* Вертикальный ориентир цели */
    ctx.save();
    ctx.setLineDash([4, 6]);
    ctx.strokeStyle = 'rgba(56,211,159,0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(sx, markerTop);
    ctx.lineTo(sx, floorY + 2);
    ctx.stroke();
    ctx.restore();
  }

  /* ---------- Станция: передний план (после поезда) ---------- */
  function drawStationFront(ctx, W, H, st, geo) {
    const { sx, bodyH, floorY, trainPxLen, time, scaleX, doorCenters } = geo;
    const platformLeft = sx - trainPxLen - bodyH * 0.5;
    const platformRight = sx + bodyH * 0.22;
    if (platformRight < -100 || platformLeft > W + 100) return;
    const platformTop = floorY + bodyH * 0.015;
    const faceH = clamp(H * 0.115, 38, 84);
    const topH = Math.max(3, bodyH * 0.055);

    /* Свечение из открытых дверей на платформу */
    const open = st.doorsOpen || 0;
    if (open > 0.05 && doorCenters && doorCenters.length) {
      doorCenters.forEach(dc => {
        if (dc < -80 || dc > W + 80) return;
        const g = ctx.createRadialGradient(dc, platformTop, 0, dc, platformTop, bodyH * 1.6);
        g.addColorStop(0, `rgba(255,220,150,${0.3 * open})`);
        g.addColorStop(1, 'rgba(255,210,140,0)');
        ctx.fillStyle = g;
        ctx.fillRect(dc - bodyH * 1.6, platformTop - bodyH * 0.9, bodyH * 3.2, bodyH * 1.8);
      });
    }

    /* Лицевая часть платформы */
    const pf = ctx.createLinearGradient(0, platformTop, 0, platformTop + faceH);
    pf.addColorStop(0, '#3b4d6b');
    pf.addColorStop(0.4, '#2a3b58');
    pf.addColorStop(1, '#16263f');
    ctx.fillStyle = pf;
    ctx.fillRect(platformLeft, platformTop, platformRight - platformLeft, faceH);
    /* Верхний бортик */
    ctx.fillStyle = '#cfd9e9';
    ctx.fillRect(platformLeft, platformTop, platformRight - platformLeft, topH);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(platformLeft, platformTop, platformRight - platformLeft, Math.max(1, topH * 0.4));
    /* Тёмный низ */
    ctx.fillStyle = 'rgba(5,11,21,0.55)';
    ctx.fillRect(platformLeft, platformTop + faceH - 3, platformRight - platformLeft, 3);

    /* Оранжевая линия и надпись на платформе */
    const stripeY = platformTop + faceH * 0.34;
    ctx.fillStyle = 'rgba(233,91,12,0.85)';
    ctx.fillRect(platformLeft, stripeY, platformRight - platformLeft, Math.max(2, bodyH * 0.035));
    ctx.save();
    ctx.beginPath();
    ctx.rect(platformLeft, platformTop, platformRight - platformLeft, faceH);
    ctx.clip();
    ctx.font = `800 ${Math.max(11, bodyH * 0.22)}px Inter, "Segoe UI", Roboto, Arial, sans-serif`;
    ctx.fillStyle = 'rgba(213,226,246,0.26)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const label = st.name.toUpperCase();
    const tw = ctx.measureText(label).width + bodyH * 1.2;
    const startX = Math.floor((platformLeft - (camOffsetMod(platformLeft, tw))) / tw) * tw;
    for (let x = platformLeft - tw; x < platformRight + tw; x += tw) {
      ctx.fillText(label, x + bodyH * 0.4, platformTop + faceH * 0.68);
    }
    ctx.restore();

    /* Зона остановки ±10 м */
    const tolPx = (geo.stopTol || 10) * scaleX;
    ctx.fillStyle = 'rgba(56,211,159,0.22)';
    ctx.fillRect(sx - tolPx, platformTop, tolPx * 2, topH + 2);
    ctx.fillStyle = 'rgba(56,211,159,0.85)';
    ctx.fillRect(sx - tolPx - 1.5, platformTop - 2, 3, topH + 7);
    ctx.fillRect(sx + tolPx - 1.5, platformTop - 2, 3, topH + 7);

    /* Пассажиры на платформе */
    const personH = clamp(bodyH * 0.52, 20, 46);
    const feetY = platformTop + 1;
    const leftX = Math.max(platformLeft + 18, -20);
    const rightX = Math.min(sx - bodyH * 0.55, W + 20);
    if (rightX - leftX < 30) return;
    const boarding = st.boarding;
    const waiting = Math.max(0, st.waiting || 0);

    /* Ожидающие */
    const slots = clamp(Math.ceil(waiting / 3), 0, 12);
    const fade = boarding && boarding.active ? clamp(1 - boarding.p * 1.15, 0, 1) : 1;
    if (waiting > 0 && fade > 0.02) {
      for (let i = 0; i < slots; i++) {
        const seed = st.seed * 13 + i * 7 + 1;
        const baseX = leftX + (rightX - leftX) * (0.08 + hash(seed) * 0.84);
        /* Не рисуем прямо на метке */
        const px = Math.abs(baseX - sx) < bodyH * 0.7 ? baseX - bodyH * 0.9 : baseX;
        const targetDoor = doorCenters && doorCenters.length ? doorCenters[0] : sx - bodyH;
        const drift = boarding && boarding.active ? (targetDoor - px) * boarding.p * 0.25 : 0;
        const bob = Math.sin(time * 1.6 + i) * 0.8;
        drawPerson(ctx, px + drift, feetY + bob, personH * (0.9 + hash(seed + 2) * 0.2), seed, fade * (0.85 + hash(seed + 5) * 0.15), 0);
      }
    }

    /* Вышедшие пассажиры (первая фаза открытых дверей) */
    if (boarding && boarding.active && boarding.p < 0.42 && boarding.alight > 0 && doorCenters && doorCenters.length) {
      const q = clamp(boarding.p / 0.42, 0, 1);
      const count = Math.min(4, boarding.alight);
      for (let i = 0; i < count; i++) {
        const dc = doorCenters[i % doorCenters.length];
        if (dc < -60 || dc > W + 60) continue;
        const dir = i % 2 === 0 ? -1 : 1;
        const walk = q * bodyH * (1.1 + i * 0.35);
        drawPerson(ctx, dc + dir * (bodyH * 0.15 + walk), feetY, personH * (0.9 + i * 0.04), st.seed * 3 + i, clamp((1 - q * 0.5), 0, 1), q * 14 + i * 2);
      }
    }
  }
  function camOffsetMod(v, m) {
    return ((v % m) + m) % m;
  }

  /* ---------- Полная сцена поездки ---------- */
  function drawScene(ctx, W, H, state) {
    const cfg = state.trainCfg;
    const bodyH = clamp(H * 0.165, 48, 80);
    const railY = Math.round(H * 0.815);
    const floorY = railY - bodyH * 0.26;
    const trainTop = floorY - bodyH;
    const m = metrics(bodyH, cfg.cars);
    const trainPxLen = m.totalW;

    const fit = W < 620;
    const viewMeters = fit ? 140 : 165;
    const scaleX = W / viewMeters;
    const frontFrac = fit ? 0.5 : 0.36;
    const camX = state.frontX - frontFrac * viewMeters;
    const frontPx = (state.frontX - camX) * scaleX;

    const t = state.time || 0;

    /* 1. Небо и фон */
    drawSky(ctx, W, H, railY, t);
    const camPx = camX * scaleX;
    drawSkyline(ctx, W, railY, H, camPx, {
      parallax: 0.08, width: Math.max(44, W * 0.06), minH: H * 0.13, maxH: H * 0.32,
      color: '#10284c', windows: true, winGap: Math.max(8, W * 0.009),
      winColor: 'rgba(255,198,114,0.62)', seed: 1.3
    });
    drawSkyline(ctx, W, railY, H, camPx, {
      parallax: 0.24, width: Math.max(52, W * 0.075), minH: H * 0.07, maxH: H * 0.21,
      color: '#0a1b37', windows: true, winGap: Math.max(10, W * 0.011),
      winColor: 'rgba(255,190,104,0.55)', seed: 4.7, trees: true, treeColor: '#081731'
    });

    /* 2. Путь */
    drawTrack(ctx, W, H, railY, bodyH, camX, scaleX);

    /* 3. Контактная сеть */
    const wireY = floorY - bodyH - bodyH * 0.62;
    drawCatenary(ctx, W, H, railY, bodyH, camX, scaleX, wireY);

    /* Видимые станции */
    const visibleStations = [];
    if (state.stations) {
      for (const st of state.stations) {
        const sx = (st.x - camX) * scaleX;
        if (sx + bodyH * 2 < -trainPxLen) continue;
        if (sx - trainPxLen - bodyH * 2 > W) continue;
        visibleStations.push({ ...st, sx });
      }
    }
    const isCurrentTarget = st => state.targetIndex != null && st.index === state.targetIndex;

    /* Точки дверей для передних вагонов (для свечения и пассажиров) */
    const doorCenters = [];
    for (let i = 0; i < Math.min(3, cfg.cars); i++) {
      const xR = frontPx - i * (m.carW + m.gap);
      doorCenters.push(xR - m.carW * 0.25, xR - m.carW * 0.75);
    }

    /* 4. Задний план станций */
    const geoBase = { bodyH, floorY, trainTop, trainPxLen, carW: m.carW, gap: m.gap, time: t, scaleX, doorCenters, stopTol: state.stopTol };
    for (const st of visibleStations) {
      const isTarget = isCurrentTarget(st);
      drawStationBack(ctx, W, H, {
        name: st.name,
        sx: st.sx
      }, { ...geoBase, sx: st.sx });
    }

    /* 5. Поезд */
    if (state.doorsOpen > 0.05) {
      /* Тёплый отсвет фар не нужен; лёгкая тень под составом */
    }
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(frontPx - trainPxLen * 0.18, railY + bodyH * 0.06, Math.min(trainPxLen * 0.45, W * 0.5), bodyH * 0.08, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    drawTrain(ctx, {
      cfg, frontX: frontPx, bottomY: floorY, bodyH,
      doorOpen: state.doorsOpen || 0,
      occupancy: state.occupancy || 0.2,
      time: t, lightsOn: true
    });

    /* 6. Передний план станций и пассажиры */
    for (const st of visibleStations) {
      const isTarget = isCurrentTarget(st);
      const boarding = isTarget ? state.boarding : null;
      drawStationFront(ctx, W, H, {
        name: st.name,
        seed: st.index + 3,
        waiting: isTarget ? (state.waiting || 0) : 0,
        doorsOpen: isTarget ? (state.doorsOpen || 0) : 0,
        boarding: isTarget ? boarding : null,
        sx: st.sx
      }, { ...geoBase, sx: st.sx });
    }

    /* 7. Лёгкая виньетка */
    const vg = ctx.createLinearGradient(0, 0, 0, H);
    vg.addColorStop(0, 'rgba(4,10,22,0.18)');
    vg.addColorStop(0.25, 'rgba(4,10,22,0)');
    vg.addColorStop(0.82, 'rgba(4,10,22,0)');
    vg.addColorStop(1, 'rgba(4,10,22,0.34)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
  }

  /* ---------- Превью в меню ---------- */
  function drawPreview(ctx, W, H, cfg, time) {
    const compact = H < 200;
    const railY = Math.round(H * (compact ? 0.93 : 0.9));
    const bodyH = clamp(H * (compact ? 0.34 : 0.38), 52, 88);
    const floorY = railY - bodyH * 0.26;
    drawSky(ctx, W, H, railY, time);
    const camPx = time * 16;
    drawSkyline(ctx, W, railY, H, camPx, {
      parallax: 0.08, width: Math.max(40, W * 0.06), minH: H * 0.12, maxH: H * 0.34,
      color: '#122b51', windows: true, winGap: Math.max(8, W * 0.01),
      winColor: 'rgba(255,198,114,0.68)', seed: 2.1
    });
    drawSkyline(ctx, W, railY, H, camPx, {
      parallax: 0.22, width: Math.max(46, W * 0.075), minH: H * 0.08, maxH: H * 0.22,
      color: '#0a1b37', windows: true, winGap: Math.max(10, W * 0.012),
      winColor: 'rgba(255,190,104,0.55)', seed: 6.3, trees: true, treeColor: '#081731'
    });
    drawTrack(ctx, W, H, railY, bodyH, camPx, W / 120);
    /* Провода */
    const wireY = floorY - bodyH - bodyH * 0.62;
    ctx.strokeStyle = 'rgba(190,208,236,0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, wireY);
    ctx.lineTo(W, wireY);
    ctx.stroke();
    /* Поезд с циклически открывающимися дверями */
    const cyc = time % 8;
    let open = 0;
    if (cyc > 5.0 && cyc < 5.5) open = (cyc - 5.0) / 0.5;
    else if (cyc >= 5.5 && cyc < 6.6) open = 1;
    else if (cyc >= 6.6 && cyc < 7.1) open = (7.1 - cyc) / 0.5;
    open = open * open * (3 - 2 * open);
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(W * 0.6, railY + bodyH * 0.07, W * 0.42, bodyH * 0.08, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    drawTrain(ctx, {
      cfg, frontX: W * 0.94, bottomY: floorY, bodyH,
      doorOpen: open, occupancy: 0.5, time, lightsOn: true
    });
    const vg = ctx.createLinearGradient(0, 0, 0, H);
    vg.addColorStop(0, 'rgba(4,10,22,0.22)');
    vg.addColorStop(0.3, 'rgba(4,10,22,0)');
    vg.addColorStop(1, 'rgba(4,10,22,0.25)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
  }

  return { drawScene, drawPreview, drawTrain, metrics, hash };
})();
