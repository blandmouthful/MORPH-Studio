# Copyright (c) 2026 Chi Bao Le. MORPH Studio. MIT licence, see LICENSE.
"""MORPH ComfyUI node: Depth Anything V2 (Small) relative depth, packed as 16 bits.

Install: copy this folder to ComfyUI/custom_nodes/morph_depth and place the Hugging Face
model 'depth-anything/Depth-Anything-V2-Small-hf' in ComfyUI/models/depth_anything/.
Output pixel: red = high byte, green = low byte, blue = high byte (a grey preview).
Values are normalised per image to 0..65535; larger means nearer the camera.
"""
import os

import numpy as np
import torch
from PIL import Image

import comfy.model_management as mm
import folder_paths

MODEL_DIR = os.path.join(folder_paths.models_dir, 'depth_anything', 'Depth-Anything-V2-Small-hf')
_cache = {}


def _load():
    if 'model' not in _cache:
        from transformers import AutoImageProcessor, AutoModelForDepthEstimation
        if not os.path.isdir(MODEL_DIR):
            raise FileNotFoundError('Depth Anything V2 Small not found at ' + MODEL_DIR)
        _cache['proc'] = AutoImageProcessor.from_pretrained(MODEL_DIR)
        _cache['model'] = AutoModelForDepthEstimation.from_pretrained(MODEL_DIR).eval()
    device = mm.get_torch_device()
    _cache['model'].to(device)
    return _cache['proc'], _cache['model'], device


class MORPHDepthAnything:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'image': ('IMAGE',)}}

    RETURN_TYPES = ('IMAGE',)
    RETURN_NAMES = ('depth16',)
    FUNCTION = 'run'
    CATEGORY = 'MORPH'

    def run(self, image):
        proc, model, device = _load()
        out = []
        for frame in image:
            h, w = frame.shape[:2]
            pil = Image.fromarray((frame.cpu().numpy() * 255).clip(0, 255).astype(np.uint8))
            inputs = {k: v.to(device) for k, v in proc(images=pil, return_tensors='pt').items()}
            with torch.no_grad():
                depth = model(**inputs).predicted_depth
            depth = torch.nn.functional.interpolate(depth[:, None].float(), size=(h, w),
                                                    mode='bicubic', align_corners=False)[0, 0]
            depth = (depth - depth.min()) / (depth.max() - depth.min() + 1e-6)
            code = (depth.clamp(0, 1) * 65535).round().long().cpu()
            hi, lo = (code >> 8).float(), (code & 255).float()
            # +0.5 survives SaveImage's truncation to uint8.
            rgb = torch.stack([hi, lo, hi], -1).add(0.5).div(255)
            out.append(rgb)
        return (torch.stack(out),)


NODE_CLASS_MAPPINGS = {'MORPHDepthAnything': MORPHDepthAnything}
NODE_DISPLAY_NAME_MAPPINGS = {'MORPHDepthAnything': 'MORPH Depth Anything V2 (16-bit)'}
