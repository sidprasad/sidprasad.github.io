import { Chess } from './vendor/chess.js';

const api = 'https://lichess.org/api/';

function wait(ms, signal) {
  return new Promise(resolve => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
  });
}

// NDJSON records can be split across chunks. Blank lines are Lichess keepalives.
async function readRecords(path, signal, receive, idleTimeout) {
  const request = new AbortController();
  const cancel = () => request.abort();
  if (signal.aborted) cancel();
  signal.addEventListener('abort', cancel, { once: true });
  let timer;
  function arm(timeout) {
    clearTimeout(timer);
    timer = setTimeout(cancel, timeout);
  }
  try {
    arm(15000);
    const response = await fetch(api + path, {
      headers: { Accept: 'application/x-ndjson' }, signal: request.signal, cache: 'no-store',
    });
    if (!response.ok) {
      const error = new Error('Lichess returned ' + response.status);
      error.status = response.status;
      error.retryAfter = Number(response.headers.get('Retry-After')) || 0;
      throw error;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let rest = '';
    while (true) {
      arm(idleTimeout);
      const { value, done } = await reader.read();
      if (done) break;
      const lines = (rest + decoder.decode(value, { stream: true })).split('\n');
      rest = lines.pop();
      for (const line of lines) if (line.trim()) receive(JSON.parse(line));
    }
    rest += decoder.decode();
    if (rest.trim()) receive(JSON.parse(rest));
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
    cancel();
  }
}

export class BlitzRelay {
  constructor(handlers) {
    this.handlers = handlers;
    this.recent = [];
    this.cooldown = 0;
    this.pool = [];
    this.poolTime = 0;
  }

  next() {
    this.stop();
    this.connection = new AbortController();
    this.follow(this.connection.signal);
  }

  stop() {
    this.connection?.abort();
  }

  async pick(signal) {
    if (Date.now() - this.poolTime > 12000 || !this.pool.length) {
      const games = [];
      await readRecords('tv/blitz?nb=30', signal, game => {
        if (game.status === 'started' && game.speed === 'blitz' && game.variant === 'standard'
            && /^[A-Za-z0-9]{8}$/.test(game.id)) games.push(game);
      }, 15000);
      this.pool = games;
      this.poolTime = Date.now();
    }
    if (!this.pool.length) throw new Error('No blitz games in the TV pool');
    const fresh = this.pool.filter(game => !this.recent.includes(game.id));
    const candidates = fresh.length ? fresh : this.pool;
    const game = candidates[Math.floor(Math.random() * candidates.length)];
    this.pool = this.pool.filter(other => other.id !== game.id);
    this.recent = [...this.recent.slice(-5), game.id];
    const moves = game.moves?.trim();
    return { ...game, seenPly: -1, snapshotPly: moves ? moves.split(/\s+/).length : 0 };
  }

  async follow(signal) {
    let game = null;
    let failures = 0;
    while (!signal.aborted) {
      try {
        if (this.cooldown > Date.now()) {
          this.handlers.status('rate');
          await wait(this.cooldown - Date.now(), signal);
          if (signal.aborted) return;
        }
        if (!game) {
          this.handlers.status('finding');
          game = await this.pick(signal);
          if (signal.aborted) return;
          this.handlers.game(game);
        }
        this.handlers.status('joining');
        await this.stream(game, signal, () => { failures = 0; });
        if (signal.aborted) return;
        game = null;
        failures = 0;
        await wait(4200, signal);
      } catch (error) {
        if (signal.aborted) return;
        if (error.status === 429) {
          this.cooldown = Date.now() + Math.max(60, error.retryAfter) * 1000;
          continue;
        }
        failures++;
        if (error.status === 404 || failures >= 3) game = null;
        this.handlers.status('retry');
        await wait(Math.min(30000, 2200 * 2 ** Math.min(4, failures - 1)), signal);
      }
    }
  }

  async stream(game, signal, onProgress) {
    let engine = new Chess(), enginePly = 0;
    let initial = true, latest = null, settleTimer;
    let headerSeen = false, result = null;
    const deliver = (position, live) => {
      if (!position || signal.aborted || position.ply <= game.seenPly) return;
      game.seenPly = position.ply;
      this.handlers.position(position, live && position.ply > game.snapshotPly);
      onProgress();
    };
    const settle = () => {
      if (signal.aborted || !initial) return;
      initial = false;
      deliver(latest, false);
      this.handlers.status('live');
    };
    try {
      await readRecords('stream/game/' + game.id, signal, event => {
        if (event.id) {
          if (headerSeen) result = event;
          headerSeen = true;
          return;
        }
        if (!event.fen) return;
        const fields = event.fen.split(' ');
        const ply = 2 * (Number(fields[5]) - 1) + Number(fields[1] === 'b');
        let san = event.lm;
        if (event.lm && ply === enginePly + 1) {
          try {
            san = engine.move({
              from: event.lm.slice(0, 2), to: event.lm.slice(2, 4), promotion: event.lm[4],
            }).san;
          } catch { engine.load(event.fen); }
        } else {
          engine.load(event.fen);
        }
        enginePly = ply;
        latest = { ...event, ply, san, mover: fields[1] === 'b' ? 'white' : 'black' };
        if (initial) {
          // Joining or reconnecting streams the opening all at once. Display its
          // latest board silently, with the discovery snapshot as a second watermark.
          clearTimeout(settleTimer);
          settleTimer = setTimeout(settle, 240);
        } else {
          deliver(latest, true);
        }
      }, 95000);
      if (signal.aborted) return;
      if (!result) throw new Error('Game stream disconnected');
      settle();
      this.handlers.status('finished', result);
    } finally {
      clearTimeout(settleTimer);
    }
  }
}
