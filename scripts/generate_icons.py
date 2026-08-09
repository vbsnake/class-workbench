from pathlib import Path
from PIL import Image, ImageDraw


def build_icon(size: int, output: Path) -> None:
    scale = size / 512
    image = Image.new("RGB", (size, size), "#1768e5")
    draw = ImageDraw.Draw(image)

    def box(coords, radius, fill):
        draw.rounded_rectangle(tuple(int(value * scale) for value in coords), radius=int(radius * scale), fill=fill)

    box((72, 72, 440, 440), 92, "#0f5bcf")
    draw.polygon(
        [
            (int(256 * scale), int(128 * scale)),
            (int(118 * scale), int(222 * scale)),
            (int(394 * scale), int(222 * scale)),
        ],
        fill="#f7fbff",
    )
    box((142, 210, 370, 356), 12, "#f7fbff")
    for x in (178, 238, 298):
        box((x, 230, x + 28, 332), 6, "#1768e5")
    box((120, 346, 392, 378), 12, "#f7fbff")
    box((198, 270, 314, 354), 10, "#0f5bcf")
    output.parent.mkdir(parents=True, exist_ok=True)
    image.save(output, format="PNG", optimize=True)


root = Path(__file__).resolve().parents[1] / "public"
build_icon(192, root / "icons" / "icon-192.png")
build_icon(512, root / "icons" / "icon-512.png")
build_icon(180, root / "apple-touch-icon.png")
