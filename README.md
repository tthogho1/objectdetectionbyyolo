---
title: Yolo Wasm App
emoji: 🦀
colorFrom: yellow
colorTo: red
sdk: docker
app_port: 7860
---

# YOLO WASM Object Detection

This project demonstrates real-time object detection using YOLOv8n or YOLO11n running in the browser via WebAssembly (Rust + Candle). Pick the model from the dropdown at the top of the page; the time per inference is shown next to it.

## Prerequisites

- Rust (latest stable)
- Node.js (v18+)
- wasm-pack (cargo install wasm-pack)

## Setup

1.  **Get the Models**
    Both weight files are stored with Git LFS (`git lfs pull`). To recreate them, follow the steps below.

    YOLO11n is converted from the Ultralytics checkpoint:

    `uv run scripts/convert_yolo11.py`

    Download yolov8n.safetensors from Hugging Face and place it in web/public/.

    You can download it from: https://huggingface.co/lmz/candle-yolo-v8/resolve/main/yolov8n.safetensors

    ```bash
    # Example using curl

    curl -L -o web/public/yolov8n.safetensors https://huggingface.co/lmz/candle-yolo-v8/resolve/main/yolov8n.safetensors
    ```

2.  **Build Rust WASM**

    ```bash
    cd rust
    wasm-pack build --target web --out-dir ../web/pkg
    ```

3.  **Install Web Dependencies**

    ```bash
    cd web
    npm install
    ```

4.  **Run Development Server**

    ```bash
    npm run dev
    ```

5.  **Open in Browser**
    Open http://localhost:5173 (or the URL shown in the terminal).

## Deploy to Vercel

Every push to `main` is tested, built and deployed by `.github/workflows/deploy-vercel.yml`. One-time setup:

1. Run `npx vercel link` in the repository root and create a project. Do not connect it to the Git repository, or Vercel will also start its own builds, which are not set up for this project.
2. Create a token at https://vercel.com/account/tokens.
3. Add three repository secrets on GitHub (Settings > Secrets and variables > Actions): `VERCEL_TOKEN`, and `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` from `orgId` and `projectId` in `.vercel/project.json`.

Response headers are set in `web/public/vercel.json`. Keep them the same as in `web/public/serve.json`, which the Hugging Face Space uses.

## Project Structure

- rust/: Rust source code for WASM module (YOLOv8 / YOLO11 inference using Candle)
- web/: React application (Vite) for UI and camera handling

## Notes

- The first load might take a few seconds to download and initialize the WASM module and model.
- The YOLO11n weights come from Ultralytics and are licensed under AGPL-3.0.
- Ensure your browser supports WebAssembly and has access to the camera.
