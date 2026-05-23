const { WebSocketServer } = require('ws');
const http = require('http');

const PORT = process.env.PORT || 3000;
const TICK_RATE = 1000 / 30; // 30 ticks/sec

const server = http.createServer((req, res) => {
  res.writeHead(200); res.end('Neon Depths Server Running');
});

const wss = new WebSocketServer({ server });

let players = {}; // id -> { id, x, y, angle, hull, ammo, color, name, bullets }
let nextId = 1;

const COLORS = ['#1de9d8','#ff6b6b','#ffd93d','#6bcb77','#a855f7','#f97316'];

function broadcast(data, excludeId) {
  const msg = JSON.stringify(data);
  for (const [id, p] of Object.entries(players)) {
    if (id === excludeId) continue;
    if (p.ws && p.ws.readyState === 1) p.ws.send(msg);
  }
}

function broadcastAll(data) {
  const msg = JSON.stringify(data);
  for (const p of Object.values(players)) {
    if (p.ws && p.ws.readyState === 1) p.ws.send(msg);
  }
}

wss.on('connection', ws => {
  const id = String(nextId++);
  const color = COLORS[(nextId - 2) % COLORS.length];

  players[id] = { id, x: 200, y: 300, angle: 0, hull: 100, ammo: 100, color, name: `Player ${id}`, bullets: [], ws };

  // Send this player their ID and all current players
  ws.send(JSON.stringify({
    type: 'init',
    id,
    color,
    players: Object.fromEntries(
      Object.entries(players).map(([pid, p]) => [pid, sanitize(p)])
    )
  }));

  // Tell others a new player joined
  broadcast({ type: 'join', player: sanitize(players[id]) }, id);

  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const p = players[id];
    if (!p) return;

    if (msg.type === 'state') {
      p.x = msg.x; p.y = msg.y; p.angle = msg.angle;
      p.hull = msg.hull; p.ammo = msg.ammo; p.depth = msg.depth; p.score = msg.score;
      broadcast({ type: 'state', id, x: p.x, y: p.y, angle: p.angle, hull: p.hull, ammo: p.ammo, depth: p.depth, score: p.score }, id);
    }

    if (msg.type === 'bullet') {
      // Broadcast bullet to all others so they can check collision
      broadcast({ type: 'bullet', ownerId: id, x: msg.x, y: msg.y, vx: msg.vx, vy: msg.vy }, id);
    }

    if (msg.type === 'hit') {
      // A player reports being hit by another player's bullet
      const target = players[msg.targetId];
      if (target && target.ws && target.ws.readyState === 1) {
        target.ws.send(JSON.stringify({ type: 'hit', fromId: id, damage: msg.damage }));
      }
    }

    if (msg.type === 'name') {
      p.name = String(msg.name).slice(0, 16);
      broadcastAll({ type: 'rename', id, name: p.name });
    }
  });

  ws.on('close', () => {
    delete players[id];
    broadcastAll({ type: 'leave', id });
  });
});

function sanitize(p) {
  return { id: p.id, x: p.x, y: p.y, angle: p.angle, hull: p.hull, ammo: p.ammo, color: p.color, name: p.name, score: p.score, depth: p.depth };
}

// Tick: broadcast all player states every 33ms
setInterval(() => {
  if (Object.keys(players).length === 0) return;
  broadcastAll({
    type: 'tick',
    players: Object.fromEntries(Object.entries(players).map(([id, p]) => [id, sanitize(p)]))
  });
}, TICK_RATE);

server.listen(PORT, () => console.log(`Neon Depths server on port ${PORT}`));
