use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;
use serde::{Deserialize, Serialize};
use std::cell::RefCell;

mod tracker;
mod yolo;

pub use tracker::Tracker;

thread_local! {
    static MODEL: RefCell<Option<yolo::YoloV8>> = RefCell::new(None);
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Detection {
    pub bbox: [f32; 4],  // x1, y1, x2, y2 (normalized 0-1)
    pub label: String,
    pub confidence: f32,
}

#[wasm_bindgen]
pub async fn init(model_path: &str) -> Result<(), JsValue> {
    console_error_panic_hook::set_once();
    web_sys::console::log_1(&JsValue::from_str(&format!("[init] model_path: {}", model_path)));
    web_sys::console::log_1(&JsValue::from_str("[init] Fetching model..."));
    
    let global = js_sys::global();
    let resp_value = if let Ok(window) = global.clone().dyn_into::<web_sys::Window>() {
        wasm_bindgen_futures::JsFuture::from(window.fetch_with_str(model_path)).await?
    } else if let Ok(worker) = global.dyn_into::<web_sys::WorkerGlobalScope>() {
        wasm_bindgen_futures::JsFuture::from(worker.fetch_with_str(model_path)).await?
    } else {
        web_sys::console::log_1(&JsValue::from_str(&format!("[init:Err] model_path: {}", model_path)));
        web_sys::console::log_1(&JsValue::from_str("[init] No window or worker global scope"));
        return Err(JsValue::from_str("No window or worker global scope"));
    };

    web_sys::console::log_1(&JsValue::from_str("[init] Model fetched, reading array buffer..."));
    let resp: web_sys::Response = resp_value.dyn_into()?;
    let data = wasm_bindgen_futures::JsFuture::from(resp.array_buffer()?).await?;
    let bytes = js_sys::Uint8Array::new(&data).to_vec();

    web_sys::console::log_1(&JsValue::from_str("[init] Loading model..."));
    let model = yolo::YoloV8::load(&bytes)
        .map_err(|e| {
            web_sys::console::log_1(&JsValue::from_str(&format!("[init:Err] model load failed: {}", e)));
            JsValue::from_str(&e.to_string())
        })?;
    MODEL.with(|m| *m.borrow_mut() = Some(model));
    web_sys::console::log_1(&JsValue::from_str("[init] Model loaded successfully."));
    Ok(())
}

#[wasm_bindgen]
pub fn detect(image_data: Vec<u8>, width: u32, height: u32) -> Result<JsValue, JsValue> {
    let detections = MODEL.with(|m| -> Result<Vec<Detection>, JsValue> {
        let model_ref = m.borrow();
        let model = model_ref.as_ref().ok_or_else(|| JsValue::from_str("Model not initialized"))?;
        model
            .detect(&image_data, width, height, 0.25, 0.45)
            .map_err(|e| JsValue::from_str(&e.to_string()))
    })?;
    serde_wasm_bindgen::to_value(&detections).map_err(|e| JsValue::from_str(&e.to_string()))
}

/// Convert a normalized axis range [lo, hi] into a pixel start/length pair,
/// mirroring `axisToPixels` in web/src/lib/detection.ts so crop geometry
/// stays consistent whether computed in JS or here.
fn axis_to_pixels(lo: f32, hi: f32, size: u32) -> (u32, u32) {
    let size_f = size as f32;
    let mut start = (lo * size_f).floor() as i64;
    let len = ((hi * size_f).ceil() as i64 - start).max(1);
    if start + len > size as i64 {
        start = (size as i64 - len).max(0);
    }
    let start = start.max(0) as u32;
    let len = (len as u32).min(size.saturating_sub(start)).max(1);
    (start, len)
}

/// Crop `bbox` (normalized [x1, y1, x2, y2]) out of a raw RGBA buffer and
/// encode the result as a JPEG, returning the encoded bytes. This moves the
/// per-detection crop + encode work (previously done via OffscreenCanvas in
/// JS) into Rust/WASM so it runs faster and off the JS GC.
#[wasm_bindgen]
pub fn crop_to_jpeg(
    image_data: Vec<u8>,
    width: u32,
    height: u32,
    bbox: Vec<f32>,
    quality: u8,
) -> Result<Vec<u8>, JsValue> {
    if bbox.len() != 4 {
        return Err(JsValue::from_str("bbox must have exactly 4 elements"));
    }
    let (x1, y1, x2, y2) = (
        bbox[0].clamp(0.0, 1.0),
        bbox[1].clamp(0.0, 1.0),
        bbox[2].clamp(0.0, 1.0),
        bbox[3].clamp(0.0, 1.0),
    );
    let (x1, x2) = (x1.min(x2), x1.max(x2));
    let (y1, y2) = (y1.min(y2), y1.max(y2));

    let img_buffer: image::ImageBuffer<image::Rgba<u8>, Vec<u8>> =
        image::ImageBuffer::from_raw(width, height, image_data)
            .ok_or_else(|| JsValue::from_str("Failed to create image buffer from raw data"))?;

    let (sx, sw) = axis_to_pixels(x1, x2, width);
    let (sy, sh) = axis_to_pixels(y1, y2, height);

    let cropped = image::imageops::crop_imm(&img_buffer, sx, sy, sw, sh).to_image();

    let mut out = Vec::new();
    {
        let mut encoder =
            image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, quality);
        encoder
            .encode_image(&image::DynamicImage::ImageRgba8(cropped))
            .map_err(|e| JsValue::from_str(&format!("JPEG encode failed: {}", e)))?;
    }

    Ok(out)
}

