# PalCraft 3D — Authoritative Multiplayer Server Guide

Run the exact same `core/gameState.js` + `core/inputCommands.js` on a Node.js server:

1. `npm install ws`
2. Run a 20 Hz tick loop draining `InputCommandQueue`, calling `applyCommand()` + `stepSimulation()`, and broadcasting `state.serializeSnapshot(true)`.
3. Swap `new LocalTransport(getTerrainHeight)` for `new WebSocketTransport('ws://localhost:8080')` in `js/main.js`.