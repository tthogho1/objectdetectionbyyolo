use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;
use serde::Serialize;
use std::cell::RefCell;

mod yolo;

thread_local! {
    static MODEL: RefCell<Option<yolo::Model>> = RefCell::new(None);
}

#[derive(Serialize, Clone)]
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
