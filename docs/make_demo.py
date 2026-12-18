"""Render a condensed replay of docs/demo-run.json. Requires Pillow."""
import json
import re
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
SIZE = (1360, 850)
PAPER = "#f4f2ec"
INK = "#242922"
MUTED = "#676d63"
GREEN = "#315d40"
LIGHT = "#e9f0df"
AMBER = "#f5e3b4"
WHITE = "#fffefa"
DARK = "#26362a"


def font(size, kind="normal"):
    mac = {
        "normal": ("HelveticaNeue.ttc", 0),
        "bold": ("HelveticaNeue.ttc", 1),
        "mono": ("Menlo.ttc", 0),
        "serif": ("Supplemental/Georgia.ttf", 0),
        "serif-bold": ("Supplemental/Georgia Bold.ttf", 0),
    }
    linux = {
        "normal": "DejaVuSans.ttf", "bold": "DejaVuSans-Bold.ttf",
        "mono": "DejaVuSansMono.ttf", "serif": "DejaVuSerif.ttf",
        "serif-bold": "DejaVuSerif-Bold.ttf",
    }
    name, index = mac[kind]
    path = Path("/System/Library/Fonts") / name
    if path.exists():
        return ImageFont.truetype(str(path), size, index=index)
    return ImageFont.truetype(linux[kind], size)


def text(draw, xy, value, size=24, color=INK, kind="normal"):
    draw.text(xy, value, font=font(size, kind), fill=color, anchor="lt")


def wrapped(draw, value, width, size=26, kind="normal"):
    lines = []
    for block in value.splitlines():
        line = ""
        for word in block.split():
            trial = f"{line} {word}".strip()
            if line and draw.textlength(trial, font=font(size, kind)) > width:
                lines.append(line)
                line = word
            else:
                line = trial
        lines.append(line)
    return lines


def paragraph(draw, x, y, value, width, size=26, color=INK, kind="normal", leading=33):
    for line in wrapped(draw, value, width, size, kind):
        text(draw, (x, y), line, size, color, kind)
        y += leading
    return y


def mix(left, right, amount):
    a, b = (bytes.fromhex(color[1:]) for color in (left, right))
    return "#" + bytes(round(x + (y - x) * amount) for x, y in zip(a, b)).hex()


run = json.loads((ROOT / "docs/demo-run.json").read_text())
original = (ROOT / "examples/social-before.md").read_text().strip().split("\n\n")
revised = (ROOT / "examples/social-after.md").read_text().strip().split("\n\n")
assert original[0] == revised[0] and original[2:] == revised[2:]
removed = original[1].removeprefix(revised[1]).strip()
assert removed and original[1].startswith(revised[1])
before_profile = run["commands"][2]["output"]
after_profile = run["commands"][3]["output"]
word_counts = [int(re.search(r"\((\d+) prose words\)", output)[1])
               for output in (before_profile, after_profile)]
term_counts = [sum(map(int, re.findall(r"(\d+) occurrences", output)))
               for output in (before_profile, after_profile)]

# Commands below are excerpts from the recorded execution. The complete public
# prompt, selected command text and checker output are in demo-run.json.
STAGES = [
    ("Read the skill", "cat SKILL.md", "Loaded the editorial workflow.",
     "The agent reads the skill and the original post."),
    ("Audit the draft", "python3 -B scripts/prose_check.py \\\n--style examples/social-before.md",
     "0 blocking artifacts\n0 advisory candidates", "The checker misses this repeated wording. The agent also reads the full draft."),
    ("Inspect the language", "python3 -B scripts/style_profile.py \\\nexamples/social-before.md",
     f"{word_counts[0]} prose words\n{term_counts[0]} study-term occurrences",
     "The agent identifies two generic sentences that add no information."),
    ("Edit and recheck", "python3 -B scripts/prose_check.py \\\n--style examples/social-after.md",
     "0 blocking artifacts\n0 advisory candidates", "The agent keeps the opening, the numbers and the closing takeaway."),
    ("Review the result", "python3 -B scripts/style_profile.py \\\nexamples/social-after.md",
     f"{word_counts[1]} prose words\n{term_counts[1]} study-term occurrences",
     "Two repetitive sentences removed. The facts and the author's distinctive lines remain."),
]


