#!/usr/bin/env python3
"""Generate one Resumora campaign photo (SD 1.4, CPU) and overlay the logo.

Usage: python gen-photo.py "<prompt>" <output-path>
"""
import sys, time, os
from diffusers import StableDiffusionPipeline
import torch
from PIL import Image

def main():
    prompt = sys.argv[1] if len(sys.argv) > 1 else "A professional career photograph, confident business person in a tailored suit at a modern conference table, navy blue and gold accent tones, cinematic natural lighting, photorealistic"
    out = sys.argv[2] if len(sys.argv) > 2 else "campaign.png"
    print(f"[gen] prompt: {prompt[:80]}...", flush=True)
    t0 = time.time()

    model_id = "CompVis/stable-diffusion-v1-4"
    pipe = StableDiffusionPipeline.from_pretrained(model_id, torch_dtype=torch.float32)
    pipe = pipe.to("cpu")
    pipe.enable_attention_slicing()
    print("[gen] model loaded", flush=True)

    image = pipe(prompt, num_inference_steps=20, guidance_scale=7.5, height=512, width=512).images[0]

    # Overlay the Resumora logo (bottom-right) with a translucent navy backing.
    logo_path = os.path.join(os.path.dirname(__file__), "..", "..", "public", "resumora-logo.png")
    logo_path = os.path.abspath(logo_path)
    logo = Image.open(logo_path).convert("RGBA")
    lw = int(image.width * 0.30)
    lh = int(logo.height * (lw / logo.width))
    logo = logo.resize((lw, lh), Image.LANCZOS)

    img = image.convert("RGBA")
    margin = 18
    x0 = img.width - lw - margin
    y0 = img.height - lh - margin
    back = Image.new("RGBA", (lw + 24, lh + 24), (10, 20, 40, 160))
    img.alpha_composite(back, (x0 - 12, y0 - 12))
    img.alpha_composite(logo, (x0, y0))

    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    img.convert("RGB").save(out)
    print(f"[gen] SAVED {out} in {time.time()-t0:.1f}s", flush=True)

if __name__ == "__main__":
    main()
