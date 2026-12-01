'use strict';
/* =====================================================================================================
   PAINTSTRIKE — servidor do modo ONLINE 1V1
   - Node 18 ou mais novo, SEM dependências (não precisa de npm install).
   - Serve o jogo (pasta public/) e o WebSocket em /ws no mesmo endereço e porta.
   - Salas com código de 4 letras e "partida rápida".
   - O servidor é o juiz da partida: vida, eliminações, rodadas, placar, Morte Súbita e fim de partida.
     Cada jogador simula o próprio movimento; o servidor repassa posição/tiros para o oponente e
     confere cada acerto (tiro registrado antes, ponto do acerto perto do oponente, linha de visão
     pelo MESMO mapa do jogo, via b_core.js) antes de tirar vida.
   Rodar:  node server.js          (porta 8080, ou a variável PORT que a hospedagem definir)
   ===================================================================================================== */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const Core = require('./b_core.js'); // mesmas regras/mapa do jogo (cópia do arquivo do projeto)
Core.setMap('duel');

const PORT = +process.env.PORT || 8080, PUB = path.join(__dirname, 'public');
const PROTO = 1; // versão do protocolo: cliente e servidor precisam ser iguais
// tempos iguais aos do jogo (f_game.js): contagem 3,2 s · rodada 75 s · fim de rodada 2,7 s (empate 2,2 s) · cena da Morte Súbita 9,6 s · vence quem fizer 5
const RULE = { WIN: 5, ROUND: 75, CD: 3.2, END: 2.7, END_TIE: 2.2, SUDDEN: 9.6 };
const LOG = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

/* ---------------- arquivos do jogo ---------------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok ' + rooms.size + ' salas, ' + conns.size + ' conexões'); }
  const file = path.normalize(path.join(PUB, url === '/' ? 'index.html' : url));
  if (!file.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('não encontrado'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' }); res.end(data);
  });
});

/* ---------------- WebSocket (RFC 6455) mínimo, sem bibliotecas ---------------- */
const conns = new Set(); let NID = 0;
class Conn {
  constructor(sock) {
    this.sock = sock; this.id = ++NID; this.buf = Buffer.alloc(0); this.frag = null; this.alive = true; this.closed = false;
    this.room = null; this.side = -1; this.prof = null; this.msgN = 0; this.msgT = Date.now();
    sock.on('data', d => this.onData(d)); sock.on('close', () => this.onClose()); sock.on('error', () => { });
    conns.add(this);
  }
  onData(d) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    if (this.buf.length > 1 << 20) return this.close(1009);
    for (; ;) {
      if (this.buf.length < 2) return;
      const b0 = this.buf[0], b1 = this.buf[1], fin = b0 & 0x80, op = b0 & 0x0f; let len = b1 & 0x7f, off = 2;
      if (len === 126) { if (this.buf.length < 4) return; len = this.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (this.buf.length < 10) return; if (this.buf.readUInt32BE(2)) return this.close(1009); len = this.buf.readUInt32BE(6); off = 10; }
      if (len > 65536) return this.close(1009);
      if (!(b1 & 0x80)) return this.close(1002); // navegador sempre mascara
      if (this.buf.length < off + 4 + len) return;
      const mask = this.buf.subarray(off, off + 4), data = Buffer.from(this.buf.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < len; i++) data[i] ^= mask[i & 3];
      this.buf = this.buf.subarray(off + 4 + len);
      if (op === 8) return this.close(1000);
      if (op === 9) { this.frame(10, data); continue; }
      if (op === 10) { this.alive = true; continue; }
      if (op === 1 || op === 2) this.frag = [];
      else if (op !== 0 || !this.frag) continue;
      this.frag.push(data); if (!fin) continue;
      const txt = Buffer.concat(this.frag).toString('utf8'); this.frag = null;
      this.alive = true; this.onText(txt);
    }
  }
  frame(op, data) {
    if (this.closed || this.sock.destroyed) return;
    const n = data.length; let h;
    if (n < 126) h = Buffer.from([0x80 | op, n]);
    else if (n < 65536) { h = Buffer.alloc(4); h[0] = 0x80 | op; h[1] = 126; h.writeUInt16BE(n, 2); }
    else { h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 127; h.writeUInt32BE(0, 2); h.writeUInt32BE(n, 6); }
    this.sock.write(Buffer.concat([h, data]));
  }
  send(o) { this.frame(1, Buffer.from(JSON.stringify(o))); }
  close(code) {
    if (this.closed) return; try { const b = Buffer.alloc(2); b.writeUInt16BE(code || 1000); this.frame(8, b); } catch (e) { }
    this.closed = true; try { this.sock.end(); } catch (e) { } setTimeout(() => this.sock.destroy(), 1000);
  }
  onText(txt) {
    // limite simples contra inundação: até 90 mensagens por segundo (o jogo manda ~25)
    const now = Date.now(); if (now - this.msgT > 1000) { this.msgT = now; this.msgN = 0; }
    if (++this.msgN > 90) { if (this.msgN > 300) this.close(1008); return; }
    let m; try { m = JSON.parse(txt); } catch (e) { return; }
    if (!m || typeof m.t !== 'string') return;
    try { handle(this, m); } catch (e) { LOG('erro na mensagem', m.t, e.message); }
  }
  onClose() { if (!conns.has(this)) return; conns.delete(this); this.closed = true; leaveRoom(this, 'saiu'); }
}
server.on('upgrade', (req, sock) => {
  const url = (req.url || '').split('?')[0], key = req.headers['sec-websocket-key'];
  if (url !== '/ws' || !key || String(req.headers.upgrade).toLowerCase() !== 'websocket') { sock.destroy(); return; }
  const acc = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acc + '\r\n\r\n');
  sock.setNoDelay(true); sock.setTimeout(0);
  const c = new Conn(sock); c.send({ t: 'hi', id: c.id, v: PROTO });
});
// keepalive: ping a cada 25 s; quem não responder em 2 pings cai (hospedagens fecham conexões paradas)
setInterval(() => { for (const c of conns) { if (!c.alive) { c.sock.destroy(); continue; } c.alive = false; c.frame(9, Buffer.alloc(0)); } }, 25000);

