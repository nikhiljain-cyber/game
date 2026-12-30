#!/usr/bin/env python3
"""Create small, tileable PBR texture sets from the supplied art palettes.

The painted concepts in ``concepts/`` guide these colors. The resulting maps
are real repeatable materials, so the game uses the supplied sculpt geometry
without projecting a mismatched 2D pose over it.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "exports" / "textures"
SIZE = 512

# Base colors sampled visually from the supplied Luffy/Shanks design sheets.
# RGB values are sRGB. Material response stays in the roughness/normal maps.
PALETTES = {
    "luffy": {
        "skin": ((210, 153, 116), 172, "skin"),
        "hair": ((28, 25, 24), 198, "hair"),
        "canvas": ((198, 157, 81), 218, "weave"),
        "fabric": ((184, 54, 47), 224, "weave"),
        "accent": ((229, 180, 57), 210, "weave"),
        "pants": ((53, 82, 139), 232, "denim"),
        "leather": ((102, 66, 42), 188, "leather"),
        "shirt": ((229, 177, 140), 172, "skin"),
    },
    "shanks": {
        "skin": ((210, 154, 124), 172, "skin"),
        "hair": ((166, 54, 42), 198, "hair"),
        "canvas": ((214, 206, 190), 224, "weave"),
        "fabric": ((21, 31, 51), 218, "weave"),
        "accent": ((87, 61, 59), 184, "leather"),
        "pants": ((119, 83, 64), 230, "weave"),
        "leather": ((93, 59, 39), 188, "leather"),
        "shirt": ((232, 227, 214), 224, "weave"),
    },
}


def material_maps(color, base_roughness: int, pattern: str, seed: int):
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    noise = rng.normal(0, 1.8, (SIZE, SIZE)).astype(np.float32)
    if pattern == "weave":
        warp = np.cos(2 * np.pi * x / 8.0)
        weft = np.cos(2 * np.pi * y / 8.0)
        height = 0.62 * warp + 0.62 * weft + noise * 0.035
        shade = 1.0 + 0.024 * warp + 0.020 * weft + noise * 0.0025
    elif pattern == "denim":
        warp = np.cos(2 * np.pi * (x + y * 0.18) / 10.0)
        weft = np.cos(2 * np.pi * (y - x * 0.12) / 10.0)
        height = 0.48 * warp + 0.48 * weft + noise * 0.05
        shade = 1.0 + 0.026 * warp + 0.019 * weft + noise * 0.0025
    elif pattern == "leather":
        warp = np.sin(x / 27.0 + np.sin(y / 48.0))
        weft = np.cos(y / 39.0 + np.sin(x / 61.0))
        height = 0.30 * warp + 0.28 * weft + noise * 0.07
        shade = 1.0 + 0.022 * warp + 0.018 * weft + noise * 0.0020
    elif pattern == "hair":
        warp = np.sin(x / 8.0 + np.sin(y / 26.0))
        weft = np.cos(x / 21.0 + y / 58.0)
        height = 0.32 * warp + 0.14 * weft + noise * 0.045
        shade = 1.0 + 0.024 * warp + 0.010 * weft + noise * 0.0020
    else:  # skin: fine pore-like breakup without visible painted speckles
        warp = np.sin(x / 13.0) * np.cos(y / 17.0)
        weft = np.sin((x + y) / 7.0)
        height = 0.12 * warp + 0.10 * weft + noise * 0.07
        shade = 1.0 + 0.009 * warp + 0.006 * weft + noise * 0.0014

    rgb = np.clip(np.asarray(color, dtype=np.float32)[None, None, :] * shade[:, :, None], 0, 255).astype(np.uint8)
    roughness = np.clip(base_roughness + noise * 1.4 + warp * 1.0, 0, 255).astype(np.uint8)
    dy, dx = np.gradient(height)
    strength = 34.0
    nx = np.clip(128.0 - dx * strength, 0, 255)
    ny = np.clip(128.0 + dy * strength, 0, 255)
    normal = np.dstack((nx, ny, np.full_like(nx, 255))).astype(np.uint8)
    return rgb, roughness, normal


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for hero, materials in PALETTES.items():
        seed = 731 if hero == "luffy" else 947
        for material, (color, roughness, pattern) in materials.items():
            rgb, rough_map, normal = material_maps(color, roughness, pattern, seed)
            Image.fromarray(rgb, "RGB").save(OUT / f"{hero}_{material}_albedo.png", optimize=True)
            Image.fromarray(rough_map, "L").save(OUT / f"{hero}_{material}_roughness.png", optimize=True)
            Image.fromarray(normal, "RGB").save(OUT / f"{hero}_{material}_normal.png", optimize=True)
            seed += 1
    print(f"Prepared tileable Luffy and Shanks PBR maps in {OUT}")


if __name__ == "__main__":
    main()
