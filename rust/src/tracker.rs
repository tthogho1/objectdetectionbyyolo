use crate::Detection;
use wasm_bindgen::prelude::*;

#[derive(Clone)]
struct Track {
    #[allow(dead_code)]
    track_id: u32,
    label: String,
    bbox: [f32; 4],
    missed_frames: u32,
}

fn bbox_iou(a: &[f32; 4], b: &[f32; 4]) -> f32 {
    let ix = (a[2].min(b[2]) - a[0].max(b[0])).max(0.0);
    let iy = (a[3].min(b[3]) - a[1].max(b[1])).max(0.0);
    let inter = ix * iy;
    let area_a = (a[2] - a[0]).max(0.0) * (a[3] - a[1]).max(0.0);
    let area_b = (b[2] - b[0]).max(0.0) * (b[3] - b[1]).max(0.0);
    let union = area_a + area_b - inter;
    if union > 0.0 {
        inter / union
    } else {
        0.0
    }
}

/// Minimal IoU-based multi-object tracker, ported from `web/src/lib/tracker.ts`.
/// Kept as a stateful WASM object (one instance per worker) so the hot
/// per-frame matching loop runs natively instead of in JS.
#[wasm_bindgen]
pub struct Tracker {
    tracks: Vec<Track>,
    next_track_id: u32,
    iou_threshold: f32,
    max_missed: u32,
}

#[wasm_bindgen]
impl Tracker {
    #[wasm_bindgen(constructor)]
    pub fn new(iou_threshold: f32, max_missed: u32) -> Tracker {
        Tracker {
            tracks: Vec::new(),
            next_track_id: 1,
            iou_threshold,
            max_missed,
        }
    }

    /// Update tracks with this frame's detections. Returns the detections
    /// that started a new track (i.e. newly appeared objects), in input order.
    pub fn update(&mut self, dets: JsValue) -> Result<JsValue, JsValue> {
        let dets: Vec<Detection> = serde_wasm_bindgen::from_value(dets)
            .map_err(|e| JsValue::from_str(&format!("invalid detections: {e}")))?;

        let mut pairs: Vec<(usize, usize, f32)> = Vec::new();
        for (t, track) in self.tracks.iter().enumerate() {
            for (d, det) in dets.iter().enumerate() {
                if det.label != track.label {
                    continue;
                }
                let score = bbox_iou(&track.bbox, &det.bbox);
                if score >= self.iou_threshold {
                    pairs.push((t, d, score));
                }
            }
        }
        pairs.sort_by(|a, b| b.2.partial_cmp(&a.2).unwrap_or(std::cmp::Ordering::Equal));

        let mut track_used = vec![false; self.tracks.len()];
        let mut det_used = vec![false; dets.len()];
        for (t, d, _score) in pairs {
            if track_used[t] || det_used[d] {
                continue;
            }
            track_used[t] = true;
            det_used[d] = true;
            self.tracks[t].bbox = dets[d].bbox;
            self.tracks[t].missed_frames = 0;
        }

        for (t, track) in self.tracks.iter_mut().enumerate() {
            if !track_used[t] {
                track.missed_frames += 1;
            }
        }
        let max_missed = self.max_missed;
        self.tracks.retain(|track| track.missed_frames < max_missed);

        let mut appeared = Vec::new();
        for (d, det) in dets.iter().enumerate() {
            if det_used[d] {
                continue;
            }
            self.tracks.push(Track {
                track_id: self.next_track_id,
                label: det.label.clone(),
                bbox: det.bbox,
                missed_frames: 0,
            });
            self.next_track_id += 1;
            appeared.push(det.clone());
        }

        serde_wasm_bindgen::to_value(&appeared).map_err(|e| JsValue::from_str(&e.to_string()))
    }

    /// Drop tracks whose class is no longer a target.
    pub fn prune(&mut self, labels: JsValue) -> Result<(), JsValue> {
        let labels: Vec<String> = serde_wasm_bindgen::from_value(labels)
            .map_err(|e| JsValue::from_str(&format!("invalid labels: {e}")))?;
        self.tracks.retain(|track| labels.iter().any(|l| l == &track.label));
        Ok(())
    }

    pub fn reset(&mut self) {
        self.tracks.clear();
    }

    #[wasm_bindgen(getter)]
    pub fn size(&self) -> usize {
        self.tracks.len()
    }
}
