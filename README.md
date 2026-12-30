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

## Local environment packs

The game can use the downloaded Forest Camp, Fab low-poly forest, and Mountain assets from
`public/models/environment/local-assets/`. This directory is gitignored because the source
asset licenses do not allow redistributing the raw library files. If the files are missing,
the procedural world remains available.

The runtime uses the embedded-texture GLBs from the World Builder Forest Camp pack, normalized
GLBs generated from selected Fab/Mountain FBXs, the supplied mountain-pack GLB (its actual mesh
content is Bridge01), and the PSX Summer Camp / Suburban House free samples. The PSX props and
two animated characters are staged together in a remote clearing as a deliberate retro-memory
vignette; the Suburban House sample contains furniture and a character, but no building shell.
`tools/convert_local_environment_assets.py` converts an individual FBX/GLB to a bottom-centered
local GLB; keep generated output inside the ignored local-assets directory. Their credits appear
in the in-game Settings tab.
