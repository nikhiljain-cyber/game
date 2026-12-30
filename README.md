# PalCraft 3D

An open-world creature-collecting RPG prototype built with Three.js and Vite.

## Run locally

```sh
npm install
npm run dev
```

Vite prints the local preview URL when the server starts. To create a production build, run `npm run build`.

## Hero models

The game loads the player and rival from `public/models/luffy.glb` and `public/models/shanks.glb`.
The latest source GLBs and texture references are in `exports/`. After replacing those source
files, run `npm run adapt:heroes` to generate humanoid rigs and gameplay animation clips, then
repack the textures into the active public model files. Blender must be installed; set
`BLENDER_BIN` if it is not on PATH or in the standard macOS application location.

The generated clips include idle, walk, sprint, mining, chopping, melee, spear thrust, rifle fire,
reload, gathering, throwing, interaction, building, roll, jump, fall, glide, riding, hit, and faint.
