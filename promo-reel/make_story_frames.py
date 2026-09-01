from pathlib import Path
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont


ROOT = Path(__file__).resolve().parent
STORY_ASSETS = ROOT / "story-assets"
APP_ASSETS = ROOT / "assets"
OUT = ROOT / "story-frames"
OUT.mkdir(exist_ok=True)

W, H = 1080, 1920
FONT_REGULAR = "/System/Library/Fonts/Supplemental/Arial.ttf"
FONT_BOLD = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"

SCENES = [
    ("photo", "student-struggling.png", "THE STUDY STRUGGLE", "Why won't this stick?", "Same page. Zero progress."),
    ("photo", "student-realization.png", "WAIT…", "I have Buddy AI.", "That's my study shortcut."),
    ("app", "01-home.png", "THE SWITCH", "BOOM. THERE YOU GO.", "MEET YOUR AI STUDY PARTNER"),
    ("app", "02-notes.png", "STEP 1", "Drop in your notes", "PASTE NOTES  •  UPLOAD A PDF"),
    ("app", "03-flashcard.png", "STEP 2", "Smart flashcards—instantly", "FLIP  •  RECALL  •  REMEMBER"),
    ("app", "04-answer.png", "ACTIVE RECALL", "Make every idea stick", "LEARN FASTER, WITHOUT THE CLUTTER"),
    ("app", "05-quiz.png", "KNOWLEDGE CHECK", "Test what you really know", "QUIZZES BUILT FROM YOUR MATERIAL"),
    ("app", "06-results.png", "THE IMPACT", "Study smarter. Remember more.", "TRY BUDDY AI TODAY"),
]


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def cover(image: Image.Image, size: tuple[int, int]) -> Image.Image:
    scale = max(size[0] / image.width, size[1] / image.height)
    resized = image.resize((round(image.width * scale), round(image.height * scale)), Image.Resampling.LANCZOS)
    left = (resized.width - size[0]) // 2
    top = (resized.height - size[1]) // 2
    return resized.crop((left, top, left + size[0], top + size[1]))


def fit(image: Image.Image, max_w: int, max_h: int) -> Image.Image:
    scale = min(max_w / image.width, max_h / image.height)
    return image.resize((round(image.width * scale), round(image.height * scale)), Image.Resampling.LANCZOS)


def centered(draw: ImageDraw.ImageDraw, text: str, y: int, text_font: ImageFont.FreeTypeFont, fill, stroke_width=0, stroke_fill=None):
    box = draw.textbbox((0, 0), text, font=text_font, stroke_width=stroke_width)
    x = (W - (box[2] - box[0])) // 2
    draw.text((x, y), text, font=text_font, fill=fill, stroke_width=stroke_width, stroke_fill=stroke_fill)


def wrap(draw: ImageDraw.ImageDraw, text: str, text_font: ImageFont.FreeTypeFont, max_w: int) -> list[str]:
    lines, current = [], ""
    for word in text.split():
        trial = f"{current} {word}".strip()
        if draw.textbbox((0, 0), trial, font=text_font)[2] <= max_w:
            current = trial
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines


def gradient_overlay(direction: str, strength: int) -> Image.Image:
    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    pixels = overlay.load()
    for y in range(H):
        if direction == "top":
            alpha = int(strength * max(0.0, 1.0 - y / 720))
        else:
            alpha = int(strength * max(0.0, (y - 1220) / 700))
        for x in range(W):
            pixels[x, y] = (5, 13, 35, alpha)
    return overlay


