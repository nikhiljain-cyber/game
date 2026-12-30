#!/usr/bin/env python3
"""Generate one Hunyuan3D model from a supplied character reference image."""

from pathlib import Path
import os
import shutil
import sys

from gradio_client import Client, utils

ROOT = Path(__file__).resolve().parents[1]


def _returned_files(value):
    if isinstance(value, (tuple, list)):
        for item in value:
            yield from _returned_files(item)
        return
    if isinstance(value, dict):
        path = value.get("path") or value.get("value")
        if path:
            yield Path(path)
        return
    path = getattr(value, "path", None)
    if path:
        yield Path(path)
        return
    if isinstance(value, str):
        candidate = Path(value)
        if candidate.is_file():
            yield candidate


def generate(name: str, prompt: str, image_path: Path) -> list[Path]:
    token = os.environ.get("HF_TOKEN")
    if not token:
        raise RuntimeError("HF_TOKEN is not available in this process.")
    if not image_path.is_file():
        raise FileNotFoundError(image_path)

    client = Client("tencent/Hunyuan3D-2", token=token, verbose=False)
    api = client.view_api(return_format="dict", print_info=False)
    endpoint = "/shape_generation"
    if endpoint not in api.get("named_endpoints", {}):
        raise RuntimeError(f"The Space API no longer exposes {endpoint}.")

    print(f"Submitting {name} image to Hunyuan3D", flush=True)
    result = client.predict(
        prompt,
        utils.handle_file(image_path),
        None, None, None, None,
        30, 5.0, 1234, 256, True, 8000, True,
        api_name=endpoint,
    )

    out_dir = ROOT / "raw"
    out_dir.mkdir(parents=True, exist_ok=True)
    outputs = []
    seen = set()
    for source in _returned_files(result):
        if not source.is_file() or source in seen:
            continue
        seen.add(source)
        suffix = source.suffix or ".bin"
        destination = out_dir / f"{name}_{len(outputs) + 1:02d}{suffix}"
        shutil.copy2(source, destination)
        outputs.append(destination)
        print(f"Saved {destination.relative_to(ROOT)} ({destination.stat().st_size} bytes)", flush=True)

    if not outputs:
        kinds = [type(item).__name__ for item in result] if isinstance(result, (tuple, list)) else [type(result).__name__]
        raise RuntimeError(f"Space returned no local files; output types were {kinds}")
    return outputs


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit("Usage: generateCharacterModels.py NAME IMAGE_PATH PROMPT")
    generate(sys.argv[1], sys.argv[3], Path(sys.argv[2]).expanduser().resolve())
