# Luffy and Shanks model handoff

The active game models are `public/models/luffy.glb` and `public/models/shanks.glb`. They are rebuilt from the supplied GLBs in `raw/` and use the color and costume references in `concepts/`.

For a direct model swap, replace the matching files in `public/models/` and reload the game. Files named `exports/luffy.glb` and `exports/shanks.glb` are not loaded by the running game.

The Blender pass gives each model a two-meter scale, smooth shading, UVs, tileable albedo/roughness/normal maps for the skin, hair, cloth, straw, trousers, and leather, plus reference-matched face details. The game loads Luffy for the player/Straw Hat slot and Shanks for the Red-Haired slot. Other character presets keep the Luffy sculpt and use their existing runtime tints and gear attachments.

The exported motion clips are `Idle`, `Walk`, `Run`, `Glide`, `Shoot`, and the character-specific `LuffyPunch` or `SwordSlash`. These are root-motion pose clips; the supplied meshes are not skeletal-rigged, so they do not yet have independent limb skinning.

## Rebuild

Run from the project root with Python that has Pillow and NumPy, then use the installed Blender app:

```sh
python3 scripts/prepareHeroTextureAtlases.py
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python scripts/textureCharacterGlbs.py
```

The scripts write packed PBR maps under `exports/textures/`, editable authoring scenes under `exports/`, previews under `work/model-previews/`, and the two game GLBs under `public/models/`.