/* ---------------- salas ---------------- */
const rooms = new Map(), ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => { for (; ;) { let s = ''; for (let i = 0; i < 4; i++) s += ABC[(Math.random() * ABC.length) | 0]; if (!rooms.has(s)) return s; } };
const num = (v, lo, hi) => { v = +v; return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0; };
const cleanName = s => String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 16) || 'Jogador';
const cleanId = s => String(s || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 24);
// campos do estado do jogador que o servidor aceita e repassa (todos números, limitados ao tamanho da arena)
const ST = { x: [-40, 40], y: [-2, 12], z: [-30, 30], yaw: [-1e4, 1e4], pitch: [-1.6, 1.6], vx: [-30, 30], vy: [-30, 30], vz: [-30, 30], og: [0, 1], cr: [0, 1], pr: [0, 1], h: [.3, 2.2], eye: [.2, 2], dt: [0, 1], dvx: [-30, 30], dvz: [-30, 30], sl: [0, 1], rl: [0, 5], am: [0, 99], sf: [0, 2], ru: [0, 1] };

class Room {
  constructor(code, quick) { this.code = code; this.quick = quick; this.p = [null, null]; this.state = 'wait'; this.score = [0, 0]; this.n = 1; this.sd = false; this.timers = []; this.again = [false, false]; this.born = Date.now(); }
  other(c) { return this.p[1 - c.side]; }
  send(side, o) { const c = this.p[side]; if (c) c.send(o); }
  all(o) { this.send(0, o); this.send(1, o); }
  later(ms, f) { this.timers.push(setTimeout(f, ms)); }
  clear() { this.timers.forEach(clearTimeout); this.timers = []; }
  startMatch() {
    this.score = [0, 0]; this.n = 1; this.sd = false; this.again = [false, false];
    for (const s of [0, 1]) { const o = this.p[1 - s]; this.send(s, { t: 'start', side: s, code: this.code, opp: o.prof, rules: RULE }); }
    LOG('partida', this.code, this.p[0].prof.name, 'x', this.p[1].prof.name);
    this.round(false);
  }
  round(sudden) {
    this.clear(); this.state = 'cd';
    for (const c of this.p) Object.assign(c, { hp: Core.HP_MAX, live: true, tok: 0, lastShot: 0, st: null });
    const cd = RULE.CD + (sudden ? RULE.SUDDEN : 0);
    this.all({ t: 'round', n: this.n, sudden, cd, score: this.score });
    this.later(cd * 1000, () => {
      this.state = 'live';
      this.later(RULE.ROUND * 1000, () => this.roundEnd(-1));
    });
  }
  roundEnd(w) {
    if (this.state !== 'live') return; this.clear(); this.state = 'end';
    if (w >= 0) this.score[w]++;
    this.all({ t: 'rend', winner: w, score: this.score });
    this.later((w >= 0 ? RULE.END : RULE.END_TIE) * 1000, () => {
      const [a, b] = this.score;
      if (a >= RULE.WIN || b >= RULE.WIN) return this.matchEnd(a >= RULE.WIN ? 0 : 1, false);
      if (w >= 0) this.n++;
      if (a === RULE.WIN - 1 && b === RULE.WIN - 1 && !this.sd) { this.sd = true; this.round(true); } else this.round(false);
    });
  }
  matchEnd(w, wo) { this.clear(); this.state = 'over'; this.again = [false, false]; this.all({ t: 'mend', winner: w, score: this.score, wo: !!wo }); LOG('fim', this.code, this.score.join('x'), wo ? '(W.O.)' : ''); }
  // tiro: guarda uma "ficha" (cada acerto precisa de um tiro antes) e repassa para o oponente desenhar a bolinha
  shot(c, m) {
    if (this.state !== 'live' || !c.live) return; const now = Date.now();
    if (now - c.lastShot < 80) return; c.lastShot = now; // cadência do marcador é 0,11 s; tolerância para a rede
    const b = m.b || {}, o = {}; for (const k of ['x', 'y', 'z']) o[k] = num(b[k], -60, 60); for (const k of ['vx', 'vy', 'vz']) o[k] = num(b[k], -200, 200);
    c.tok = Math.min(40, c.tok + 1); const op = this.other(c); if (op) op.send({ t: 'shot', b: o });
  }
  // acerto informado por quem atirou: confere e aplica com a mesma regra de dano do jogo (corpo 20, cabeça 45)
  hit(c, m) {
    const v = this.other(c); if (this.state !== 'live' || !v || !c.live || !v.live || c.tok <= 0) return;
    const s = v.st, a = c.st; if (!s || !a) return;
    const hx = +m.x, hy = +m.y, hz = +m.z; if (![hx, hy, hz].every(Number.isFinite)) return;
    c.tok--;
    if (Math.hypot(hx - s.x, hz - s.z) > 2.4 || hy < s.y - .6 || hy > s.y + s.h + .7) return this.reject(c, 'longe');
    const ex = a.x, ey = a.y + a.eye, ez = a.z;
    if (!Core.los(ex, ey, ez, hx, hy, hz) && !Core.los(ex, ey, ez, s.x, s.y + s.h * .6, s.z)) return this.reject(c, 'parede');
    const ent = { hp: v.hp, y: s.y, h: s.h }, r = Core.applyHit(ent, { y: hy }, null); v.hp = ent.hp;
    this.all({ t: 'dmg', to: v.side, hp: v.hp, head: r.head, dmg: r.dmg });
    if (r.dead) { v.live = false; this.all({ t: 'elim', victim: v.side, killer: c.side, head: r.head }); this.roundEnd(c.side); }
  }
  reject(c, why) { c.rej = (c.rej || 0) + 1; if (c.rej % 10 === 1) LOG('acerto recusado', this.code, c.prof && c.prof.name, why); }
}
function leaveRoom(c, why) {
  const r = c.room; if (!r) return; c.room = null;
  const o = r.other(c); r.p[c.side] = null;
  if (o) {
    if (r.state === 'cd' || r.state === 'live' || r.state === 'end') { r.matchEnd(o.side, true); }
    o.send({ t: 'left', why }); o.room = null;
  }
  r.clear(); rooms.delete(r.code); LOG('sala fechada', r.code, why);
}
function enter(c, r) {
  const s = r.p[0] ? 1 : 0; r.p[s] = c; c.room = r; c.side = s;
  if (r.p[0] && r.p[1]) r.startMatch(); else c.send({ t: 'room', code: r.code, side: s, quick: r.quick });
}
// salas esperando há mais de 15 min sem oponente são fechadas
setInterval(() => { const t = Date.now(); for (const r of rooms.values()) if (r.state === 'wait' && t - r.born > 15 * 60e3) { const c = r.p[0] || r.p[1]; if (c) { c.send({ t: 'err', e: 'expired' }); leaveRoom(c, 'expirou'); } else rooms.delete(r.code); } }, 60e3);

