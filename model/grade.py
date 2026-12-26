"""Develop a linear EXR render: exposure, soft bloom round the lit LEDs, filmic curve, 16-to-8 bit PNG."""
import sys
import numpy as np
import bpy
from PIL import Image, ImageFilter


def load(path):
    im = bpy.data.images.load(path)
    im.colorspace_settings.name = "Non-Color"
    w, h = im.size
    a = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(a)
    return a.reshape(h, w, 4)[::-1, :, :3].copy()


def blur(a, r):
    k = max(1, int(r // 6))                     # work at reduced size for wide blurs
    h, w = a.shape[:2]
    out = np.empty_like(a)
    for c in range(3):
        im = Image.fromarray(a[..., c]).resize((max(1, w // k), max(1, h // k)), Image.BOX)
        x = np.asarray(im, np.float32)
        s = r / k
        n = int(3 * s) + 1
        g = np.exp(-0.5 * (np.arange(-n, n + 1) / s) ** 2); g /= g.sum()
        x = np.apply_along_axis(lambda m: np.convolve(np.pad(m, n, "edge"), g, "valid"), 0, x)
        x = np.apply_along_axis(lambda m: np.convolve(np.pad(m, n, "edge"), g, "valid"), 1, x)
        out[..., c] = np.asarray(Image.fromarray(x.astype(np.float32)).resize((w, h), Image.BICUBIC))
    return out


def develop(a, exposure=1.0, bloom=1.0):
    a = np.maximum(a, 0) * exposure
    w = a.shape[1]
    hot = np.minimum(np.maximum(a - 1.6, 0), 8)
    for r, k in ((0.004, .35), (0.013, .22), (0.036, .12)):
        a = a + bloom * k * blur(hot, r * w)
    # Hable-style shoulder on the brightest channel keeps hues stable
    m = a.max(2, keepdims=True) + 1e-6
    t = np.where(m < 0.6, m, 0.6 + 0.4 * (1 - np.exp(-(m - 0.6) / 0.4)))
    x = a / m * t
    over = np.clip((m - 3.0) / 6, 0, 1) ** 1.5
    x = x + (1 - x) * over * 0.9
    s = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 1e-9), 1 / 2.4) - 0.055)
    rng = np.random.default_rng(1)
    return np.clip(s * 255 + rng.uniform(-.5, .5, s.shape), 0, 255).round().astype(np.uint8)


if __name__ == "__main__":
    im = develop(load(sys.argv[1]), float(sys.argv[3]) if len(sys.argv) > 3 else 1.0)
    Image.fromarray(im).save(sys.argv[2], dpi=(600, 600))
