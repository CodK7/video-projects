"""Photoreal stills generated locally on the CPU (RealVisXL V5 Lightning, SDXL, open weights, no account needed).

  py -3.14 films/fil-mudari/tools/img_local.py "<prompt>" out.png [--w 1344 --h 768 --seed 1 --steps 6]
"""
import argparse
import time
import warnings

warnings.filterwarnings("ignore")
import torch
from diffusers import DPMSolverMultistepScheduler, StableDiffusionXLPipeline

MODEL = "SG161222/RealVisXL_V5.0_Lightning"
NEGATIVE = ("cartoon, illustration, painting, cgi, 3d render, anime, deformed hands, extra fingers, blurry, "
            "text, watermark, logo, letters, oversaturated, plastic skin")

ap = argparse.ArgumentParser()
ap.add_argument("prompt")
ap.add_argument("out")
ap.add_argument("--w", type=int, default=1344)
ap.add_argument("--h", type=int, default=768)
ap.add_argument("--seed", type=int, default=1)
ap.add_argument("--steps", type=int, default=6)
ap.add_argument("--cfg", type=float, default=1.5)
a = ap.parse_args()

torch.set_num_threads(6)
t0 = time.time()
pipe = StableDiffusionXLPipeline.from_pretrained(MODEL, torch_dtype=torch.bfloat16, variant="fp16", use_safetensors=True)
pipe.scheduler = DPMSolverMultistepScheduler.from_config(pipe.scheduler.config, use_karras_sigmas=True,
                                                         algorithm_type="sde-dpmsolver++")
print(f"loaded in {time.time() - t0:.0f}s", flush=True)
t0 = time.time()
img = pipe(a.prompt, negative_prompt=NEGATIVE, width=a.w, height=a.h, num_inference_steps=a.steps,
           guidance_scale=a.cfg, generator=torch.Generator().manual_seed(a.seed)).images[0]
img.save(a.out)
print(f"{a.out}: {img.size} in {time.time() - t0:.0f}s", flush=True)
