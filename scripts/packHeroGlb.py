"""Repack an animated GLB and losslessly retain its mesh/animation buffers.

The supplied hero GLBs carry large RGB PNG atlases. This converts only those
opaque color atlases to high quality JPEG and rewrites bufferView offsets;
geometry, skin weights, clips, and material references are preserved.
"""

from pathlib import Path
import io
import json
import struct
import sys

from PIL import Image


def main():
    if len(sys.argv) != 3:
        raise SystemExit('Usage: python3 scripts/packHeroGlb.py input.glb output.glb')
    source, output = map(Path, sys.argv[1:])
    data = source.read_bytes()
    magic, version, total_length = struct.unpack_from('<4sII', data, 0)
    if magic != b'glTF' or version != 2 or total_length != len(data):
        raise ValueError(f'Invalid GLB 2 file: {source}')

    document, binary = None, b''
    cursor = 12
    while cursor < len(data):
        length, chunk_type = struct.unpack_from('<I4s', data, cursor)
        cursor += 8
        chunk = data[cursor:cursor + length]
        cursor += length
        if chunk_type == b'JSON':
            document = json.loads(chunk.rstrip(b' \0'))
        elif chunk_type == b'BIN\0':
            binary = chunk
    if document is None:
        raise ValueError(f'Missing JSON chunk in {source}')

    replacements = {}
    for image_spec in document.get('images', []):
        if 'bufferView' not in image_spec:
            continue
        view_index = image_spec['bufferView']
        view = document['bufferViews'][view_index]
        start = int(view.get('byteOffset', 0))
        encoded = binary[start:start + int(view['byteLength'])]
        image = Image.open(io.BytesIO(encoded))
        if 'A' in image.getbands() and image.getchannel('A').getextrema() != (255, 255):
            # Do not throw away meaningful alpha from a future custom asset.
            continue
        image = image.convert('RGB')
        stream = io.BytesIO()
        image.save(stream, format='JPEG', quality=91, subsampling=0, optimize=True)
        replacements[view_index] = stream.getvalue()
        image_spec['mimeType'] = 'image/jpeg'

    if not replacements:
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_bytes(data)
        print(f'Copied {source} -> {output} (no opaque atlas to convert)')
        return

    packed = bytearray()
    for index, view in enumerate(document.get('bufferViews', [])):
        while len(packed) % 4:
            packed.append(0)
        old_start = int(view.get('byteOffset', 0))
        old_length = int(view['byteLength'])
        payload = replacements.get(index, binary[old_start:old_start + old_length])
        view['byteOffset'] = len(packed)
        view['byteLength'] = len(payload)
        packed.extend(payload)
    while len(packed) % 4:
        packed.append(0)
    document['buffers'][0]['byteLength'] = len(packed)

    json_chunk = json.dumps(document, separators=(',', ':')).encode('utf-8')
    while len(json_chunk) % 4:
        json_chunk += b' '
    bin_chunk = bytes(packed)
    total = 12 + 8 + len(json_chunk) + 8 + len(bin_chunk)
    result = bytearray(struct.pack('<4sII', b'glTF', 2, total))
    result.extend(struct.pack('<I4s', len(json_chunk), b'JSON'))
    result.extend(json_chunk)
    result.extend(struct.pack('<I4s', len(bin_chunk), b'BIN\0'))
    result.extend(bin_chunk)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(result)
    print(f'Packed {source.name}: {source.stat().st_size:,} -> {output.stat().st_size:,} bytes')


if __name__ == '__main__':
    main()
