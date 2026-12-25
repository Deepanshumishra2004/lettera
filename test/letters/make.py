"""Draws the made-up test letters and a rough imitation of a phone photo of each."""
import subprocess, sys, tempfile, pathlib
from PIL import Image, ImageFilter, ImageEnhance

chrome, out = sys.argv[1], pathlib.Path(sys.argv[2]).resolve()
here = pathlib.Path(__file__).parent
for name in ("insurance", "electricity"):
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        subprocess.run([chrome, "--headless=new", "--disable-gpu", "--hide-scrollbars", f"--user-data-dir={tmp}",
                        "--window-size=1000,1400", "--force-device-scale-factor=1.5",
                        f"--screenshot={out / (name + '.png')}", (here / f"{name}.html").resolve().as_uri()],
                       check=True, capture_output=True, timeout=90)
    page = Image.open(out / f"{name}.png").convert("RGB")
    w, h = page.size
    desk = Image.new("RGB", (w + 300, h + 300), (96, 74, 58))
    desk.paste(page, (150, 150))
    W, H = desk.size
    photo = desk.transform((W, H), Image.QUAD, (60, 20, -30, H + 10, W + 40, H - 40, W - 90, 50), Image.BICUBIC)
    shade = Image.linear_gradient("L").resize((W, H), Image.BICUBIC)
    photo = Image.composite(photo, ImageEnhance.Brightness(photo).enhance(0.62), shade)
    photo.filter(ImageFilter.GaussianBlur(0.8)).resize((W * 3 // 4, H * 3 // 4)).save(out / f"{name}.jpg", quality=80)
    (out / f"{name}.png").unlink()
