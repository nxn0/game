/* net.js — multiplayer seam (NOT active in this single-player build).

   Real co-op needs a server (e.g. a WebSocket relay that owns the authoritative monster).
   This file defines the interface the game would talk to so it can be added without
   rewriting gameplay code. Nothing here simulates other players.

   Planned message types (JSON over WebSocket):
     → join        { room, name }
     ← welcome     { playerId, seed, players[] }
     → state       { x, y, dir, flashlight, hidden, floorId }      (10 Hz)
     ← peers       { players: [{ id, x, y, dir, floorId, health, captured }] }
     ← monster     { x, y, floorId, state, targetPlayerId }          (server-authoritative)
     ← encounter   { questionId, question, targetPlayerIds[] }       (shared question)
     → answer      { questionId, answer }
     ← resolve     { questionId, results: { playerId: 'correct'|'wrong'|'skip' } }
     → revive      { playerId }                                       (rescue a captured teammate)
     ← world       { doors, items, flags }                            (shared progress)
*/
'use strict';
(function (S) {
  // Default: offline. Every method is a no-op so gameplay code can call it unconditionally.
  class OfflineSession {
    get connected() { return false; }
    get peers() { return []; }
    connect() { return Promise.resolve(false); }
    sendState() { }
    on() { }
    close() { }
  }

  // Transport skeleton for a future server. Not used by the game yet.
  class WebSocketSession {
    constructor(url) { this.url = url; this.handlers = {}; this.ws = null; this._peers = []; }
    get connected() { return !!this.ws && this.ws.readyState === 1; }
    get peers() { return this._peers; }
    connect(room, name) {
      return new Promise((resolve, reject) => {
        this.ws = new WebSocket(this.url);
        this.ws.onopen = () => { this.ws.send(JSON.stringify({ type: 'join', room, name })); resolve(true); };
        this.ws.onerror = () => reject(new Error('Could not reach the multiplayer server.'));
        this.ws.onmessage = (ev) => {
          let msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
          if (msg.type === 'peers') this._peers = msg.players || [];
          (this.handlers[msg.type] || []).forEach((h) => h(msg));
        };
      });
    }
    sendState(player, floorId) {
      if (!this.connected) return;
      this.ws.send(JSON.stringify({ type: 'state', x: player.x, y: player.y, dir: player.dir, flashlight: player.flashlight, hidden: player.hidden, floorId }));
    }
    on(type, fn) { (this.handlers[type] = this.handlers[type] || []).push(fn); }
    close() { if (this.ws) this.ws.close(); }
  }

  S.Net = { session: new OfflineSession(), OfflineSession, WebSocketSession };
})(window.SOD);
