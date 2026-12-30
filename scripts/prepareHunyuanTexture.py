#!/usr/bin/env python3
"""Prepare the user supplied Luffy illustration as a clean projection atlas."""

from pathlib import Path
import cv2
import numpy as np
from PIL import Image
from scipy.ndimage import binary_fill_holes, distance_transform_edt

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "concepts" / "luffy_portrait_reference.png"
OUT = ROOT / "exports" / "textures"


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    image = np.asarray(Image.open(SOURCE).convert("RGBA"))
    rgb = image[:, :, :3]
    alpha = image[:, :, 3]
    mask = binary_fill_holes(alpha >= 32)

    # Extend the original painted edge colors outward instead of inpainting
    # broad background regions. This preserves dark eye/line pixels even where
    # segmentation made a tiny alpha hole inside the character.
    _, nearest = distance_transform_edt(~mask, return_indices=True)
    filled = rgb.copy()
    outside = ~mask
    filled[outside] = rgb[nearest[0][outside], nearest[1][outside]]
    # The mesh comes from the same front pose. A tiny edge expansion prevents
    # sub-pixel mismatches between the reconstructed silhouette and the image.
    expanded = cv2.dilate(mask.astype(np.uint8) * 255, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    smooth_alpha = cv2.GaussianBlur(expanded, (3, 3), 0.55)
    # The mask is used to assign complete polygons to either the projection or
    # their PBR palette material. Keep the color atlas opaque so a triangle
    # crossing the edge cannot punch a hole through the generated mesh.
    rgba = np.dstack((filled, np.full_like(smooth_alpha, 255)))
    albedo = Image.fromarray(rgba, "RGBA").resize((1024, 2048), Image.Resampling.LANCZOS)
    albedo_path = OUT / "luffy_reference_albedo.png"
    albedo.save(albedo_path, optimize=True)
    mask_path = OUT / "luffy_reference_projection_mask.png"
    Image.fromarray(smooth_alpha, "L").resize((1024, 2048), Image.Resampling.LANCZOS).save(mask_path, optimize=True)

    # A restrained roughness map keeps the hand-painted surface intact while
    # giving the broad material groups plausible real-time PBR response.
    base = np.asarray(albedo.convert("RGB"), dtype=np.int16)
    r, g, b = base[:, :, 0], base[:, :, 1], base[:, :, 2]
    rough = np.full(r.shape, 215, dtype=np.uint8)  # woven cloth / straw
    skin = (r > g * 1.12) & (g > b * 1.18) & (r > 115) & (g > 65)
    red_cloth = (r > 100) & (r > g * 1.35) & (r > b * 1.30)
    blue_cloth = (b > r * 1.18) & (b > g * 1.06)
    dark = (r < 70) & (g < 70) & (b < 80)
    rough[skin] = 168
    rough[red_cloth] = 224
    rough[blue_cloth] = 232
    rough[dark] = 198
    metal = (r > 145) & (g > 90) & (g < r * 0.88) & (b < 110)
    rough[metal] = 72
    rough[np.asarray(albedo.getchannel("A")) < 8] = 255
    rough_path = OUT / "luffy_reference_roughness.png"
    Image.fromarray(rough, "L").save(rough_path, optimize=True)
    print(f"Prepared {albedo_path}, {rough_path}, and {mask_path}")


if __name__ == "__main__":
    main()
