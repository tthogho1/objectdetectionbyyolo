# /// script
# requires-python = ">=3.10,<3.14"
# dependencies = ["ultralytics==8.4.260", "safetensors==0.8.0"]
# ///
"""Convert the Ultralytics YOLO11n checkpoint to web/public/yolo11n.safetensors.

    uv run scripts/convert_yolo11.py

Tensor names are kept as they are (`model.<layer>...`, see rust/src/yolo/v11.rs);
weights are stored as fp16 and widened to fp32 when the app loads them.
The checkpoint is licensed AGPL-3.0 by Ultralytics.
"""

import hashlib
import tempfile
import urllib.request
from pathlib import Path

from safetensors.torch import save_file
from ultralytics import YOLO

URL = "https://github.com/ultralytics/assets/releases/download/v8.4.0/yolo11n.pt"
# Checked before loading: a .pt file is a pickle, which can run code when opened.
SHA256 = "0ebbc80d4a7680d14987a577cd21342b65ecfd94632bd9a8da63ae6417644ee1"
OUT = Path(__file__).resolve().parent.parent / "web/public/yolo11n.safetensors"

with tempfile.TemporaryDirectory() as tmp:
    checkpoint = Path(tmp) / "yolo11n.pt"
    urllib.request.urlretrieve(URL, checkpoint)
    digest = hashlib.sha256(checkpoint.read_bytes()).hexdigest()
    if digest != SHA256:
        raise SystemExit(f"Unexpected SHA-256 for {URL}: {digest}")
    state = YOLO(checkpoint).model.float().state_dict()

tensors = {k: v.half().contiguous() for k, v in state.items() if not k.endswith("num_batches_tracked")}
save_file(tensors, OUT)
print(f"{OUT}: {len(tensors)} tensors, {OUT.stat().st_size / 1e6:.1f} MB")
