// Lecture d'un flux SSE dans les tests du serveur (temps réel v2, présence) : événements gardés dans l'ordre d'arrivée.

/** Flux SSE lu en continu : { events: [{ event, id, data }], close(), wait(pred) }. */
export async function sse(url, headers = {}) {
  const ac = new AbortController();
  const events = [];
  const res = await fetch(url, { headers: { accept: 'text/event-stream', ...headers }, signal: ac.signal });
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let ended = false;
  (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const bloc = buf.slice(0, i); buf = buf.slice(i + 2);
          let event = 'message', id = null; const data = [];
          for (const l of bloc.split('\n')) {
            if (l.startsWith('event:')) event = l.slice(6).trim();
            else if (l.startsWith('id:')) id = Number(l.slice(3).trim());
            else if (l.startsWith('data:')) data.push(l.slice(5).trimStart());
          }
          if (!data.length) continue;
          let d = data.join('\n'); try { d = JSON.parse(d); } catch { /* */ }
          events.push({ event, id, data: d });
        }
      }
    } catch { /* coupé */ }
    ended = true;
  })();
  return {
    status: res.status, events,
    get ended() { return ended; },
    close: () => ac.abort(),
    /** Attend qu'un événement vérifie pred (2 s au plus) ; rend l'événement ou null. */
    async wait(pred, ms = 2000) {
      const t0 = Date.now();
      for (;;) {
        const e = events.find(pred);
        if (e || Date.now() - t0 > ms) return e || null;
        await new Promise((r) => setTimeout(r, 15));
      }
    },
    changes: () => events.filter((e) => e.event === 'change'),
  };
}
