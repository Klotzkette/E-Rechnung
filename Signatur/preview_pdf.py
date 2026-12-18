# SPDX-License-Identifier: MIT OR Apache-2.0
"""Einzelne Seite in einem kurzlebigen PDFium-Prozess als RGB-PNG zeichnen."""
from pathlib import Path
import struct
import subprocess
import sys
import zlib


def render(pdf, index):
    if not isinstance(index, int) or not 0 <= index < 1000:
        raise ValueError
    exe = [sys.executable, "-I", "-B", str(Path(__file__).resolve()), str(index)]
    process = subprocess.run(exe, input=pdf, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                             timeout=19, check=True, shell=False)
    data = process.stdout
    if not data.startswith(b"\x89PNG\r\n\x1a\n") or len(data) > 10 * 1024 * 1024:
        raise ValueError
    return data


def _png(page):
    import pypdfium2 as lib
    width, height = page.get_size()
    if not 0 < min(width, height) or not 0 < max(width, height) <= 144000:
        raise ValueError
    bmp = page.render(scale=min(1440 / width, 2048 / height), rev_byteorder=True,
                      force_bitmap_format=lib.raw.FPDFBitmap_BGR, draw_annots=True)
    try:
        w, h = bmp.width, bmp.height
        if not (0 < w <= 1441 and 0 < h <= 2049 and bmp.n_channels == 3):
            raise ValueError
        raw = bytes(bmp.buffer)
        pixels = b''.join(b'\0' + raw[y*bmp.stride:y*bmp.stride+3*w] for y in range(h))
    finally:
        bmp.close()

    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag+data))

    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(pixels, 4)) + chunk(b'IEND', b''))


def main():
    if sys.platform.startswith("linux"):
        import resource
        resource.setrlimit(resource.RLIMIT_AS, (1024**3, 1024**3))
        resource.setrlimit(resource.RLIMIT_CPU, (15, 15))
    import pypdfium2 as library
    data = sys.stdin.buffer.read(32*1024*1024+1)
    if not data.startswith(b'%PDF-') or len(data) > 32*1024*1024:
        raise ValueError
    with library.PdfDocument(data) as document:
        document.init_forms()
        p = document[int(sys.argv[1])]
        try:
            sys.stdout.buffer.write(_png(p))
        finally:
            p.close()


if __name__ == '__main__':
    main()
