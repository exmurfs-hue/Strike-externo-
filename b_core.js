'use strict';
/* ===================== NÚCLEO: mapa, física, projéteis, navegação, IA ===================== */
const Core = (() => {
  const A = { hx: 24, hz: 17.7, H: 8 };          // campo indoor 48 x 35,4 m, teto 8 m
  const PR = 0.38, STEP = 0.35;
  const STAND_H = 1.8, CROUCH_H = 1.2, EYE_STAND = 1.65, EYE_CROUCH = 1.05, PRONE_H = 0.6, EYE_PRONE = 0.42, PRONE_SPD = 1.5;
  const WALK = 5.3, RUN = 8.8, CROUCH_SPD = 2.9, JUMP_V = 6.6, GRAV = 20;
  const DASH_SPD = 15, DASH_END = 5, DASH_T = 0.45, DASH_CD = 2.4;
  const BALL_SPEED = 85, BALL_G = 5, FIRE_CD = 0.11, MAG = 30, RELOAD_T = 1.7;
  const HIT_R = 0.36, HP_MAX = 100, DMG_BODY = 20, DMG_HEAD = 45;
  /* armas: o marcador é o padrão de todos os modos (valores de sempre); a sniper só entra no modo SNIPER (Core.setWeapon).
     ko = um acerto elimina (sem dano parcial de HP); scope = tem luneta (na luneta o tiro sai no centro do retículo). */
  const WPN = {
    marker: { id: 'marker', speed: BALL_SPEED, g: BALL_G, cd: FIRE_CD, mag: MAG, reload: RELOAD_T, life: 1.8, bloom: 0.2, ko: false, scope: false, react: 0 },
    sniper: { id: 'sniper', speed: 150, g: 1.2, cd: 1.15, mag: 5, reload: 2.4, life: 1.6, bloom: 0, ko: true, scope: true, react: 0.3 },
  };
  const wpnOf = e => (e && e.w) || WPN.marker;
  function setWeapon(e, id) { e.w = WPN[id] || WPN.marker; e.ammo = e.w.mag; e.reloadT = 0; e.fireCd = 0; e.bloom = 0; return e.w; }

  const PAL = ['#ff7a1a', '#19c9ff', '#ffd400', '#ff2e93', '#f2f5ff', '#8cff1f', '#9a5cff'];

  // Mapa: campo indoor de paintball (referência de vista de topo). Eixo x = base A (x<0) -> base B (x>0); z = esquerda(-) / direita(+).
  // Coordenadas medidas na planta (px) e convertidas: 418,5 px = 24 m. O lado B é o espelho do lado A pela linha central.
  // Tipos: 'box' (pode ter ry = giro em Y), 'cyl', 'tri' (dorito: prisma triangular com a crista ao longo de x).
  const RED = '#d62a36', BLU = '#2b55d1';
  const S = 24 / 418.5, CXp = 328.5, CYp = 437.5;
  const gx = py => (CYp - py) * S, gz = px => (px - CXp) * S;
  /* ---------- MAPAS ----------
     'duel' (1V1): o campo original, exatamente como sempre foi.
     'team' (3V3): versão expandida 72 x 52 m. O campo 1V1 inteiro fica no centro, nas mesmas posições, e ganha
     bases recuadas com muro de proteção, duas faixas laterais novas (corredor de snake e faixa de flanco) e mais
     cobertura nos cantos. Tudo espelhado pela linha central (x -> -x): as duas equipes têm o mesmo layout. */
  function addDuel(MAP) {
    const both = (mk, py) => { MAP.push(mk(gx(py))); if (Math.abs(py - CYp) > 1) MAP.push(mk(-gx(py))); };
    // doritos (coluna esquerda): pequenos 1,9 m / 1,15 m de altura; grandes 2,1 m / 1,5 m
    [[64, 129, 33], [121, 184, 37], [60, 239, 33], [130, 294, 37], [60, 349, 33], [81, 437.5, 38]].forEach(a => {
      const big = a[2] > 35, w = a[2] * S;
      both(x => ({ t: 'tri', x, z: gz(a[0]), w, d: w, h: big ? 1.8 : 1.4, col: RED, k: 'dorito' }), a[1]);
    });
    // cans (cilindros altos) e big cans (largos)
    [[103, 73], [187, 99], [367, 107], [521, 89], [204, 239], [512, 288], [191, 437.5], [467, 437.5]].forEach(a =>
      both(x => ({ t: 'cyl', x, z: gz(a[0]), r: 0.62, h: 1.8, col: RED, top: BLU, k: 'can' }), a[1]));
    both(x => ({ t: 'cyl', x, z: gz(350), r: 1.08, h: 1.5, col: RED, top: BLU, k: 'bigcan' }), 226);
    // bunkers retangulares (cakes): [px, py, largura px (z), altura px (x)]
    [[271, 138, 51, 31], [442, 183, 47, 29], [248, 349, 51, 33], [402, 337, 29, 48], [581, 133, 51, 33]].forEach(a =>
      both(x => ({ t: 'box', x, z: gz(a[0]), w: a[3] * S, d: a[2] * S, h: 1.6, col: RED, end: BLU, k: 'cake' }), a[1]));
    // snake (lado direito): parede baixa e comprida + o "T" na linha central
    MAP.push({ t: 'box', x: gx(438.5), z: gz(582), w: 527 * S, d: 22 * S, h: 1.15, col: RED, end: BLU, k: 'snake', seg: 2.2 });
    MAP.push({ t: 'box', x: 0, z: gz(550) - 0.02, w: 22 * S, d: 43 * S - 0.04, h: 1.15, col: RED, end: BLU, k: 'snake' });
    // X central (duas barras a 45°)
    [Math.PI / 4, -Math.PI / 4].forEach((ry, i) => MAP.push({ t: 'box', x: 0, z: 0, w: 7.6, d: 1.1, h: 2.0, ry, col: RED, end: BLU, k: 'x', grp: 'x' }));
  }
  function addTeam(MAP) {
    addDuel(MAP);
    const two = o => { MAP.push(o); if (Math.abs(o.x) > 0.01) MAP.push(Object.assign({}, o, { x: -o.x, ry: o.ry ? -o.ry : o.ry })); };
    const zz = (f, z) => { f(z); f(-z); };
    const can = (x, z) => two({ t: 'cyl', x, z, r: 0.62, h: 1.8, col: RED, top: BLU, k: 'can' });
    const big = (x, z) => two({ t: 'cyl', x, z, r: 1.08, h: 1.5, col: RED, top: BLU, k: 'bigcan' });
    const dor = (x, z, w, h) => two({ t: 'tri', x, z, w, d: w, h, col: RED, k: 'dorito' });
    const cake = (x, z, w, d, h) => two({ t: 'box', x, z, w, d, h: h || 1.6, col: RED, end: BLU, k: 'cake' });
    const wall = (x, z, w, d, h, seg) => two({ t: 'box', x, z, w, d, h, col: RED, end: BLU, k: 'wall', seg });
    // bases (x = ±25..36): muro alto na frente do spawn (sem linha de tiro entre os spawns) e cobertura nas saídas
    wall(-29.6, 0, 1.1, 8.6, 2.0);
    zz(z => dor(-26.6, z, 2.0, 1.4), 4.8);
    zz(z => cake(-32.0, z, 2.6, 1.5), 8.2);
    zz(z => can(-27.5, z), 10.6);
    zz(z => cake(-27.2, z, 1.5, 2.6), 15.2);
    zz(z => big(-32.6, z), 15.4);
    zz(z => can(-28.2, z), 21.0);
    zz(z => dor(-33.0, z, 2.2, 1.8), 22.0);
    // faixa de flanco (z = -17,7..-26): cobertura alternada em toda a extensão
    two({ t: 'box', x: 0, z: -22.0, w: 3.2, d: 1.6, h: 1.6, col: RED, end: BLU, k: 'cake' });
    can(-5.6, -20.4); dor(-6.2, -23.8, 1.9, 1.4); dor(-11.0, -21.8, 2.1, 1.8); cake(-16.0, -21.0, 1.5, 2.6); can(-20.6, -23.6); big(-21.4, -19.9);
    // corredor da snake (z = 17,7..26): segunda snake paralela à original com passagem no meio, e cobertura nas pontas
    wall(-8.2, 22.2, 13.0, 1.26, 1.15, 2.2);
    two({ t: 'cyl', x: 0, z: 18.6, r: 1.08, h: 1.5, col: RED, top: BLU, k: 'bigcan' }); // no meio do corredor, em frente à passagem
    dor(-18.6, 20.4, 2.1, 1.8); can(-18.4, 24.2); cake(-22.6, 23.2, 2.6, 1.5);
  }
  const MAPS = {
    duel: { hx: 24, hz: 17.7, build: addDuel, spawns: [[{ x: gx(823), z: 0 }], [{ x: gx(53), z: 0 }]] },
    team: { hx: 36, hz: 26, build: addTeam, spawns: [[{ x: -33.2, z: 0 }, { x: -33.2, z: -2.6 }, { x: -33.2, z: 2.6 }], [{ x: 33.2, z: 0 }, { x: 33.2, z: 2.6 }, { x: 33.2, z: -2.6 }]] },
  };
  let mapId = 'duel';
  const MAP = [];
  const OBS = MAP;
  const prep = o => {
    o.c = o.c || 0;
    if (o.t === 'box' || o.t === 'tri') {
      o.hw = o.w / 2; o.hd = o.d / 2; o.rc = Math.cos(o.ry || 0); o.rs = Math.sin(o.ry || 0); o.rot = !!o.ry;
      // caixa envolvente em mundo (testes, cobertura); colisão usa o referencial local quando há giro/prisma
      const ex = Math.abs(o.rc) * o.hw + Math.abs(o.rs) * o.hd, ez = Math.abs(o.rs) * o.hw + Math.abs(o.rc) * o.hd;
      o.x0 = o.x - ex; o.x1 = o.x + ex; o.z0 = o.z - ez; o.z1 = o.z + ez;
    }
  };
  addDuel(MAP); OBS.forEach(prep);
  const SPAWN = [{ x: gx(823), z: 0, yaw: -Math.PI / 2 }, { x: gx(53), z: 0, yaw: Math.PI / 2 }];
  const SPAWNS = [[SPAWN[0]], [SPAWN[1]]];
  // local <-> mundo (giro em Y como no three.js): mundo = (c*lx + s*lz, -s*lx + c*lz)
  const toLx = (o, x, z) => o.rc * (x - o.x) - o.rs * (z - o.z), toLz = (o, x, z) => o.rs * (x - o.x) + o.rc * (z - o.z);

  /* ---------- colisão de movimento ---------- */
  function overlapXZ(o, x, z, r) {
    if (o.t === 'cyl') { const dx = x - o.x, dz = z - o.z, rr = r + o.r; return dx * dx + dz * dz < rr * rr; }
    if (o.rot) { const lx = toLx(o, x, z), lz = toLz(o, x, z), cx = Math.max(-o.hw, Math.min(lx, o.hw)), cz = Math.max(-o.hd, Math.min(lz, o.hd)); return (lx - cx) ** 2 + (lz - cz) ** 2 < r * r; }
    const cx = Math.max(o.x0, Math.min(x, o.x1)), cz = Math.max(o.z0, Math.min(z, o.z1));
    const dx = x - cx, dz = z - cz; return dx * dx + dz * dz < r * r;
  }
  function pushOut(o, e) {
    if (o.t === 'cyl') {
      const dx = e.x - o.x, dz = e.z - o.z, rr = e.r + o.r, d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr) return;
      const d = Math.sqrt(d2) || 1e-4; e.x = o.x + dx / d * rr; e.z = o.z + dz / d * rr; return;
    }
    if (o.rot) {
      const lx = toLx(o, e.x, e.z), lz = toLz(o, e.x, e.z), cx = Math.max(-o.hw, Math.min(lx, o.hw)), cz = Math.max(-o.hd, Math.min(lz, o.hd));
      let dx = lx - cx, dz = lz - cz, nx, nz; const d2 = dx * dx + dz * dz; if (d2 >= e.r * e.r) return;
      if (d2 > 1e-8) { const d = Math.sqrt(d2); nx = cx + dx / d * e.r; nz = cz + dz / d * e.r; }
      else { const m = Math.min(o.hw - Math.abs(lx), o.hd - Math.abs(lz)); if (m === o.hw - Math.abs(lx)) { nx = Math.sign(lx || 1) * (o.hw + e.r); nz = lz; } else { nx = lx; nz = Math.sign(lz || 1) * (o.hd + e.r); } }
      e.x = o.x + o.rc * nx + o.rs * nz; e.z = o.z - o.rs * nx + o.rc * nz; return;
    }
    const cx = Math.max(o.x0, Math.min(e.x, o.x1)), cz = Math.max(o.z0, Math.min(e.z, o.z1));
    let dx = e.x - cx, dz = e.z - cz; const d2 = dx * dx + dz * dz;
    if (d2 >= e.r * e.r) return;
    if (d2 > 1e-8) { const d = Math.sqrt(d2); e.x = cx + dx / d * e.r; e.z = cz + dz / d * e.r; return; }
    const l = e.x - o.x0, rt = o.x1 - e.x, tp = e.z - o.z0, bt = o.z1 - e.z, m = Math.min(l, rt, tp, bt);
    if (m === l) e.x = o.x0 - e.r; else if (m === rt) e.x = o.x1 + e.r; else if (m === tp) e.z = o.z0 - e.r; else e.z = o.z1 + e.r;
  }
  function groundAt(x, z, r, y) {
    let g = 0;
    for (let i = 0; i < OBS.length; i++) {
      const o = OBS[i]; if (o.y0 || o.h > y + STEP || o.h <= g) continue;
      if (overlapXZ(o, x, z, r * 0.85)) g = o.h;
    }
    return g;
  }

  function newEntity(id, spawn) {
    return {
      id, x: spawn.x, y: 0, z: spawn.z, vx: 0, vy: 0, vz: 0, yaw: spawn.yaw, pitch: 0, r: PR,
      crouch: 0, prone: 0, h: STAND_H, eye: EYE_STAND, onGround: true, alive: true, hp: HP_MAX,
      ammo: MAG, reloadT: 0, fireCd: 0, bloom: 0, shots: 0, hits: 0, speedFrac: 0, ads: false, stepDist: 0,
      dashT: 0, dashCd: 0, dashVX: 0, dashVZ: 0, running: false, slideK: 0
    };
  }
  function resetEntity(e, spawn) {
    Object.assign(e, { x: spawn.x, y: 0, z: spawn.z, vx: 0, vy: 0, vz: 0, yaw: spawn.yaw, pitch: 0, crouch: 0, prone: 0, h: STAND_H, eye: EYE_STAND,
      onGround: true, alive: true, hp: HP_MAX, ammo: wpnOf(e).mag, reloadT: 0, fireCd: 0, bloom: 0, speedFrac: 0, ads: false, dashT: 0, dashCd: 0.6, running: false, slideK: 0 });
  }

  // c: {mx(direita), mz(frente), crouch, run, jump, ads, dash}
  function stepEntity(e, c, dt) {
    e.crouch += ((c.crouch ? 1 : 0) - e.crouch) * Math.min(1, dt * 12);
    // deslize do dash: abaixa rápido, levanta um pouco mais devagar
    e.slideK += ((e.dashT > 0 ? 1 : 0) - e.slideK) * Math.min(1, dt * (e.dashT > 0 ? 22 : 7));
    // deitar: hitbox e olhos baixos, só rasteja (sem correr, pular ou dash)
    e.prone += ((c.prone && e.onGround ? 1 : 0) - e.prone) * Math.min(1, dt * 6); const pr = e.prone;
    const cr = Math.max(e.crouch, e.slideK * 0.95);
    e.h = (STAND_H - (STAND_H - CROUCH_H) * cr - 0.18 * e.slideK) * (1 - pr) + PRONE_H * pr;
    e.eye = (EYE_STAND - (EYE_STAND - EYE_CROUCH) * cr - 0.28 * e.slideK) * (1 - pr) + EYE_PRONE * pr;
    e.ads = !!c.ads;
    let ix = c.mx || 0, iz = c.mz || 0; const len = Math.hypot(ix, iz);
    if (len > 1) { ix /= len; iz /= len; }
    e.running = !!(c.run && !c.crouch && !c.ads && len > 0.1 && pr < 0.3);
    let spd = c.crouch ? CROUCH_SPD : (e.running ? RUN : WALK); if (pr > 0.3) spd = PRONE_SPD;
    if (c.ads) spd *= 0.62;
    const sy = Math.sin(e.yaw), cy = Math.cos(e.yaw);
    // dash
    e.dashCd = Math.max(0, e.dashCd - dt);
    if (c.dash && e.dashCd <= 0 && e.dashT <= 0 && e.alive && pr < 0.3) {
      let dl = ix, dz = iz; const l = Math.hypot(dl, dz); if (l < 0.1) { dl = 0; dz = 1; } else { dl /= l; dz /= l; }
      e.dashVX = cy * dl - sy * dz; e.dashVZ = -sy * dl - cy * dz; e.dashT = DASH_T; e.dashCd = DASH_CD; e.dashed = true;
    }
    if (e.dashT > 0 && c.jump && e.onGround) e.dashT = 0;           // pular cancela o deslize
    if (e.dashT > 0) {
      e.dashT -= dt; const el = Math.max(0, Math.min(1, 1 - e.dashT / DASH_T)), v = DASH_END + (DASH_SPD - DASH_END) * Math.pow(Math.sin(Math.PI * Math.min(1, el * 0.92 + 0.04)), 0.9);  // acelera e desacelera suave
      // controle parcial: a direção do impulso curva um pouco em direção ao input atual
      if (ix * ix + iz * iz > 0.01) {
        const il = Math.hypot(ix, iz), tx = (cy * ix - sy * iz) / il, tz = (-sy * ix - cy * iz) / il, kk = Math.min(1, dt * 4);
        let nx = e.dashVX + (tx - e.dashVX) * kk, nz = e.dashVZ + (tz - e.dashVZ) * kk; const nl = Math.hypot(nx, nz) || 1; e.dashVX = nx / nl; e.dashVZ = nz / nl;
      }
      e.vx = e.dashVX * v; e.vz = e.dashVZ * v;
      if (!e.onGround && e.vy < 0) e.vy *= 0.6;
      if (e.dashT <= 0) { e.dashT = 0; e.vx *= 0.8; e.vz *= 0.8; }
    } else {
      const wx = (cy * ix - sy * iz) * spd, wz = (-sy * ix - cy * iz) * spd;
      const k = Math.min(1, dt * (e.onGround ? 16 : 2.5));
      e.vx += (wx - e.vx) * k; e.vz += (wz - e.vz) * k;
    }
    if (c.jump && e.onGround && pr < 0.3) { e.vy = JUMP_V; e.onGround = false; e.jumped = true; }
    e.vy -= GRAV * dt;

    const hs = Math.hypot(e.vx, e.vz), steps = Math.max(1, Math.ceil(hs * dt / 0.15)), sdt = dt / steps;
    for (let s = 0; s < steps; s++) {
      e.x += e.vx * sdt; e.z += e.vz * sdt;
      e.x = Math.max(-A.hx + e.r, Math.min(A.hx - e.r, e.x));
      e.z = Math.max(-A.hz + e.r, Math.min(A.hz - e.r, e.z));
      for (let i = 0; i < OBS.length; i++) { const o = OBS[i]; if (o.h > e.y + STEP && !(o.y0 && e.y + e.h <= o.y0)) pushOut(o, e); }
    }
    e.y += e.vy * dt;
    const g = groundAt(e.x, e.z, e.r, e.y);
    if (e.y <= g + 0.001 && e.vy <= 0) { if (!e.onGround && e.vy < -4) e.landed = true; e.y = g; e.vy = 0; e.onGround = true; }
    else e.onGround = false;
    e.speedFrac = Math.min(1, Math.hypot(e.vx, e.vz) / RUN);
    if (e.onGround) e.stepDist += Math.hypot(e.vx, e.vz) * dt;
    e.fireCd = Math.max(0, e.fireCd - dt);
    e.bloom = Math.max(0, e.bloom - dt * 4);
    if (e.reloadT > 0) { e.reloadT -= dt; if (e.reloadT <= 0) { e.reloadT = 0; e.ammo = wpnOf(e).mag; e.reloadDone = true; } }
  }

  /* ---------- raios ---------- */
  function rayBox(ax, ay, az, dx, dy, dz, x0, x1, y0, y1, z0, z1) {
    let tmin = 0, tmax = 1, nx = 0, ny = 0, nz = 0;
    const a = [ax, ay, az], d = [dx, dy, dz], lo = [x0, y0, z0], hi = [x1, y1, z1];
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-9) { if (a[i] < lo[i] || a[i] > hi[i]) return null; continue; }
      let t1 = (lo[i] - a[i]) / d[i], t2 = (hi[i] - a[i]) / d[i], sg = -1;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; sg = 1; }
      if (t1 > tmin) { tmin = t1; nx = ny = nz = 0; if (i === 0) nx = sg; else if (i === 1) ny = sg; else nz = sg; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
    return { t: tmin, nx, ny, nz };
  }
  function rayCyl(ax, ay, az, dx, dy, dz, cx, cz, r, y0, y1) {
    const ox = ax - cx, oz = az - cz, a = dx * dx + dz * dz;
    let best = null;
    if (a > 1e-12) {
      const b = 2 * (ox * dx + oz * dz), c = ox * ox + oz * oz - r * r, disc = b * b - 4 * a * c;
      if (disc >= 0) {
        const sq = Math.sqrt(disc); let t = (-b - sq) / (2 * a);
        if (c <= 0) t = 0;
        if (t >= 0 && t <= 1) {
          const y = ay + dy * t;
          if (y >= y0 && y <= y1) { const px = ox + dx * t, pz = oz + dz * t, l = Math.hypot(px, pz) || 1; best = { t, nx: px / l, ny: 0, nz: pz / l }; }
        }
      }
    }
    if (Math.abs(dy) > 1e-9) {
      const tt = dy < 0 ? (y1 - ay) / dy : (y0 - ay) / dy;
      if (tt >= 0 && tt <= 1 && (!best || tt < best.t)) {
        const px = ox + dx * tt, pz = oz + dz * tt;
        if (px * px + pz * pz <= r * r) best = { t: tt, nx: 0, ny: dy < 0 ? 1 : -1, nz: 0 };
      }
    }
    return best;
  }
  // dorito: prisma convexo (Cyrus-Beck) no referencial local; crista ao longo de x, triângulo no plano y-z
  function rayTri(o, ax, ay, az, dx, dy, dz) {
    const px = toLx(o, ax, az), pz = toLz(o, ax, az), vx = o.rc * dx - o.rs * dz, vz = o.rs * dx + o.rc * dz, k = Math.hypot(o.hd, o.h);
    const P = [[1, 0, 0, o.hw], [-1, 0, 0, o.hw], [0, -1, 0, 0], [0, o.hd / k, o.h / k, o.h * o.hd / k], [0, o.hd / k, -o.h / k, o.h * o.hd / k]];
    let t0 = 0, t1 = 1, n = null;
    for (const p of P) {
      const num = p[3] - (p[0] * px + p[1] * ay + p[2] * pz), den = p[0] * vx + p[1] * dy + p[2] * vz;
      if (Math.abs(den) < 1e-12) { if (num < 0) return null; continue; }
      const t = num / den; if (den < 0) { if (t > t0) { t0 = t; n = p; } } else if (t < t1) t1 = t;
      if (t0 > t1) return null;
    }
    if (!n) return { t: 0, nx: 0, ny: 1, nz: 0 };
    return { t: t0, nx: o.rc * n[0] + o.rs * n[2], ny: n[1], nz: -o.rs * n[0] + o.rc * n[2] };
  }
  function obsHit(o, ax, ay, az, dx, dy, dz) {
    let h = null;
    if (o.t === 'tri') h = rayTri(o, ax, ay, az, dx, dy, dz);
    else if (o.rot) { h = rayBox(toLx(o, ax, az), ay, toLz(o, ax, az), o.rc * dx - o.rs * dz, dy, o.rs * dx + o.rc * dz, -o.hw, o.hw, o.y0 || 0, o.h, -o.hd, o.hd); if (h) { const nx = h.nx, nz = h.nz; h.nx = o.rc * nx + o.rs * nz; h.nz = -o.rs * nx + o.rc * nz; } }
    else if (o.t === 'box') h = rayBox(ax, ay, az, dx, dy, dz, o.x0, o.x1, o.y0 || 0, o.h, o.z0, o.z1);
    else h = rayCyl(ax, ay, az, dx, dy, dz, o.x, o.z, o.r, o.y0 || 0, o.h);
    return h;
  }
  function cast(ax, ay, az, bx, by, bz, targets, skip) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    let best = { t: 2, type: 'none' };
    const inside = rayBoxExit(ax, ay, az, dx, dy, dz);
    if (inside && inside.t < best.t) best = { t: inside.t, nx: inside.nx, ny: inside.ny, nz: inside.nz, type: 'arena' };
    // descarte exato e barato: obstáculo fora da caixa do segmento (ou todo abaixo dele) não pode ser atingido
    const mnx = Math.min(ax, bx), mxx = Math.max(ax, bx), mnz = Math.min(az, bz), mxz = Math.max(az, bz), mny = Math.min(ay, by);
    for (let i = 0; i < OBS.length; i++) {
      const o = OBS[i]; let h = null;
      if (o.t === 'cyl' ? (o.x + o.r < mnx || o.x - o.r > mxx || o.z + o.r < mnz || o.z - o.r > mxz) : (o.x1 < mnx || o.x0 > mxx || o.z1 < mnz || o.z0 > mxz)) continue;
      if (!o.y0 && o.h < mny) continue;
      h = obsHit(o, ax, ay, az, dx, dy, dz);
      if (h && h.t < best.t) best = { t: h.t, nx: h.nx, ny: h.ny, nz: h.nz, type: 'obs', obs: o };
    }
    if (targets) for (let i = 0; i < targets.length; i++) {
      const e = targets[i]; if (e === skip || !e.alive) continue;
      const h = rayCyl(ax, ay, az, dx, dy, dz, e.x, e.z, HIT_R, e.y, e.y + e.h);
      if (h && h.t < best.t) best = { t: h.t, nx: h.nx, ny: h.ny, nz: h.nz, type: 'entity', ent: e };
    }
    if (best.type === 'none') return null;
    best.x = ax + dx * best.t; best.y = ay + dy * best.t; best.z = az + dz * best.t;
    return best;
  }
  function rayBoxExit(ax, ay, az, dx, dy, dz) {
    let tmax = 2, nx = 0, ny = 0, nz = 0;
    const a = [ax, ay, az], d = [dx, dy, dz], lo = [-A.hx, 0, -A.hz], hi = [A.hx, A.H, A.hz];
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-9) continue;
      const t = d[i] > 0 ? (hi[i] - a[i]) / d[i] : (lo[i] - a[i]) / d[i];
      if (t < tmax) { tmax = t; nx = ny = nz = 0; const s = d[i] > 0 ? -1 : 1; if (i === 0) nx = s; else if (i === 1) ny = s; else nz = s; }
    }
    if (tmax > 1) return null;
    return { t: Math.max(0, tmax), nx, ny, nz };
  }
  // linha de visão livre? (mesmo resultado de !cast(...), mas para no primeiro bloqueio)
  function los(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    if (rayBoxExit(ax, ay, az, dx, dy, dz)) return false;
    const mnx = Math.min(ax, bx), mxx = Math.max(ax, bx), mnz = Math.min(az, bz), mxz = Math.max(az, bz), mny = Math.min(ay, by);
    for (let i = 0; i < OBS.length; i++) {
      const o = OBS[i];
      if (o.t === 'cyl' ? (o.x + o.r < mnx || o.x - o.r > mxx || o.z + o.r < mnz || o.z - o.r > mxz) : (o.x1 < mnx || o.x0 > mxx || o.z1 < mnz || o.z0 > mxz)) continue;
      if (!o.y0 && o.h < mny) continue;
      if (obsHit(o, ax, ay, az, dx, dy, dz)) return false;
    }
    return true;
  }
  /* nome acima do personagem: só aparece se o alvo estiver vivo, dentro de TAG_D metros do jogador e com a
     linha de visão da câmera livre até a cabeça ou o peito (raio contra estruturas e paredes do mapa).
     Devolve '' (mostrar) ou o motivo de esconder: 'dead' | 'far' | 'blocked'. */
  const TAG_D = 22;
  function tagSees(cx, cy, cz, e, hx, hy, hz, dist) {
    if (!e.alive) return 'dead';
    if (!(dist <= TAG_D)) return 'far';
    if (los(cx, cy, cz, hx, hy, hz) || los(cx, cy, cz, e.x, e.y + e.h * 0.55, e.z)) return '';
    return 'blocked';
  }

  /* ---------- tiro, projéteis e dano ---------- */
  function canFire(e) { return e.alive && e.fireCd <= 0 && e.reloadT <= 0 && e.ammo > 0; }
  function startReload(e) { const W = wpnOf(e); if (e.alive && e.reloadT <= 0 && e.ammo < W.mag) { e.reloadT = W.reload; e.reloadStart = true; } }
  function spreadDeg(e) {
    if (wpnOf(e).scope) { // sniper: na luneta (parado no chão) o tiro sai exatamente no centro; sem luneta é bem impreciso
      if (e.ads) return (e.onGround ? 0 : 1.2) + (e.dashT > 0 ? 0.8 : 0);
      let q = 2.2 + e.speedFrac * 1.4 + (e.onGround ? 0 : 1.6) + (e.dashT > 0 ? 1.0 : 0); if (e.crouch > 0.5) q *= 0.7; return q;
    }
    let s = 0.3 + e.speedFrac * 0.9 + e.bloom + (e.onGround ? 0 : 1.6) + (e.dashT > 0 ? 1.0 : 0);
    if (e.ads) s *= 0.5; if (e.crouch > 0.5) s *= 0.7; return s;
  }
  function fire(e, dir, rng) {
    const W = wpnOf(e); e.ammo--; e.fireCd = W.cd; e.shots++; e.bloom = Math.min(1.3, e.bloom + W.bloom);
    const sp = spreadDeg(e) * Math.PI / 180, ang = rng() * Math.PI * 2, rad = Math.sqrt(rng()) * sp;
    let ux = 0, uy = 1, uz = 0;
    let rx = dir.y * uz - dir.z * uy, ry = dir.z * ux - dir.x * uz, rz = dir.x * uy - dir.y * ux;
    let rl = Math.hypot(rx, ry, rz) || 1; rx /= rl; ry /= rl; rz /= rl;
    const tx = ry * dir.z - rz * dir.y, ty = rz * dir.x - rx * dir.z, tz = rx * dir.y - ry * dir.x;
    const ca = Math.cos(ang) * rad, sa = Math.sin(ang) * rad;
    let dx = dir.x + rx * ca + tx * sa, dy = dir.y + ry * ca + ty * sa, dz = dir.z + rz * ca + tz * sa;
    const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
    return { owner: e, x: 0, y: 0, z: 0, vx: dx * W.speed, vy: dy * W.speed, vz: dz * W.speed, life: W.life, g: W.g, ko: W.ko };
  }
  function stepBall(b, dt, targets) {
    const bg = b.g != null ? b.g : BALL_G, nx = b.x + b.vx * dt, ny = b.y + b.vy * dt - 0.5 * bg * dt * dt, nz = b.z + b.vz * dt;
    const h = cast(b.x, b.y, b.z, nx, ny, nz, targets, b.owner);
    b.vy -= bg * dt; b.life -= dt;
    if (h) { b.dead = true; return h; }
    b.x = nx; b.y = ny; b.z = nz;
    if (b.life <= 0) b.dead = true;
    return null;
  }
  // aplica dano de um acerto na entidade; cabeça causa mais. Bolinha de sniper (b.ko): um acerto confirmado elimina, sem sobra de HP
  function applyHit(ent, h, b) {
    const ko = !!(b && b.ko), head = (h.y - ent.y) > ent.h * 0.78, dmg = ko ? Math.max(ent.hp, 1) : head ? DMG_HEAD : DMG_BODY;
    ent.hp = Math.max(0, ent.hp - dmg);
    return { dmg, head, dead: ent.hp <= 0, ko };
  }

  /* ---------- navegação (grade + A*) ---------- */
  const CELL = 0.5; let NC = Math.round(A.hx * 2 / CELL), NR = Math.round(A.hz * 2 / CELL);
  let blocked = new Uint8Array(NC * NR);
  function buildGrid() {
    const infl = PR + 0.12;
    for (let r = 0; r < NR; r++) for (let c = 0; c < NC; c++) {
      const x = -A.hx + (c + 0.5) * CELL, z = -A.hz + (r + 0.5) * CELL;
      let b = x < -A.hx + PR + 0.02 || x > A.hx - PR - 0.02 || z < -A.hz + PR + 0.02 || z > A.hz - PR - 0.02;
      if (!b) for (let i = 0; i < OBS.length; i++) { const o = OBS[i]; if (o.h > 0.5 && !(o.y0 >= 1.9) && overlapXZ(o, x, z, infl)) { b = true; break; } }
      blocked[r * NC + c] = b ? 1 : 0;
    }
  }
  buildGrid();
  const toC = x => Math.max(0, Math.min(NC - 1, Math.floor((x + A.hx) / CELL)));
  const toR = z => Math.max(0, Math.min(NR - 1, Math.floor((z + A.hz) / CELL)));
  const cx = c => -A.hx + (c + 0.5) * CELL, cz = r => -A.hz + (r + 0.5) * CELL;
  function walkable(x, z) { return !blocked[toR(z) * NC + toC(x)]; }
  function nearestFree(c, r) {
    if (!blocked[r * NC + c]) return [c, r];
    for (let k = 1; k < 8; k++) for (let dr = -k; dr <= k; dr++) for (let dc = -k; dc <= k; dc++) {
      const cc = c + dc, rr = r + dr; if (cc < 0 || rr < 0 || cc >= NC || rr >= NR) continue;
      if (!blocked[rr * NC + cc]) return [cc, rr];
    }
    return [c, r];
  }
  function clearLine(x0, z0, x1, z1) {
    const d = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(d / 0.2);
    for (let i = 1; i < n; i++) { const t = i / n; if (!walkable(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)) return false; }
    return true;
  }
  let gS = new Float32Array(NC * NR), came = new Int32Array(NC * NR), closed = new Uint8Array(NC * NR);
  const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
  let hK = new Int32Array(1024), hF = new Float32Array(1024), hN = 0;
  function hPush(f, k) {
    if (hN >= hK.length) { const nk = new Int32Array(hK.length * 2), nf = new Float32Array(hK.length * 2); nk.set(hK); nf.set(hF); hK = nk; hF = nf; }
    let i = hN++; while (i > 0) { const p = (i - 1) >> 1; if (hF[p] <= f) break; hK[i] = hK[p]; hF[i] = hF[p]; i = p; } hK[i] = k; hF[i] = f;
  }
  function hPop() {
    const top = hK[0], k = hK[--hN], f = hF[hN]; let i = 0;
    while (true) { let c = 2 * i + 1; if (c >= hN) break; if (c + 1 < hN && hF[c + 1] < hF[c]) c++; if (hF[c] >= f) break; hK[i] = hK[c]; hF[i] = hF[c]; i = c; }
    if (hN > 0) { hK[i] = k; hF[i] = f; } return top;
  }
  function findPath(x0, z0, x1, z1) {
    let [sc, sr] = nearestFree(toC(x0), toR(z0)); let [ec, er] = nearestFree(toC(x1), toR(z1));
    gS.fill(1e9); came.fill(-1); closed.fill(0);
    const open = [], key = (c, r) => r * NC + c, s = key(sc, sr), eK = key(ec, er);
    const hf = (c, r) => Math.hypot(c - ec, r - er);
    // 1V1: lista aberta original (varredura linear). Mapa grande: heap binário (mesma busca, bem mais rápida)
    const heap = mapId === 'team'; hN = 0;
    const push = heap ? hPush : (f, k) => open.push([f, k]), size = heap ? () => hN : () => open.length;
    gS[s] = 0; push(hf(sc, sr), s);
    let found = false, guard = 0;
    while (size() && guard++ < 30000) {
      let k;
      if (heap) k = hPop();
      else { let bi = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i; const cur = open[bi]; open[bi] = open[open.length - 1]; open.pop(); k = cur[1]; }
      if (closed[k]) continue; closed[k] = 1;
      if (k === eK) { found = true; break; }
      const c = k % NC, r = (k / NC) | 0;
      for (const [dc, dr, cost] of DIRS) {
        const nc = c + dc, nr = r + dr; if (nc < 0 || nr < 0 || nc >= NC || nr >= NR) continue;
        const nk = key(nc, nr); if (blocked[nk] || closed[nk]) continue;
        if (dc && dr && (blocked[key(c + dc, r)] || blocked[key(c, r + dr)])) continue;
        const g = gS[k] + cost; if (g < gS[nk]) { gS[nk] = g; came[nk] = k; push(g + hf(nc, nr) * 1.05, nk); }
      }
    }
    if (!found) return null;
    const raw = []; for (let k = eK; k !== -1; k = came[k]) raw.push([cx(k % NC), cz((k / NC) | 0)]);
    raw.reverse();
    const out = []; let i = 0; out.push(raw[0]);
    while (i < raw.length - 1) {
      let j = raw.length - 1; while (j > i + 1 && !clearLine(raw[i][0], raw[i][1], raw[j][0], raw[j][1])) j--;
      out.push(raw[j]); i = j;
    }
    return out;
  }

  const COVER = [];
  function buildCover() {
    COVER.length = 0;
    OBS.forEach(o => {
      if (o.h < 1.2 || o.y0 >= 1.9) return;
      for (let k = 0; k < 10; k++) {
        const a = k / 10 * Math.PI * 2;
        const d = (o.t === 'cyl' ? o.r : Math.hypot(o.w / 2, o.d / 2)) + 0.75;
        const x = o.x + Math.cos(a) * d, z = o.z + Math.sin(a) * d;
        if (walkable(x, z)) COVER.push({ x, z });
      }
    });
  }
  buildCover();

  // troca o mapa em uso (1V1 'duel' ou 3V3 'team'): obstáculos, dimensões, spawns, grade de navegação e cobertura
  function setMap(id) {
    id = MAPS[id] ? id : 'duel'; if (id === mapId) return mapId;
    const M = MAPS[id]; mapId = id; A.hx = M.hx; A.hz = M.hz;
    OBS.length = 0; M.build(OBS); OBS.forEach(prep);
    const yaw = [-Math.PI / 2, Math.PI / 2];
    SPAWNS.length = 0; M.spawns.forEach((t, i) => SPAWNS.push(t.map(p => ({ x: p.x, z: p.z, yaw: yaw[i] }))));
    SPAWN[0] = SPAWNS[0][0]; SPAWN[1] = SPAWNS[1][0];
    NC = Math.round(A.hx * 2 / CELL); NR = Math.round(A.hz * 2 / CELL);
    blocked = new Uint8Array(NC * NR); gS = new Float32Array(NC * NR); came = new Int32Array(NC * NR); closed = new Uint8Array(NC * NR);
    buildGrid(); buildCover();
    api.NC = NC; api.NR = NR; api.blocked = blocked;
    return mapId;
  }

  /* ---------- 3V3: alvo por equipe e espaço entre personagens ---------- */
  // alvo de um robô: inimigo vivo visível mais próximo; sem ninguém à vista, o mais próximo. O alvo atual tem
  // preferência (evita trocar a cada instante).
  function pickTarget(e, enemies, cur) {
    let best = null, bs = 1e9;
    for (let i = 0; i < enemies.length; i++) {
      const t = enemies[i]; if (!t.alive) continue;
      const d = Math.hypot(t.x - e.x, t.z - e.z), v = los(e.x, e.y + e.eye, e.z, t.x, t.y + t.h * 0.8, t.z);
      const sc = d + (v ? 0 : 25) - (t === cur ? 4 : 0); if (sc < bs) { bs = sc; best = t; }
    }
    return best;
  }
  // personagens não atravessam uns aos outros (só no 3V3; no 1V1 nada muda)
  function separate(list) {
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j]; if (!a.alive || !b.alive || Math.abs(a.y - b.y) > 1.2) continue;
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), m = a.r + b.r;
      if (d >= m) continue; const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0, k = (m - d) / 2;
      a.x -= nx * k; a.z -= nz * k; b.x += nx * k; b.z += nz * k;
      for (const e of [a, b]) { e.x = Math.max(-A.hx + e.r, Math.min(A.hx - e.r, e.x)); e.z = Math.max(-A.hz + e.r, Math.min(A.hz - e.r, e.z)); for (let q = 0; q < OBS.length; q++) { const o = OBS[q]; if (o.h > e.y + STEP) pushOut(o, e); } }
    }
  }

  /* ---------- IA do robô ---------- */
  const DIFF = {
    easy:   { react: [0.55, 0.9], err: 5.5, turn: 150, burst: [1, 3], pause: [0.35, 0.7], lead: 0, peek: [1.8, 3.0], hide: [0.7, 1.4], strafe: 0.55, run: 0.85, dash: 0.1 },
    medium: { react: [0.28, 0.5], err: 3.0, turn: 260, burst: [2, 4], pause: [0.2, 0.45], lead: 0.6, peek: [2.4, 4.0], hide: [0.4, 1.0], strafe: 0.75, run: 1, dash: 0.35 },
    hard:   { react: [0.14, 0.26], err: 1.6, turn: 420, burst: [3, 6], pause: [0.1, 0.28], lead: 1, peek: [3.0, 5.0], hide: [0.3, 0.7], strafe: 0.95, run: 1, dash: 0.7 },
  };
  const rr = (rng, a) => a[0] + (a[1] - a[0]) * rng();
  function newBot(level) {
    return { d: DIFF[level] || DIFF.medium, mode: 'push', path: null, pi: 0, goal: null, replanT: 0, think: 0, seeT: 0, memT: 0, reactT: -1,
      burstLeft: 0, burstPause: 0, strafeDir: 1, strafeT: 0, peekT: 0, hideT: 0, errYaw: 0, errPitch: 0, errT: 0, last: null,
      stuckT: 0, sx: 0, sz: 0, crouchT: 0, wantCrouch: false, tRound: 0, lastAttack: null, dashWant: 0, dashRand: 2 };
  }
  // o jogo avisa quando o robô leva um acerto
  function botHurt(bot, e, p, rng) {
    bot.last = { x: p.x, z: p.z }; bot.memT = Math.max(bot.memT, 0.6); if (bot.reactT < 0 || bot.reactT > 0.08) bot.reactT = 0.08;
    if (rng() < 0.4 + bot.d.dash * 0.6) bot.dashWant = 1.2;
  }
  function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }
  function pickNode(bot, e, p, wantVisible, rng) {
    let best = null, bs = 1e9;
    const far = mapId === 'team' ? 26 : 1e9;
    for (let i = 0; i < COVER.length; i++) {
      const n = COVER[i];
      const dEnt = Math.hypot(n.x - e.x, n.z - e.z);
      const dP = Math.hypot(n.x - p.x, n.z - p.z);
      if (dEnt > far || (wantVisible && (dP < 5 || dP > 30))) continue; // testes baratos antes do raio
      const vis = los(n.x, 1.45, n.z, p.x, p.y + p.eye * 0.9, p.z) || los(n.x, 1.45, n.z, p.x, p.y + 0.5, p.z);
      if (vis !== wantVisible) continue;
      let s = dEnt + rng() * 7;
      if (!wantVisible) s += Math.max(0, 6 - dEnt) * 0.5;
      if (bot.lastAttack && Math.hypot(n.x - bot.lastAttack.x, n.z - bot.lastAttack.z) < 1.5) s += 5;
      if (s < bs) { bs = s; best = n; }
    }
    return best;
  }
  function setGoal(bot, e, n) {
    bot.goal = n; bot.path = n ? findPath(e.x, e.z, n.x, n.z) : null; bot.pi = 1; bot.replanT = 0.7;
  }
  function botThink(bot, e, p, dt, rng) {
    const c = { mx: 0, mz: 0, crouch: false, run: false, jump: false, ads: false, dash: false };
    const out = { c, fire: false, reload: false };
    if (!e.alive) return out;
    const d = bot.d, W = wpnOf(e); bot.tRound += dt;
    const eyeY = e.y + e.eye, tgtY = p.y + p.h * 0.62;
    const dx = p.x - e.x, dz = p.z - e.z, dist = Math.hypot(dx, dz);
    const sees = p.alive && los(e.x, eyeY, e.z, p.x, p.y + p.h * 0.8, p.z);
    if (sees) { bot.seeT += dt; bot.memT = 0.5; bot.last = { x: p.x, z: p.z }; if (bot.reactT < 0) bot.reactT = rr(rng, d.react) + W.react; } // sniper: tempo de entrar na luneta
    else { bot.memT -= dt; bot.seeT = 0; if (bot.memT <= 0) bot.reactT = -1; }
    if (bot.reactT >= 0 && sees) bot.reactT -= dt;
    const aggressive = bot.tRound > 22;

    bot.errT -= dt;
    if (bot.errT <= 0) {
      bot.errT = 0.22; const m = d.err * (0.6 + p.speedFrac * 0.9) * Math.PI / 180;
      bot.errYaw = (rng() - 0.5) * 2 * m; bot.errPitch = (rng() - 0.5) * 2 * m * 0.7;
    }

    if (sees && (bot.mode === 'push')) { bot.mode = 'peek'; bot.peekT = rr(rng, d.peek); bot.wantCrouch = rng() < 0.3; }
    if (bot.mode === 'peek') {
      bot.peekT -= dt * (e.hp < 45 ? 2.5 : 1);
      if (!sees && bot.memT <= 0) { bot.mode = 'push'; bot.goal = null; }
      else if ((bot.peekT <= 0 && !aggressive) || (e.ammo < W.mag / 5 && !aggressive)) { bot.mode = 'hide'; bot.hideT = rr(rng, d.hide) * (e.hp < 45 ? 1.8 : 1); bot.goal = null; bot.lastAttack = { x: e.x, z: e.z }; }
    }
    if (bot.mode === 'hide') {
      if (e.ammo < W.mag * 2 / 3) out.reload = true;
      if (bot.goal && Math.hypot(e.x - bot.goal.x, e.z - bot.goal.z) < 0.7) bot.hideT -= dt;
      else if (!bot.goal) { setGoal(bot, e, pickNode(bot, e, p, false, rng)); }
      if (bot.hideT <= 0 || (!bot.goal && bot.hideT < -1)) { bot.mode = 'push'; bot.goal = null; }
      bot.hideT -= bot.goal ? 0 : dt;
    }
    if (bot.mode === 'push') {
      bot.think -= dt;
      if (!bot.goal || bot.think <= 0) {
        bot.think = 2.2;
        const n = pickNode(bot, e, p, true, rng);
        if (n) setGoal(bot, e, n); else setGoal(bot, e, { x: p.x * 0.6, z: p.z * 0.6 });
      }
      if (bot.goal && Math.hypot(e.x - bot.goal.x, e.z - bot.goal.z) < 0.8) { bot.think = 0; }
    }

    let wantX = 0, wantZ = 0, haveMove = false;
    const followPath = () => {
      if (!bot.path) return false;
      bot.replanT -= dt;
      while (bot.pi < bot.path.length && Math.hypot(bot.path[bot.pi][0] - e.x, bot.path[bot.pi][1] - e.z) < 0.5) bot.pi++;
      if (bot.pi >= bot.path.length) return false;
      const t = bot.path[bot.pi]; const vx = t[0] - e.x, vz = t[1] - e.z, l = Math.hypot(vx, vz) || 1;
      wantX = vx / l; wantZ = vz / l; return true;
    };
    if (bot.mode === 'peek' && sees) {
      bot.strafeT -= dt; if (bot.strafeT <= 0) { bot.strafeT = 0.45 + rng() * 0.8; bot.strafeDir = rng() < 0.5 ? -1 : 1; }
      const nx = dx / (dist || 1), nz = dz / (dist || 1);
      const px = -nz * bot.strafeDir, pz = nx * bot.strafeDir;
      const toward = dist > 14 ? 0.7 : (dist < 6 ? -0.7 : (aggressive ? 0.5 : 0.1));
      wantX = (px * d.strafe + nx * toward); wantZ = (pz * d.strafe + nz * toward); haveMove = true;
      if (bot.wantCrouch) { c.crouch = true; wantX *= 0.2; wantZ *= 0.2; }
    } else {
      haveMove = followPath();
      if (!haveMove && bot.last && bot.mode === 'push') { const vx = bot.last.x - e.x, vz = bot.last.z - e.z, l = Math.hypot(vx, vz); if (l > 1) { wantX = vx / l * 0.7; wantZ = vz / l * 0.7; haveMove = true; } }
      if (bot.mode !== 'peek') c.run = d.run > 0.9 || dist > 10;
      if (bot.replanT <= 0 && bot.goal && bot.path) { setGoal(bot, e, bot.goal); }
    }
    const sy = Math.sin(e.yaw), cy = Math.cos(e.yaw);
    if (haveMove) { c.mx = wantX * cy - wantZ * sy; c.mz = -wantX * sy - wantZ * cy; }
    bot.stuckT += dt; if (bot.stuckT > 1.2) {
      if (haveMove && Math.hypot(e.x - bot.sx, e.z - bot.sz) < 0.3) { bot.goal = null; bot.think = 0; c.jump = true; bot.strafeDir *= -1; }
      bot.sx = e.x; bot.sz = e.z; bot.stuckT = 0;
    }
    // dash: esquiva ao levar tiro, variação ao atirar e avanço em campo aberto
    bot.dashRand -= dt; if (bot.dashWant > 0) bot.dashWant -= dt;
    if (haveMove && e.dashCd <= 0 && e.dashT <= 0) {
      if (bot.dashWant > 0 && sees) { c.dash = true; bot.dashWant = 0; }
      else if (bot.mode === 'peek' && sees && bot.dashRand <= 0 && rng() < d.dash * dt * 0.8) { c.dash = true; bot.dashRand = 2.5 + rng() * 3; }
      else if (bot.mode === 'push' && !sees && dist > 16 && bot.dashRand <= 0 && rng() < dt * 0.5) { c.dash = true; bot.dashRand = 3 + rng() * 3; }
    }

    let ty = 0, tp = 0, aimTarget = null;
    if (sees || bot.memT > 0) {
      const lead = d.lead * Math.min(0.3, dist / W.speed);
      aimTarget = { x: p.x + p.vx * lead, y: tgtY, z: p.z + p.vz * lead };
    }
    if (aimTarget) {
      const ax = aimTarget.x - e.x, ay = aimTarget.y - eyeY, az = aimTarget.z - e.z;
      ty = Math.atan2(-ax, -az) + bot.errYaw; tp = Math.atan2(ay, Math.hypot(ax, az)) + bot.errPitch;
    } else if (haveMove) { ty = Math.atan2(-wantX, -wantZ); tp = 0; }
    else { ty = e.yaw; tp = 0; }
    const maxT = d.turn * Math.PI / 180 * dt;
    const dyw = angDiff(ty, e.yaw); e.yaw += Math.max(-maxT, Math.min(maxT, dyw));
    const dpt = tp - e.pitch; e.pitch += Math.max(-maxT, Math.min(maxT, dpt));
    const aimErr = Math.hypot(angDiff(ty, e.yaw), tp - e.pitch);

    if (W.scope && sees && bot.reactT >= 0 && e.reloadT <= 0) c.ads = true; // sniper: mira pela luneta enquanto enquadra o alvo
    if (sees && bot.reactT <= 0 && aimErr < (W.scope ? 0.03 : 0.07) && e.ammo > 0) {
      bot.burstPause -= dt;
      if (bot.burstLeft <= 0 && bot.burstPause <= 0) { bot.burstLeft = Math.round(rr(rng, d.burst)); }
      if (bot.burstLeft > 0 && canFire(e)) { out.fire = true; bot.burstLeft--; if (bot.burstLeft <= 0) bot.burstPause = rr(rng, d.pause); }
    }
    if (e.ammo <= 0) out.reload = true;
    return out;
  }

  const api = { A, PR, OBS, MAP, PAL, SPAWN, SPAWNS, setMap, get mapId() { return mapId; }, PRONE_H, MAG, RELOAD_T, BALL_SPEED, WPN, wpnOf, setWeapon, HIT_R, STAND_H, HP_MAX, DASH_CD, DASH_T, WALK, RUN, newEntity, resetEntity, stepEntity, cast, los, tagSees, TAG_D, canFire, startReload, fire, stepBall,
    applyHit, findPath, walkable, COVER, newBot, botThink, botHurt, pickTarget, separate, spreadDeg, blocked, NC, NR, CELL };
  return api;
})();
if (typeof module !== 'undefined') module.exports = Core;
