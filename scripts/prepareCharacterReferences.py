#!/usr/bin/env python3
"""Crop the two segmented reference illustrations into model-friendly portraits."""

from pathlib import Path
import json
import cv2
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
CONCEPTS = ROOT / "concepts"


def remove_small_alpha_islands(image: Image.Image, min_pixels: int = 800) -> Image.Image:
    """Remove disconnected segmentation flecks while retaining separated limbs."""
    rgba = np.asarray(image.convert("RGBA")).copy()
    foreground = (rgba[:, :, 3] >= 128).astype(np.uint8)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(foreground, 8)
    keep = np.zeros(count, dtype=bool)
    keep[0] = True  # Background stays transparent.
    for label in range(1, count):
        if stats[label, cv2.CC_STAT_AREA] >= min_pixels:
            keep[label] = True
    rgba[~keep[labels], 3] = 0
    return Image.fromarray(rgba, "RGBA")


def clip_to_hero_gate(image: Image.Image, points, min_component: int = 1800) -> Image.Image:
    """Remove ship/background fragments outside an artist-guided outer contour."""
    rgba = np.asarray(image.convert("RGBA")).copy()
    scale = 4
    gate = Image.new("L", (image.width * scale, image.height * scale), 0)
    draw = ImageDraw.Draw(gate)
    draw.polygon([(x * scale, y * scale) for x, y in points], fill=255)
    gate = gate.resize(image.size, Image.Resampling.LANCZOS)
    rgba[:, :, 3] = np.minimum(rgba[:, :, 3], np.asarray(gate))
    foreground = (rgba[:, :, 3] >= 96).astype(np.uint8)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(foreground, 8)
    valid = [label for label in range(1, count) if stats[label, cv2.CC_STAT_AREA] >= min_component]
    if valid:
        largest = max(valid, key=lambda label: stats[label, cv2.CC_STAT_AREA])
        rgba[labels != largest, 3] = 0
    return Image.fromarray(rgba, "RGBA")