for number, (kind, filename, kicker, title, footer) in enumerate(SCENES, start=1):
    if kind == "photo":
        source = Image.open(STORY_ASSETS / filename).convert("RGB")
        canvas = cover(source, (W, H)).convert("RGBA")
        canvas = Image.alpha_composite(canvas, gradient_overlay("top", 220))
        canvas = Image.alpha_composite(canvas, gradient_overlay("bottom", 180))
        draw = ImageDraw.Draw(canvas)

        kicker_font = font(FONT_BOLD, 24)
        title_font = font(FONT_BOLD, 72)
        footer_font = font(FONT_BOLD, 31)
        brand_font = font(FONT_BOLD, 21)

        centered(draw, "BUDDY AI STORY", 48, brand_font, "#A5F5DF")
        centered(draw, kicker, 114, kicker_font, "#A5F5DF")
        title_y = 164
        for line in wrap(draw, title, title_font, 930)[:2]:
            centered(draw, line, title_y, title_font, "#FFFFFF", stroke_width=2, stroke_fill="#0B1735")
            title_y += 81

        pill = (90, 1778, W - 90, 1882)
        if number == 2:
            draw.rounded_rectangle(pill, radius=52, fill=(147, 244, 218, 235), outline=(255, 255, 255, 125), width=2)
            footer_color = "#091A3D"
        else:
            draw.rounded_rectangle(pill, radius=52, fill=(6, 18, 48, 220), outline=(147, 244, 218, 135), width=2)
            footer_color = "#FFFFFF"
        centered(draw, footer, 1814, footer_font, footer_color)
    else:
        source = Image.open(APP_ASSETS / filename).convert("RGB")
        background = cover(source, (W, H)).filter(ImageFilter.GaussianBlur(52))
        background = ImageEnhance.Brightness(background).enhance(0.28)
        canvas = Image.alpha_composite(background.convert("RGBA"), Image.new("RGBA", (W, H), (10, 24, 67, 165)))
        draw = ImageDraw.Draw(canvas)

        kicker_font = font(FONT_BOLD, 22)
        title_font = font(FONT_BOLD, 58 if number != 3 else 66)
        footer_font = font(FONT_BOLD, 24)
        count_font = font(FONT_BOLD, 19)

        draw.text((55, 48), f"0{number}", font=count_font, fill=(255, 255, 255, 170))
        draw.text((W - 95, 48), "08", font=count_font, fill=(255, 255, 255, 85))
        kicker_width = draw.textbbox((0, 0), kicker, font=kicker_font)[2]
        kicker_pill = ((W - kicker_width) // 2 - 24, 31, (W + kicker_width) // 2 + 24, 76)
        draw.rounded_rectangle(kicker_pill, radius=23, fill=(7, 20, 55, 215), outline=(151, 244, 218, 140), width=2)
        centered(draw, kicker, 43, kicker_font, "#98F4DA")
        title_y = 91
        for line in wrap(draw, title, title_font, 950)[:2]:
            centered(draw, line, title_y, title_font, "#FFFFFF")
            title_y += 67

        phone = fit(source, 760, 1510)
        phone_x, phone_y = (W - phone.width) // 2, 238
        mask = Image.new("L", phone.size, 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, phone.width, phone.height), radius=38, fill=255)
        shadow = Image.new("RGBA", (phone.width + 100, phone.height + 100), (0, 0, 0, 0))
        ImageDraw.Draw(shadow).rounded_rectangle((50, 36, 50 + phone.width, 36 + phone.height), radius=46, fill=(0, 0, 0, 190))
        shadow = shadow.filter(ImageFilter.GaussianBlur(30))
        canvas.alpha_composite(shadow, (phone_x - 50, phone_y - 36))
        canvas.paste(phone, (phone_x, phone_y), mask)

        footer_box = (84, 1797, W - 84, 1889)
        final_scene = number == len(SCENES)
        draw.rounded_rectangle(
            footer_box,
            radius=46,
            fill=(151, 244, 218, 245) if final_scene else (7, 19, 53, 230),
            outline=(255, 255, 255, 120) if final_scene else (151, 244, 218, 130),
            width=2,
        )
        centered(draw, footer, 1831, footer_font, "#08193A" if final_scene else "#EFFFFA")

    canvas.convert("RGB").save(OUT / f"story-{number}.jpg", quality=96, subsampling=0)

print(f"Created {len(SCENES)} story frames in {OUT}")
