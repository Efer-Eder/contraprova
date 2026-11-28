"""Gera o GIF de demonstração do README (pt-BR e en-US).

Uso (Windows, com Pillow e ffmpeg no PATH):
    python scripts/readme-gif/gerar_gif.py

Script de manutenção, fora do produto: a CLI continua sem dependências.
Visual: Studio Graphite do efer.online, o mesmo dos outros projetos.

Toda saída mostrada no GIF é a saída real dos comandos exibidos, coletada
em 2026-11-28 (Windows 11, Node 24) num projeto pequeno montado a partir de
motor/exemplos/teste-fraco: primeiro com os testes originais, que só chamam
as funções, e depois com asserções de verdade (as do exemplo `correto`, sem
a função dividir). A CLI foi executada com
`npx --yes github:Efer-Eder/contraprova check`, a partir da main. Se a saída
da CLI mudar, rode os comandos de novo e atualize REAL abaixo.
"""

from __future__ import annotations

import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "docs" / "assets"
FPS = 15

# ---------------------------------------------------------------- visual
BG = (11, 12, 14)
SURFACE_1 = (17, 18, 21)
BORDER = (31, 32, 36)
TEXT_1 = (237, 238, 240)
TEXT_2 = (160, 163, 171)
TEXT_3 = (108, 112, 122)
ACCENT = (115, 119, 240)
ACCENT_TEXT = (169, 171, 247)
SUCCESS = (76, 183, 130)
WARNING = (217, 165, 74)
DANGER = (229, 115, 115)

FONTS = Path("C:/Windows/Fonts")
MONO = "CascadiaMono.ttf"

# ---------------------------------------------------------------- saída real
CHECK = "npx --yes github:Efer-Eder/contraprova check"

REAL = {
    "node_test": ["# pass 4", "# fail 0"],
    "fraco": [
        "  - lacuna: src/calc.js:2 (+ -> -)",
        "  - lacuna: src/calc.js:6 (> -> <=)",
        "  - lacuna: src/calc.js:11 (=== -> !==)",
        "  - lacuna: src/calc.js:15 (< -> >=)",
        "  - lacuna: src/calc.js:16 (> -> <=)",
        "Decisão: INCONCLUSIVO",
    ],
    "forte": [
        "Decisão: APROVADO",
        "  - Os testes passaram e 5 de 5 defeitos válidos foram detectados.",
    ],
}

TEXTS = {
    "pt": {
        "c1": '# o agente terminou: "pronto, todos os testes passam"',
        "c2": "# o contraprova estraga o código numa cópia e vê se algum teste percebe",
        "c3": "# o agente escreve asserções de verdade e o contraprova confere de novo",
        "c4": "# aprovado vale para o que rodou; não é garantia de ausência de bugs",
    },
    "en": {
        "c1": '# the agent is done: "all tests pass"',
        "c2": "# contraprova breaks the code in a copy and checks if any test notices",
        "c3": "# the agent writes real assertions and contraprova checks again",
        "c4": "# approved covers what ran; it is not a guarantee of no bugs",
    },
}


def font(name: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONTS / name), size)


F = font(MONO, 15)
F_TITLE = font(MONO, 13)


def draw_text(d: ImageDraw.ImageDraw, x: float, y: float, text: str, color) -> float:
    """Escreve em mono e devolve onde o texto terminou."""
    d.text((x, y), text, font=F, fill=color)
    return x + d.textlength(text, font=F)


def colorize(line: str):
    """Cores das linhas de saída, sem mudar o texto."""
    if line.startswith("Decisão: "):
        verdict = line[len("Decisão: "):]
        color = SUCCESS if verdict == "APROVADO" else WARNING if verdict == "INCONCLUSIVO" else DANGER
        return [("Decisão: ", TEXT_1), (verdict, color)]
    if "lacuna:" in line:
        head, tail = line.split("lacuna:", 1)
        return [(head, TEXT_3), ("lacuna:", WARNING), (tail, TEXT_2)]
    if line.startswith("  - "):
        return [("  - ", TEXT_3), (line[4:], TEXT_2)]
    if line.startswith("# pass"):
        return [(line, SUCCESS)]
    return [(line, TEXT_2)]