def write_reference_bundle(name: str, image: Image.Image) -> None:
    rgba = np.asarray(image.convert("RGBA")).copy()
    original_mask = (rgba[:, :, 3] >= 128).astype(np.uint8)
    closed_mask = cv2.morphologyEx(
        original_mask,
        cv2.MORPH_CLOSE,
        cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11)),
    )
    newly_filled = (closed_mask > original_mask).astype(np.uint8)
    if newly_filled.any():
        rgba[:, :, :3] = cv2.inpaint(rgba[:, :, :3], newly_filled, 3, cv2.INPAINT_TELEA)
    rgba[:, :, 3] = closed_mask * 255
    image = remove_small_alpha_islands(Image.fromarray(rgba, "RGBA"), min_pixels=1500)
    reference_path = CONCEPTS / f"{name}_portrait_reference.png"
    image.save(reference_path)
    alpha = np.asarray(image.getchannel("A"))
    contours, _ = cv2.findContours(
        (alpha >= 128).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE
    )
    simplified = []
    for contour in contours:
        if cv2.contourArea(contour) < 1500:
            continue
        points = cv2.approxPolyDP(contour, 1.2, True).reshape(-1, 2)
        if len(points) >= 3:
            simplified.append(points.tolist())
    if not simplified:
        raise RuntimeError(f"No character contour found in {reference_path}")
    contour_path = CONCEPTS / f"{name}_contours.json"
    contour_path.write_text(json.dumps({"size": list(image.size), "contours": simplified}))

    background = Image.new("RGBA", (1024, 1024), (242, 242, 242, 255))
    target_height = 900
    target_width = round(image.width * target_height / image.height)
    scaled = image.resize((target_width, target_height), Image.Resampling.LANCZOS)
    background.alpha_composite(scaled, ((1024 - target_width) // 2, 62))
    input_path = CONCEPTS / f"{name}_model_input_clean.png"
    background.convert("RGB").save(input_path)
    print(f"Prepared {reference_path.name}, {contour_path.name}, {input_path.name}")


def portrait_from_cutout(name: str, cutout: Image.Image) -> Image.Image:
    alpha = cutout.getchannel("A")
    bbox = alpha.point(lambda value: 255 if value > 128 else 0).getbbox()
    if bbox is None:
        raise RuntimeError(f"No foreground in {name} cutout")
    x0, y0, x1, y1 = bbox
    pad = max(12, int(max(x1 - x0, y1 - y0) * 0.035))
    box = (
        max(0, x0 - pad), max(0, y0 - pad),
        min(cutout.width, x1 + pad), min(cutout.height, y1 + pad),
    )
    result = cutout.crop(box)
    target_height = 1536
    target_width = round(result.width * target_height / result.height)
    return result.resize((target_width, target_height), Image.Resampling.LANCZOS)


def portrait_from_source(name: str, source: Image.Image, cutout: Image.Image) -> Image.Image:
    alpha = cutout.getchannel("A")
    bbox = alpha.point(lambda value: 255 if value > 128 else 0).getbbox()
    if bbox is None:
        raise RuntimeError(f"No foreground in {name} cutout")
    x0, y0, x1, y1 = bbox
    pad = max(12, int(max(x1 - x0, y1 - y0) * 0.035))
    box = (
        max(0, x0 - pad), max(0, y0 - pad),
        min(source.width, x1 + pad), min(source.height, y1 + pad),
    )
    result = source.crop(box).convert("RGBA")
    result.putalpha(alpha.crop(box))
    target_height = 1536
    target_width = round(result.width * target_height / result.height)
    return result.resize((target_width, target_height), Image.Resampling.LANCZOS)


def prepare_luffy() -> None:
    original = Image.open(CONCEPTS / "luffy.png").convert("RGBA")
    cutout = Image.open(CONCEPTS / "luffy_cutout.png").convert("RGBA")
    alpha = cutout.getchannel("A")
    # Vision included a ship rail beside Luffy's second shin. Clear that patch,
    # then restore the shin and sandal directly from the user's reference.
    ImageDraw.Draw(alpha).rectangle((495, 480, 655, 735), fill=0)
    cutout.putalpha(alpha)
    scale = 4
    mask = Image.new("L", (original.width * scale, original.height * scale), 0)
    draw = ImageDraw.Draw(mask)
    # Restore the full right short cuff, shin, and sandal from the source art.
    # The segmentation mask otherwise mistakes the blue sea and deck rail behind
    # this leg for foreground, then leaves a gap between the cuff and shin.
    leg = [
        (510, 493), (548, 492), (554, 501), (556, 516), (558, 535),
        (560, 555), (562, 578), (564, 602), (567, 626), (572, 646),
        (578, 658), (574, 665), (560, 663), (551, 655), (546, 639),
        (542, 620), (538, 600), (533, 579), (527, 557), (521, 537),
        (515, 518),
    ]
    foot = [
        (545, 652), (557, 653), (570, 657), (584, 664), (600, 673),
        (614, 682), (617, 688), (612, 694), (601, 698), (584, 698),
        (568, 693), (556, 687), (547, 680), (542, 670),
    ]
    for polygon in (leg, foot):
        draw.polygon([(x * scale, y * scale) for x, y in polygon], fill=255)

    # Vision clipped dark linework inside the lowered fist. Restore its complete
    # outline from the supplied reference so the hand remains solid.
    fist = [
        (374, 367), (386, 361), (398, 366), (410, 375), (419, 386),
        (425, 399), (424, 413), (416, 425), (405, 432), (393, 430),
        (383, 423), (376, 412), (373, 396),
    ]
    draw.polygon([(x * scale, y * scale) for x, y in fist], fill=255)
    mask = mask.resize(original.size, Image.Resampling.LANCZOS)
    restored_leg = original.copy()
    restored_leg.putalpha(mask)
    cutout = Image.alpha_composite(cutout, restored_leg)
    # Keep the connected hero, remove detached Haki/ship fragments, and open the
    # two clear background gaps between the lowered arm/body and the legs.
    gate = [
        (488, 57), (532, 60), (560, 80), (588, 93), (617, 132),
        (632, 177), (629, 224), (612, 268), (596, 299), (600, 371),
        (619, 451), (635, 514), (624, 550), (600, 572), (615, 611),
        (624, 664), (618, 704), (599, 726), (578, 730), (558, 712),
        (548, 682), (540, 642), (531, 605), (516, 589), (498, 596),
        (484, 632), (469, 678), (452, 718), (431, 736), (405, 736),
        (382, 723), (371, 706), (380, 679), (397, 650), (407, 618),
        (414, 583), (412, 550), (398, 530), (379, 508), (366, 482),
        (366, 451), (374, 420), (383, 398), (373, 376), (370, 355),
        (379, 332), (393, 304), (402, 275), (408, 242), (406, 205),
        (408, 170), (412, 143), (428, 112), (451, 88), (475, 71),
    ]
    cutout = clip_to_hero_gate(cutout, gate, min_component=2000)
    cutout_alpha = cutout.getchannel("A")
    cutout_draw = ImageDraw.Draw(cutout_alpha)
    cutout_draw.polygon([(397, 396), (418, 404), (433, 429), (425, 454), (407, 447), (392, 428)], fill=0)
    cutout_draw.polygon([(482, 555), (517, 555), (520, 675), (505, 696), (486, 679)], fill=0)
    cutout.putalpha(cutout_alpha)
    cutout = remove_small_alpha_islands(cutout, min_pixels=2500)
    clean_source = original.copy()
    clean_source.putalpha(cutout.getchannel("A"))
    cutout = clean_source
    cutout.save(CONCEPTS / "luffy_cutout_manual.png")

    # Tight illustration bounds exclude the surrounding ship and Haki streaks.
    cropped = cutout.crop((337, 68, 685, 756))
    target_height = 1536
    cropped = cropped.resize(
        (round(cropped.width * target_height / cropped.height), target_height),
        Image.Resampling.LANCZOS,
    )
    # Remove the detached red-black Haki streak beside the sash from the model
    # silhouette. It remains available in the original reference image.
    cropped_alpha = cropped.getchannel("A")
    ImageDraw.Draw(cropped_alpha).polygon(
        [(665, 690), (777, 690), (777, 940), (652, 940)], fill=0
    )
    cropped.putalpha(cropped_alpha)
    cropped = remove_small_alpha_islands(cropped, min_pixels=2500)
    cropped.save(CONCEPTS / "luffy_portrait_manual.png")
    print(f"Saved {CONCEPTS / 'luffy_portrait_manual.png'} {cropped.size}")


def main() -> None:
    prepare_luffy()
    shanks_source = Image.open(CONCEPTS / "shanks.png").convert("RGBA")
    shanks_cutout = Image.open(CONCEPTS / "shanks_cutout.png").convert("RGBA")
    shanks_alpha = shanks_cutout.getchannel("A")
    leg_scale = 4
    leg_mask = Image.new(
        "L", (shanks_source.width * leg_scale, shanks_source.height * leg_scale), 0
    )
    leg_draw = ImageDraw.Draw(leg_mask)
    shanks_legs = [
        # Left shin and sandal under the left trouser cuff.
        [(594, 584), (631, 584), (633, 602), (630, 622), (627, 642),
         (624, 659), (626, 671), (635, 682), (641, 693), (640, 701),
         (632, 707), (618, 711), (599, 713), (583, 711), (573, 706),
         (570, 698), (573, 688), (582, 680), (588, 671), (590, 655),
         (590, 635), (590, 612)],
        # Right shin and sandal, clearly separated from the first leg.
        [(687, 584), (729, 584), (733, 605), (733, 628), (730, 648),
         (730, 664), (734, 676), (741, 687), (747, 696), (748, 703),
         (742, 709), (729, 714), (715, 715), (702, 713), (691, 708),
         (685, 701), (685, 693), (690, 682), (695, 674), (696, 661),
         (692, 644), (689, 622), (686, 603)],
    ]
    for polygon in shanks_legs:
        leg_draw.polygon([(x * leg_scale, y * leg_scale) for x, y in polygon], fill=255)
    # Restore both legs from the original illustration over the segmentation
    # mask, which sometimes merges the second shin into the dark cape.
    shanks_restore = shanks_source.copy()
    shanks_restore.putalpha(leg_mask.resize(shanks_source.size, Image.Resampling.LANCZOS))
    shanks_cutout = Image.alpha_composite(shanks_cutout, shanks_restore)
    shanks_gate = [
        (651, 57), (687, 58), (713, 72), (728, 103), (737, 131),
        (772, 144), (812, 155), (846, 177), (864, 208), (864, 244),
        (850, 288), (857, 339), (874, 403), (891, 478), (907, 549),
        (909, 591), (895, 625), (875, 653), (853, 662), (826, 643),
        (797, 622), (776, 614), (760, 628), (748, 654), (741, 682),
        (747, 704), (739, 722), (720, 734), (699, 732), (681, 718),
        (668, 692), (651, 670), (635, 665), (624, 683), (622, 708),
        (611, 727), (590, 733), (570, 725), (557, 710), (558, 691),
        (568, 664), (575, 639), (574, 611), (557, 584), (531, 562),
        (505, 531), (485, 490), (476, 451), (482, 410), (492, 367),
        (481, 326), (478, 286), (491, 248), (515, 217), (547, 190),
        (580, 170), (612, 147), (628, 117), (637, 84),
    ]
    shanks_cutout = clip_to_hero_gate(shanks_cutout, shanks_gate, min_component=1800)
    shanks_alpha = shanks_cutout.getchannel("A")
    shanks_draw = ImageDraw.Draw(shanks_alpha)
    # The space between the lower legs is open sea/deck, not a cape panel.
    shanks_draw.polygon([(632, 620), (686, 620), (690, 704), (680, 720), (638, 718), (628, 694)], fill=0)
    shanks_cutout.putalpha(shanks_alpha)
    shanks_rgba = np.asarray(shanks_cutout).copy()
    shanks_hsv = cv2.cvtColor(shanks_source.convert("RGB") and np.asarray(shanks_source)[:, :, :3], cv2.COLOR_RGB2HSV)
    red_lightning = ((shanks_hsv[:, :, 0] < 11) | (shanks_hsv[:, :, 0] > 169)) & (shanks_hsv[:, :, 1] > 115) & (shanks_hsv[:, :, 2] > 80)
    yy, xx = np.indices(red_lightning.shape)
    detached_haki = ((xx > 785) & (yy > 285) & (yy < 500)) | ((yy > 700) & ((xx < 560) | (xx > 780)))
    shanks_rgba[:, :, 3][red_lightning & detached_haki] = 0
    shanks_cutout = Image.fromarray(shanks_rgba, "RGBA")
    shanks = portrait_from_source("shanks", shanks_source, shanks_cutout)
    rgba = np.asarray(shanks).copy()
    hsv = cv2.cvtColor(rgba[:, :, :3], cv2.COLOR_RGB2HSV)
    red_effect = ((hsv[:, :, 0] < 12) | (hsv[:, :, 0] > 168)) & (hsv[:, :, 1] > 105) & (hsv[:, :, 2] > 60)
    yy, xx = np.indices(rgba.shape[:2])
    outside_cape_effects = ((xx < 190) & (yy > 1180)) | ((xx > 730) & (yy > 900) & (yy < 1190))
    rgba[:, :, 3][red_effect & outside_cape_effects] = 0
    shanks = remove_small_alpha_islands(Image.fromarray(rgba, "RGBA"), min_pixels=300)
    shanks.save(CONCEPTS / "shanks_portrait.png")
    print(f"Saved {CONCEPTS / 'shanks_portrait.png'} {shanks.size}")
    write_reference_bundle(
        "luffy", Image.open(CONCEPTS / "luffy_portrait_manual.png").convert("RGBA")
    )
    write_reference_bundle("shanks", shanks)


if __name__ == "__main__":
    main()
