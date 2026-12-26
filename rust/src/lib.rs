use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;
use serde::{Deserialize, Serialize};
use std::cell::RefCell;

mod tracker;
mod yolo;

pub use tracker::Tracker;

thread_local! {
    static MODEL: RefCell<Option<yolo::Model>> = RefCell::new(None);
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Detection {
    pub bbox: [f32; 4],  // x1, y1, x2, y2 (normalized 0-1)
    pub label: String,
    pub confidence: f32,
}

/// Fetch the weights at `model_path` and make them the active model.
/// `model_type` is `"v8n"` or `"11n"`.
#[wasm_bindgen]
pub async fn init(model_path: &str, model_type: &str) -> Result<(), JsValue> {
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
    if !resp.ok() {
        return Err(JsValue::from_str(&format!("Failed to fetch {}: HTTP {}", model_path, resp.status())));
    }
    let data = wasm_bindgen_futures::JsFuture::from(resp.array_buffer()?).await?;
    let bytes = js_sys::Uint8Array::new(&data).to_vec();

    web_sys::console::log_1(&JsValue::from_str("[init] Loading model..."));
    let model = yolo::Model::load(model_type, &bytes)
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

/// Convert milliseconds since the Unix epoch into (year, month, day) using
/// Howard Hinnant's civil_from_days algorithm, avoiding a chrono/time dependency.
fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = (z - era * 146097) as u64; // [0, 146096]
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365; // [0, 399]
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100); // [0, 365]
    let mp = (5 * doy + 2) / 153; // [0, 11]
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32; // [1, 31]
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32; // [1, 12]
    let y = if m <= 2 { y + 1 } else { y };
    (y, m, d)
}

fn ms_to_zip_datetime(ms: f64) -> zip::DateTime {
    let secs = (ms / 1000.0).floor() as i64;
    let days = secs.div_euclid(86400);
    let rem = secs.rem_euclid(86400);
    let hour = (rem / 3600) as u8;
    let min = ((rem % 3600) / 60) as u8;
    let sec = (rem % 60) as u8;
    let (y, m, d) = civil_from_days(days);
    zip::DateTime::from_date_and_time(y.clamp(1980, 2107) as u16, m as u8, d as u8, hour, min, sec)
        .unwrap_or_default()
}

/// Bundle multiple already-encoded files (e.g. JPEG crops) into an
/// uncompressed (stored) ZIP archive, entirely in Rust/WASM. `data` is the
/// concatenation of every file's bytes in order; `lengths` gives each file's
/// byte length so the individual slices can be recovered, and `mtimes_ms`
/// gives each file's modified time as local wall-clock time encoded as epoch
/// milliseconds (the caller applies the UTC offset; ZIP times have no zone).
/// This mirrors `buildZip` in web/src/lib/zip.ts (fflate, level 0).
#[wasm_bindgen]
pub fn build_zip(
    names: Vec<String>,
    data: Vec<u8>,
    lengths: Vec<u32>,
    mtimes_ms: Vec<f64>,
) -> Result<Vec<u8>, JsValue> {
    if names.len() != lengths.len() || names.len() != mtimes_ms.len() {
        return Err(JsValue::from_str("names/lengths/mtimes_ms length mismatch"));
    }

    use std::io::{Cursor, Write};
    use zip::write::{SimpleFileOptions, ZipWriter};
    use zip::CompressionMethod;

    let mut buf = Cursor::new(Vec::new());
    {
        let mut zip = ZipWriter::new(&mut buf);
        let mut offset = 0usize;
        for i in 0..names.len() {
            let len = lengths[i] as usize;
            let end = offset
                .checked_add(len)
                .filter(|&end| end <= data.len())
                .ok_or_else(|| JsValue::from_str("data shorter than sum of lengths"))?;
            let chunk = &data[offset..end];
            offset = end;

            let options = SimpleFileOptions::default()
                .compression_method(CompressionMethod::Stored)
                .last_modified_time(ms_to_zip_datetime(mtimes_ms[i]));
            zip.start_file(&names[i], options)
                .map_err(|e| JsValue::from_str(&format!("zip start_file failed: {e}")))?;
            zip.write_all(chunk)
                .map_err(|e| JsValue::from_str(&format!("zip write failed: {e}")))?;
        }
        zip.finish()
            .map_err(|e| JsValue::from_str(&format!("zip finish failed: {e}")))?;
    }
    Ok(buf.into_inner())
}