def render(stage, highlight=0.0, removal=0.0, typed=None, show_output=True):
    im = Image.new("RGB", SIZE, PAPER)
    shadow = Image.new("RGBA", SIZE, (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((522, 176, 1312, 722), radius=21,
                                               fill=(33, 38, 26, 38))
    im.paste(shadow.filter(ImageFilter.GaussianBlur(16)), (0, 0),
             shadow.filter(ImageFilter.GaussianBlur(16)))
    draw = ImageDraw.Draw(im)
    text(draw, (49, 35), "Fix AI Writing Slop", 52, INK, "serif")
    text(draw, (52, 101), "An actual editing run on a fictional LinkedIn post", 25, MUTED)
    draw.rounded_rectangle((1048, 42, 1312, 80), radius=19, fill=LIGHT)
    draw.ellipse((1065, 54, 1077, 66), fill=GREEN)
    text(draw, (1088, 52), "CODEX RUN  /  REPLAY", 18, GREEN, "bold")
    draw.line((50, 143, 1310, 143), fill="#d8d9d0", width=2)

    # Left: actual prompt, then selected command and real output.
    text(draw, (50, 177), "YOUR PROMPT", 17, GREEN, "bold")
    paragraph(draw, 50, 208, "Use the fix-ai-writing-slop skill in SKILL.md on examples/social-before.md.",
              431, 25, INK, "normal", 32)
    title, command, output, explanation = STAGES[stage]
    text(draw, (50, 324), title, 33, INK, "bold")
    draw.rounded_rectangle((48, 374, 489, 550), radius=14, fill=DARK)
    text(draw, (67, 393), "TERMINAL", 15, "#a9c7b0", "bold")
    displayed = command if typed is None else command[:typed] + "|"
    paragraph(draw, 67, 423, displayed, 407, 16, "#f5f9f0", "mono", 23)
    if show_output:
        paragraph(draw, 67, 490, output, 407, 20, "#c6e6b4", "bold", 25)
    paragraph(draw, 50, 573, explanation, 438, 24, MUTED, "normal", 31)
    if stage == 4:
        text(draw, (51, 675), f"{word_counts[0]} to {word_counts[1]} words", 31, GREEN, "bold")
    else:
        for i in range(5):
            x = 50 + i * 39
            draw.rounded_rectangle((x, 686, x + 30, 691), radius=3,
                                   fill=GREEN if i <= stage else "#cfd4c9")

    # Right: a single document visibly changes as the agent executes the skill.
    draw.rounded_rectangle((524, 166, 1312, 706), radius=20, fill=WHITE, outline="#dedfd6", width=2)
    label = "REVISED POST" if removal >= 1 else "ORIGINAL POST"
    text(draw, (556, 194), label, 17, GREEN if removal >= 1 else MUTED, "bold")
    if stage >= 2 and removal < 1:
        text(draw, (1120, 193), "REVIEW SUGGESTION", 15, "#986920", "bold")
    if removal >= 1:
        draw.ellipse((1260, 190, 1281, 211), fill=GREEN)
        draw.line((1265, 200, 1270, 205, 1277, 195), fill=WHITE, width=2)
    draw.line((555, 226, 1280, 226), fill="#e4e5dc", width=1)
    y = paragraph(draw, 556, 250, original[0], 724, 30, INK, "serif-bold", 37) + 15
    y = paragraph(draw, 556, y, revised[1], 724, 27, INK, leading=34)
    lines = wrapped(draw, removed, 724, 27)
    removed_height = len(lines) * 34 + 10
    if removal < 1:
        fade = min(1.0, removal * 1.7)
        for index, line in enumerate(lines):
            line_y = y + index * 34
            length = draw.textlength(line, font=font(27))
            if highlight > 0:
                draw.rounded_rectangle((553, line_y - 3, 559 + length, line_y + 29), radius=4,
                                       fill=mix(WHITE, AMBER, highlight * (1 - fade)))
            text(draw, (556, line_y), line, 27, mix(INK, WHITE, fade))
            if removal > 0 and fade < 1:
                draw.line((556, line_y + 16, 556 + length * min(1, removal * 3), line_y + 16),
                          fill=mix("#b46a38", WHITE, fade), width=2)
    y += round(removed_height * (1 - removal)) + 15
    y = paragraph(draw, 556, y, revised[2], 720, 27, INK, leading=34) + 19
    paragraph(draw, 556, y, revised[3], 720, 27, INK, "bold", 34)
    if removal >= 1:
        draw.rounded_rectangle((555, 625, 1280, 680), radius=8, fill=LIGHT)
        text(draw, (573, 640), f"{term_counts[0]} to {term_counts[1]} study-term occurrences", 25, GREEN, "bold")
        text(draw, (1070, 644), "Hook + facts kept", 19, GREEN)

    # Persistent install command. The real CLI command is also copyable in README.
    draw.line((50, 732, 1310, 732), fill="#d8d9d0", width=2)
    text(draw, (50, 758), "INSTALL", 18, GREEN, "bold")
    text(draw, (164, 752), "npx skills add hussi9/fix-ai-writing-slop", 27, INK, "mono")
    text(draw, (50, 806), "Then ask your agent to use fix-ai-writing-slop on your draft.", 24, MUTED)
    return im


frames = []
durations = []


def add(im, duration):
    frames.append(im)
    durations.append(duration)


# Typing is accelerated; the commands and output are from the real run.
add(render(0), 2000)
for stage in range(1, 3):
    command = STAGES[stage][1]
    for progress in (0.25, 0.5, 0.75, 1):
        add(render(stage, highlight=1 if stage == 2 else 0,
                   typed=int(len(command) * progress), show_output=False), 110)
    add(render(stage, highlight=1 if stage == 2 else 0), (2400, 2800, 3600)[stage])

# Animate the two removed sentences, keeping the actual surviving text intact.
for i in range(11):
    progress = i / 10
    add(render(3, highlight=1, removal=progress, show_output=progress == 1), 100)
add(render(3, removal=1), 2700)
final = render(4, removal=1)
add(final, 5600)
final.save(ROOT / "docs/demo-preview.png", optimize=True)
# A shared palette allows the GIF encoder to store only changed regions.
palette = render(2, highlight=1).quantize(colors=256)
indexed = [im.quantize(palette=palette, dither=Image.Dither.NONE) for im in frames]
indexed[0].save(ROOT / "docs/demo.gif", save_all=True, append_images=indexed[1:],
                duration=durations, loop=0, optimize=True, disposal=1)