/* ---------------- mensagens ---------------- */
function handle(c, m) {
  const r = c.room;
  switch (m.t) {
    case 'hello':
      if (+m.v !== PROTO) return c.send({ t: 'err', e: 'version', v: PROTO });
      c.prof = { name: cleanName(m.name), color: num(m.color, 0, 5) | 0, skin: { c: cleanId(m.skin && m.skin.c), w: cleanId(m.skin && m.skin.w) } };
      return c.send({ t: 'ok' });
    case 'create': case 'quick': case 'join': {
      if (!c.prof) return c.send({ t: 'err', e: 'hello' });
      if (r) leaveRoom(c, 'trocou de sala');
      if (m.t === 'join') {
        const x = rooms.get(String(m.code || '').toUpperCase().trim());
        if (!x) return c.send({ t: 'err', e: 'noroom' });
        if (x.p[0] && x.p[1]) return c.send({ t: 'err', e: 'full' });
        return enter(c, x);
      }
      if (m.t === 'quick') for (const x of rooms.values()) if (x.quick && x.state === 'wait' && (!x.p[0] || !x.p[1])) return enter(c, x);
      const x = new Room(newCode(), m.t === 'quick'); rooms.set(x.code, x); LOG('sala criada', x.code, x.quick ? '(rápida)' : '');
      return enter(c, x);
    }
    case 'leave': return leaveRoom(c, 'saiu');
    case 'st': {
      if (!r || r.state === 'wait') return; const s = m.s || {}, o = {};
      for (const k in ST) o[k] = num(s[k], ST[k][0], ST[k][1]);
      c.st = o; const op = r.other(c); if (op) op.send({ t: 'st', s: o });
      return;
    }
    case 'shot': return r && r.shot(c, m);
    case 'hit': return r && r.hit(c, m);
    case 'emote': { if (!r) return; const op = r.other(c); if (op) op.send({ t: 'emote', id: cleanId(m.id) }); return; }
    case 'again': {
      if (!r || r.state !== 'over') return; r.again[c.side] = true; const op = r.other(c);
      if (!op) return c.send({ t: 'left', why: 'saiu' });
      if (r.again[0] && r.again[1]) r.startMatch(); else op.send({ t: 'again' });
      return;
    }
    case 'ping': return c.send({ t: 'pong', c: m.c, s: Date.now() });
  }
}

server.listen(PORT, () => LOG('PAINTSTRIKE online na porta ' + PORT + '  →  abra http://localhost:' + PORT));
module.exports = { server, rooms, RULE, PROTO };
