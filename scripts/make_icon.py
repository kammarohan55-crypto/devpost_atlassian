"""Draw Precedent's icon: a white bookmark with a check on a blue-to-purple tile.

Writes the SVG used by the manifest (app/static/assets/precedent.svg) and PNGs for the
developer-console avatar and the Devpost thumbnail (docs/assets/). Run from the repo root:

    python scripts/make_icon.py
"""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BLUE = (12, 102, 228)  # #0C66E4
PURPLE = (110, 93, 198)  # #6E5DC6
CHECK = (47, 91, 216)  # #2F5BD8

# Geometry in a 64-unit box, shared by the SVG and the PNG.
TILE_RADIUS = 14
BOOKMARK = [(18, 12), (46, 12), (46, 52), (32, 42.5), (18, 52)]
BOOKMARK_RADIUS = 4
CHECK_POINTS = [(24.5, 27.5), (30, 33), (40, 23)]
CHECK_WIDTH = 4.5

SVG = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0C66E4"/>
      <stop offset="1" stop-color="#6E5DC6"/>
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="{TILE_RADIUS}" fill="url(#g)"/>
  <path d="M22 12h20a4 4 0 0 1 4 4v36l-14-9.5L18 52V16a4 4 0 0 1 4-4z" fill="#fff"/>
  <polyline points="24.5,27.5 30,33 40,23" fill="none" stroke="#2F5BD8" stroke-width="{CHECK_WIDTH}"
    stroke-linecap="round" stroke-linejoin="round"/>
</svg>
"""


def gradient(size: int) -> Image.Image:
    """Diagonal blue-to-purple gradient, top left to bottom right."""
    img = Image.new("RGB", (size, size))
    px = img.load()
    assert px is not None
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * (size - 1))
            px[x, y] = tuple(round(a + (b - a) * t) for a, b in zip(BLUE, PURPLE))
    return img


def png(size: int) -> Image.Image:
    big = size * 4  # draw large, then downsample for smooth edges
    s = big / 64
    mask = Image.new("L", (big, big), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, big - 1, big - 1], radius=TILE_RADIUS * s, fill=255)
    tile = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    tile.paste(gradient(big), (0, 0), mask)

    draw = ImageDraw.Draw(tile)
    # Bookmark: rounded top corners via a rounded rectangle, then the notched lower part.
    top, left, right = 12 * s, 18 * s, 46 * s
    draw.rounded_rectangle([left, top, right, 30 * s], radius=BOOKMARK_RADIUS * s, fill="white")
    draw.polygon([(x * s, y * s) for x, y in [(18, 20), (46, 20), (46, 52), (32, 42.5), (18, 52)]], fill="white")

    width = round(CHECK_WIDTH * s)
    pts = [(x * s, y * s) for x, y in CHECK_POINTS]
    draw.line(pts, fill=CHECK, width=width, joint="curve")
    r = width / 2
    for x, y in (pts[0], pts[-1]):
        draw.ellipse([x - r, y - r, x + r, y + r], fill=CHECK)

    return tile.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    svg_path = ROOT / "app" / "static" / "assets" / "precedent.svg"
    svg_path.parent.mkdir(parents=True, exist_ok=True)
    svg_path.write_text(SVG, encoding="utf-8")

    out = ROOT / "docs" / "assets"
    out.mkdir(parents=True, exist_ok=True)
    png(256).save(out / "precedent-icon-256.png")
    png(512).save(out / "precedent-icon-512.png")
    print("wrote", svg_path.relative_to(ROOT), "and docs/assets/precedent-icon-{256,512}.png")


if __name__ == "__main__":
    main()
