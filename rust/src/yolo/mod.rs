//! YOLO models on Candle (CPU). `Model` picks the network; pre- and
//! post-processing are shared.

mod blocks;
mod head;
mod image_ops;
mod v11;
mod v8;

use candle_core::{DType, Device, Module, Result, Tensor};
use candle_nn::VarBuilder;
use wasm_bindgen::prelude::*;

use crate::Detection;
use image_ops::COCO_CLASSES;

#[wasm_bindgen]
pub fn safetensors_get_tag(weights: &[u8], key: &str) -> String {
    match safetensors::SafeTensors::deserialize(weights) {
        Ok(st) => {
            let dbg = format!("{:#?}", st);
            if let Some(pos) = dbg.find(key) {
                if let Some(start) = dbg[pos..].find('{') {
                    let sidx = pos + start;
                    if let Some(end_rel) = dbg[sidx..].find('}') {
                        let meta = &dbg[sidx..sidx + end_rel + 1];
                        return meta.to_string();
                    }
                }
            }
            String::new()
        }
        Err(_) => String::new(),
    }
}

#[derive(Debug)]
pub enum Model {
    V8(v8::YoloV8),
    V11(v11::Yolo11),
}

impl Model {
    /// `model_type` is `"v8n"` or `"11n"` (see `ModelId` in web/src/types.ts).
    pub fn load(model_type: &str, weights: &[u8]) -> Result<Self> {
        let vb = VarBuilder::from_slice_safetensors(weights, DType::F32, &Device::Cpu)?;
        let num_classes = COCO_CLASSES.len();
        match model_type {
            "v8n" => Ok(Self::V8(v8::YoloV8::load(vb, num_classes)?)),
            "11n" => Ok(Self::V11(v11::Yolo11::load(vb, num_classes)?)),
            other => candle_core::bail!("Unknown model type: {other}"),
        }
    }

    fn forward(&self, xs: &Tensor) -> Result<Tensor> {
        match self {
            Self::V8(m) => m.forward(xs),
            Self::V11(m) => m.forward(xs),
        }
    }

    pub fn detect(
        &self,
        image_data: &[u8],
        width: u32,
        height: u32,
        conf_threshold: f32,
        iou_threshold: f32,
    ) -> Result<Vec<Detection>> {
        let (tensor, lb) = image_ops::preprocess(image_data, width, height)?;
        let pred = self.forward(&tensor)?;
        image_ops::postprocess(&pred, &lb, width, height, conf_threshold, iou_threshold)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn load(model_type: &str, file: &str) -> Model {
        let weights = std::fs::read(format!("../web/public/{file}"))
            .expect("model weights not found (run `git lfs pull`)");
        Model::load(model_type, &weights).expect("load failed")
    }

    /// Compares the raw output on a synthetic pattern with reference values.
    /// `expected` holds (anchor, [cx, cy, w, h], sum of class scores).
    fn assert_matches_reference(id: &str, model: &Model, expected: &[(usize, [f32; 4], f32)]) {
        let mut data = Vec::with_capacity(3 * 640 * 640);
        for c in 0..3 {
            for y in 0..640 {
                for x in 0..640 {
                    data.push(((c * 7 + y / 16 * 3 + x / 16 * 5) % 11) as f32 / 10.);
                }
            }
        }
        let input = Tensor::from_vec(data, (1, 3, 640, 640), &Device::Cpu).unwrap();
        let pred = model.forward(&input).unwrap();
        assert_eq!(pred.dims(), &[1, 84, 8400], "{id}");
        for (anchor, bbox, score_sum) in expected {
            let column = pred.squeeze(0).unwrap().narrow(1, *anchor, 1).unwrap();
            let column = column.flatten_all().unwrap().to_vec1::<f32>().unwrap();
            for (actual, expected) in column.iter().zip(bbox) {
                assert!(
                    (actual - expected).abs() < 0.02,
                    "{id}: anchor {anchor}: {actual} != {expected}"
                );
            }
            let sum: f32 = column[4..].iter().sum();
            assert!(
                (sum - score_sum).abs() < 1e-3,
                "{id}: anchor {anchor}: {sum} != {score_sum}"
            );
        }
    }

    // The expected values come from Ultralytics running the .pt checkpoint.

    #[test]
    fn ut_v8_001_matches_ultralytics() {
        assert_matches_reference(
            "UT-V8-001",
            &load("v8n", "yolov8n.safetensors"),
            &[
                (0, [8.7110, 8.7316, 17.1937, 17.3987], 0.000307),
                (3210, [86.9746, 331.9710, 20.5542, 95.9200], 0.000009),
                (6400, [67.5568, 17.5933, 134.8058, 35.3224], 0.000133),
                (7000, [8.8308, 285.9994, 17.6062, 334.5994], 0.000439),
                (8000, [106.1710, 44.3789, 209.7317, 85.6560], 0.000150),
                (8399, [561.1608, 577.0233, 157.9136, 127.3925], 0.000316),
            ],
        );
    }

    #[test]
    fn ut_v11_001_matches_ultralytics() {
        assert_matches_reference(
            "UT-V11-001",
            &load("11n", "yolo11n.safetensors"),
            &[
                (0, [8.2443, 6.1555, 16.5096, 12.0439], 0.000152),
                (3210, [90.1850, 323.6440, 116.1406, 54.3609], 0.000011),
                (6400, [10.3118, 10.9020, 19.7134, 19.6183], 0.000072),
                (7000, [7.8408, 265.0410, 16.6157, 325.5649], 0.000144),
                (8000, [28.4703, 109.2413, 57.8434, 222.7304], 0.000255),
                (8399, [563.4858, 605.6833, 174.5871, 75.6010], 0.000134),
            ],
        );
    }

    #[test]
    fn ut_model_001_loads_and_validates_input() {
        for (model_type, file) in [
            ("v8n", "yolov8n.safetensors"),
            ("11n", "yolo11n.safetensors"),
        ] {
            let model = load(model_type, file);
            assert!(
                model.detect(&[0u8; 100], 640, 480, 0.25, 0.45).is_err(),
                "UT-MODEL-001: {model_type}"
            );
            let gray = vec![114u8; 64 * 48 * 4];
            assert!(
                model.detect(&gray, 64, 48, 0.25, 0.45).unwrap().is_empty(),
                "UT-MODEL-001: {model_type}"
            );
        }
    }

    #[test]
    fn ut_model_003_accepts_non_square_input() {
        for (model_type, file) in [
            ("v8n", "yolov8n.safetensors"),
            ("11n", "yolo11n.safetensors"),
        ] {
            let model = load(model_type, file);
            for (w, h) in [(640, 360), (360, 640), (2000, 1)] {
                let gray = vec![114u8; (w * h * 4) as usize];
                let result = model.detect(&gray, w, h, 0.25, 0.45);
                assert!(result.is_ok(), "UT-MODEL-003: {model_type} {w}x{h}");
            }
        }
    }

    #[test]
    fn ut_model_002_rejects_unknown_type_and_wrong_weights() {
        let weights = std::fs::read("../web/public/yolov8n.safetensors").unwrap();
        assert!(Model::load("v5", &weights).is_err(), "UT-MODEL-002");
        assert!(Model::load("11n", &weights).is_err(), "UT-MODEL-002");
    }
}
