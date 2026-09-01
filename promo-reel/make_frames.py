from pathlib import Path
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont


ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "assets"
FRAMES = ROOT / "frames"
FRAMES.mkdir(exist_ok=True)

WIDTH, HEIGHT = 1080, 1920
FONT_REGULAR = "/System/Library/Fonts/Supplemental/Arial.ttf"
FONT_BOLD = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"

SCENES = [
    ("01-home.png", "MEET BUDDY AI", "Your notes deserve better.", "TURN NOTES INTO STUDY SUPERPOWERS"),
    ("02-notes.png", "STEP 1", "Paste notes or upload a PDF", "FAST  •  FLEXIBLE  •  FOCUSED"),
    ("03-flashcard.png", "STEP 2", "Instant smart flashcards", "RECALL  •  FLIP  •  MASTER"),
    ("04-answer.png", "ACTIVE RECALL", "Answers when you need them", "LEARN AT YOUR OWN PACE"),
    ("05-quiz.png", "KNOWLEDGE CHECK", "Generate a quiz in seconds", "TEST REAL UNDERSTANDING"),
    ("06-results.png", "RESULTS", "See what you've mastered", "STUDY SMARTER WITH BUDDY AI"),
]


def cover(image: Image.Image, size: tuple[int, int]) -> Image.Image:
    target_w, target_h = size
    scale = max(target_w / image.width, target_h / image.height)
    resized = image.resize((round(image.width * scale), round(image.height * scale)), Image.Resampling.LANCZOS)
    left = (resized.width - target_w) // 2
    top = (resized.height - target_h) // 2
    return resized.crop((left, top, left + target_w, top + target_h))


def fit(image: Image.Image, max_w: int, max_h: int) -> Image.Image:
    scale = min(max_w / image.width, max_h / image.height)
    return image.resize((round(image.width * scale), round(image.height * scale)), Image.Resampling.LANCZOS)


def rounded_mask(size: tuple[int, int], radius: int) -> Image.Image:
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size[0], size[1]), radius=radius, fill=255)
    return mask


def draw_centered(draw: ImageDraw.ImageDraw, text: str, y: int, font: ImageFont.FreeTypeFont, fill: str) -> int:
    box = draw.textbbox((0, 0), text, font=font)
    x = (WIDTH - (box[2] - box[0])) // 2
    draw.text((x, y), text, font=font, fill=fill)
    return box[3] - box[1]


def wrap_title(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.FreeTypeFont, max_width: int) -> list[str]:
    words = text.split()
    lines: list[str] = []
    current = ""
    for word in words:
        trial = f"{current} {word}".strip()
        if draw.textbbox((0, 0), trial, font=font)[2] <= max_width:
            current = trial
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines


for index, (filename, kicker, title, footer) in enumerate(SCENES, start=1):
    source = Image.open(ASSETS / filename).convert("RGB")

    background = cover(source, (WIDTH, HEIGHT)).filter(ImageFilter.GaussianBlur(48))
    background = ImageEnhance.Brightness(background).enhance(0.33)
    blue_wash = Image.new("RGBA", (WIDTH, HEIGHT), (13, 27, 72, 148))
    canvas = Image.alpha_composite(background.convert("RGBA"), blue_wash)

    draw = ImageDraw.Draw(canvas)
    kicker_font = ImageFont.truetype(FONT_BOLD, 23)
    title_font = ImageFont.truetype(FONT_BOLD, 56)
    footer_font = ImageFont.truetype(FONT_BOLD, 24)
    counter_font = ImageFont.truetype(FONT_BOLD, 20)

    kicker_width = draw.textbbox((0, 0), kicker, font=kicker_font)[2]
    kicker_box = ((WIDTH - kicker_width) // 2 - 25, 32, (WIDTH + kicker_width) // 2 + 25, 76)
    draw.rounded_rectangle(kicker_box, radius=22, fill=(9, 24, 62, 205), outline=(145, 242, 216, 125), width=2)
    draw_centered(draw, kicker, 43, kicker_font, "#91F2D8")
    draw.text((60, 49), f"0{index}", font=counter_font, fill=(255, 255, 255, 178))
    draw.text((WIDTH - 102, 49), "06", font=counter_font, fill=(255, 255, 255, 92))
    title_lines = wrap_title(draw, title, title_font, 930)
    title_y = 91 if len(title_lines) == 1 else 82
    for line in title_lines[:2]:
        height = draw_centered(draw, line, title_y, title_font, "#FFFFFF")
        title_y += height + 4

    phone = fit(source, 760, 1515)
    phone_x = (WIDTH - phone.width) // 2
    phone_y = 240
    mask = rounded_mask(phone.size, 38)

    shadow = Image.new("RGBA", (phone.width + 90, phone.height + 90), (0, 0, 0, 0))
    shadow_draw = ImageDraw.Draw(shadow)
    shadow_draw.rounded_rectangle((45, 34, 45 + phone.width, 34 + phone.height), radius=45, fill=(0, 0, 0, 185))
    shadow = shadow.filter(ImageFilter.GaussianBlur(28))
    canvas.alpha_composite(shadow, (phone_x - 45, phone_y - 34))
    canvas.paste(phone, (phone_x, phone_y), mask)

    footer_box = (92, 1801, WIDTH - 92, 1885)
    if index == len(SCENES):
        draw.rounded_rectangle(footer_box, radius=42, fill=(145, 242, 216, 240), outline=(255, 255, 255, 115), width=2)
        footer_color = "#0A1B3E"
    else:
        draw.rounded_rectangle(footer_box, radius=42, fill=(9, 22, 59, 228), outline=(145, 242, 216, 115), width=2)
        footer_color = "#EAFDF8"
    footer_height = draw.textbbox((0, 0), footer, font=footer_font)[3]
    draw_centered(draw, footer, 1837 - footer_height // 2, footer_font, footer_color)

    canvas.convert("RGB").save(FRAMES / f"scene-{index}.jpg", quality=96, subsampling=0)

print(f"Created {len(SCENES)} scene frames in {FRAMES}")