def write_gif(frames: list[Image.Image], name: str):
    """Monta o GIF com paleta otimizada pelo ffmpeg, sem perder as cores de destaque."""
    OUT.mkdir(parents=True, exist_ok=True)
    target = OUT / f"{name}.gif"
    with tempfile.TemporaryDirectory() as tmp:
        for i, f in enumerate(frames):
            f.convert("RGB").save(Path(tmp) / f"f{i:04d}.png")
        pattern = str(Path(tmp) / "f%04d.png")
        palette = str(Path(tmp) / "palette.png")
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", pattern,
             "-vf", "palettegen=max_colors=128:stats_mode=full", palette],
            check=True,
        )
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", pattern, "-i", palette,
             "-lavfi", "paletteuse=dither=none:diff_mode=rectangle", "-loop", "0", str(target)],
            check=True,
        )
    print(f"{target.relative_to(ROOT)}  {target.stat().st_size / 1024:.0f} KB  {len(frames)} quadros")


def demo(lang: str):
    t = TEXTS[lang]
    W, H = 960, 540
    lh = 23
    top, left = 58, 24

    script = [
        ("cmt", t["c1"]),
        ("cmd", "node --test --test-reporter=tap | grep -E '^# (pass|fail)'", REAL["node_test"]),
        ("gap", ""),
        ("cmt", t["c2"]),
        ("cmd", f"{CHECK} | grep -E 'lacuna:|Decisão'", REAL["fraco"]),
        ("gap", ""),
        ("cmt", t["c3"]),
        ("cmd", f"{CHECK} | grep -E 'Decisão|foram detectados'", REAL["forte"]),
        ("cmt", t["c4"]),
    ]

    lines: list[list] = []
    frames: list[Image.Image] = []

    def render(partial: list | None = None, cursor: bool = True):
        img = Image.new("RGB", (W, H), BG)
        d = ImageDraw.Draw(img)
        d.rounded_rectangle((0, 0, W - 1, H - 1), radius=12, fill=SURFACE_1, outline=BORDER)
        d.line((1, 36, W - 2, 36), fill=BORDER)
        for i in range(3):
            d.ellipse((16 + i * 16, 14, 24 + i * 16, 22), fill=(60, 62, 68))
        title = "bash · calc"
        d.text(((W - d.textlength(title, font=F_TITLE)) / 2, 10), title, font=F_TITLE, fill=TEXT_3)
        tag = "consultivo local" if lang == "pt" else "advisory, local"
        d.text((W - 20 - d.textlength(tag, font=F_TITLE), 10), tag, font=F_TITLE, fill=ACCENT_TEXT)

        visible = lines + ([partial] if partial is not None else [])
        y = top
        end_x = left
        for tokens in visible:
            x = left
            for text, color in tokens:
                x = draw_text(d, x, y, text, color)
            end_x = x
            y += lh
        if cursor and partial is not None:
            d.rectangle((end_x + 2, y - lh + 4, end_x + 10, y - 3), fill=ACCENT)
        return img

    def hold(n: int, partial=None):
        for k in range(n):
            frames.append(render(partial, cursor=(k // 7) % 2 == 0))

    prompt = [("$ ", SUCCESS)]
    hold(8, list(prompt))
    for item in script:
        kind = item[0]
        if kind == "gap":
            lines.append([])
            continue
        if kind == "cmt":
            text = item[1]
            for n in range(0, len(text) + 1, 4):
                frames.append(render([(text[:n], TEXT_3)]))
            lines.append([(text, TEXT_3)])
            hold(10, list(prompt))
            continue
        _, text, output = item
        for n in range(0, len(text) + 1, 3):
            frames.append(render(prompt + [(text[:n], TEXT_1)]))
        lines.append(prompt + [(text, TEXT_1)])
        # a CLI leva alguns segundos de verdade; aqui o tempo é encurtado
        hold(14, [])
        for out in output:
            lines.append(colorize(out))
            frames.append(render(None, cursor=False))
            frames.append(render(None, cursor=False))
        hold(26 if "Decisão: INCONCLUSIVO" in output or "Decisão: APROVADO" in output else 12, list(prompt))
    hold(60, list(prompt))
    write_gif(frames, f"demo-{lang}")


if __name__ == "__main__":
    if not shutil.which("ffmpeg"):
        raise SystemExit("ffmpeg não encontrado no PATH")
    for lang in ("pt", "en"):
        demo(lang)
