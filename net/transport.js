import { GameState } from '../core/gameState.js';
import { InputCommandQueue, applyCommand, stepSimulation } from '../core/inputCommands.js';

export class SnapshotInterpolator {
  constructor(interpDelayMs = 90) {
    this.delayMs = interpDelayMs;
    this.buffer = [];
  }
  push(snap) {
    this.buffer.push({ recvTime: performance.now(), snap });
    if (this.buffer.length > 16) this.buffer.shift();
  }
  sampleInterpolatedPos(entityId, bucket = 'players') {
    if (this.buffer.length < 2) return null;
    const renderTime = performance.now() - this.delayMs;
    for (let i = this.buffer.length - 1; i >= 1; i--) {
      const a = this.buffer[i - 1], b = this.buffer[i];
      if (renderTime >= a.recvTime && renderTime <= b.recvTime) {
        const ra = a.snap.updated?.[bucket]?.[entityId] || a.snap[bucket]?.[entityId];
        const rb = b.snap.updated?.[bucket]?.[entityId] || b.snap[bucket]?.[entityId];
        if (!ra || !rb) return null;
        const t = (renderTime - a.recvTime) / Math.max(1, b.recvTime - a.recvTime);
        return {
          x: ra.pos.x + (rb.pos.x - ra.pos.x) * t,
          y: ra.pos.y + (rb.pos.y - ra.pos.y) * t,
          z: ra.pos.z + (rb.pos.z - ra.pos.z) * t
        };
      }
    }
    return null;
  }
}

export class LocalTransport {
  constructor(getTerrainHeight) {
    this.kind = 'local';
    this.state = new GameState();
    this.inputQueue = new InputCommandQueue();
    this.getTerrainHeight = getTerrainHeight;
    this.localPlayer = this.state.createPlayer('player_1', 0, getTerrainHeight(0, 6), 6);
    this.localPlayerId = this.localPlayer.id;
    this.latencyMs = 0;
    this.onSnapshot = () => {};
  }
  connect() {
    this.onSnapshot(this.state.serializeSnapshot(false));
    return Promise.resolve({ playerId: this.localPlayerId });
  }
  sendCommand(type, payload = {}) {
    this.inputQueue.enqueue(this.localPlayerId, type, payload);
  }
  tick(dt) {
    for (const cmd of this.inputQueue.drain()) {
      applyCommand(this.state, cmd.playerId, cmd, dt, this.getTerrainHeight);
    }
    stepSimulation(this.state, dt, this.getTerrainHeight);
    const delta = this.state.serializeSnapshot(true);
    this.state.clearDirtyFlags();
    this.onSnapshot(delta);
    return this.state;
  }
  disconnect() {}
}

export class WebSocketTransport {
  constructor(url = 'ws://localhost:8080') {
    this.kind = 'websocket';
    this.url = url;
    this.ws = null;
    this.state = new GameState();
    this.localPlayerId = null;
    this.interpolator = new SnapshotInterpolator(90);
    this.latencyMs = 0;
    this._pingTimer = null;
    this._reconnectAttempts = 0;
    this.onSnapshot = () => {};
    this.onStatusChange = () => {};
  }
  connect() {
    return new Promise((resolve, reject) => {
      try { this.ws = new WebSocket(this.url); } catch (err) { reject(err); return; }
      this.ws.onopen = () => {
        this._reconnectAttempts = 0;
        this.onStatusChange('connected');
        this._startHeartbeat();
      };
      this.ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'WELCOME') {
          this.localPlayerId = msg.playerId;
          this.state.applySnapshot(msg.snapshot);
          this.onSnapshot(msg.snapshot);
          resolve({ playerId: this.localPlayerId });
        } else if (msg.type === 'SNAPSHOT') {
          this.state.applySnapshot(msg.snapshot);
          this.interpolator.push(msg.snapshot);
          this.onSnapshot(msg.snapshot);
        } else if (msg.type === 'PONG') {
          this.latencyMs = Math.round(performance.now() - msg.sentAt);
        }
      };
      this.ws.onclose = () => {
        this._stopHeartbeat();
        this.onStatusChange('disconnected');
        this._scheduleReconnect();
      };
      this.ws.onerror = () => this.onStatusChange('error');
    });
  }
  sendCommand(type, payload = {}) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'CMD', cmd: { type, payload }, clientTime: Date.now() }));
    }
  }
  tick() { return this.state; }
  _startHeartbeat() {
    this._stopHeartbeat();
    this._pingTimer = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'PING', sentAt: performance.now() }));
      }
    }, 2000);
  }
  _stopHeartbeat() {
    if (this._pingTimer) { clearInterval(this._pingTimer); this._pingTimer = null; }
  }
  _scheduleReconnect() {
    const delay = Math.min(10000, 1000 * Math.pow(2, this._reconnectAttempts++));
    setTimeout(() => { if (this.ws?.readyState === WebSocket.CLOSED) this.connect().catch(() => {}); }, delay);
  }
  disconnect() { this._stopHeartbeat(); this.ws?.close(); }
}