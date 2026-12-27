//! Model-independent pre- and post-processing: letterbox, decoding, NMS, labels.

use candle_core::{DType, Device, Result, Tensor};

use crate::Detection;

/// Long side of the model input.
const MODEL_SIZE: u32 = 640;
/// Largest stride of the networks: both input sides must be multiples of it.
const MAX_STRIDE: u32 = 32;

#[derive(Clone, Debug)]
pub struct Bbox {
    pub x1: f32,
    pub y1: f32,
    pub x2: f32,
    pub y2: f32,
    pub confidence: f32,
    pub class_id: usize,
}

pub const COCO_CLASSES: [&str; 80] = [
    "person",
    "bicycle",
    "car",
    "motorcycle",
    "airplane",
    "bus",
    "train",
    "truck",
    "boat",
    "traffic light",
    "fire hydrant",
    "stop sign",
    "parking meter",
    "bench",
    "bird",
    "cat",
    "dog",
    "horse",
    "sheep",
    "cow",
    "elephant",
    "bear",
    "zebra",
    "giraffe",
    "backpack",
    "umbrella",
    "handbag",
    "tie",
    "suitcase",
    "frisbee",
    "skis",
    "snowboard",
    "sports ball",
    "kite",
    "baseball bat",
    "baseball glove",
    "skateboard",
    "surfboard",
    "tennis racket",
    "bottle",
    "wine glass",
    "cup",
    "fork",
    "knife",
    "spoon",
    "bowl",
    "banana",
    "apple",
    "sandwich",
    "orange",
    "broccoli",
    "carrot",
    "hot dog",
    "pizza",
    "donut",
    "cake",
    "chair",
    "couch",
    "potted plant",
    "bed",
    "dining table",
    "toilet",
    "tv",
    "laptop",
    "mouse",
    "remote",
    "keyboard",
    "cell phone",
    "microwave",
    "oven",
    "toaster",
    "sink",
    "refrigerator",
    "book",
    "clock",
    "vase",
    "scissors",
    "teddy bear",
    "hair drier",
    "toothbrush",
];

/// Result of letterboxing: the resized+padded image plus the
/// parameters needed to map box coordinates back to the original image.
pub struct Letterbox {
    image: image::RgbImage,
    scale: f32,
    pad_x: f32,
    pad_y: f32,
}

/// Resize `img` to fit within `size` x `size` while preserving aspect ratio,
/// then pad each side with a neutral gray (114,114,114) up to a multiple of
/// `MAX_STRIDE`. Padding to the full square would only add inference time: the
/// networks are fully convolutional, so they accept any multiple of the stride
/// (Ultralytics calls this rectangular inference).
fn letterbox(img: &image::DynamicImage, size: u32) -> Letterbox {
    let (w, h) = (img.width() as f32, img.height() as f32);
    let scale = (size as f32 / w).min(size as f32 / h);
    let new_w = ((w * scale).round() as u32).max(1);
    let new_h = ((h * scale).round() as u32).max(1);

    let resized = img.resize_exact(new_w, new_h, image::imageops::FilterType::Triangle);
    let resized = resized.to_rgb8();

    let canvas_w = new_w.next_multiple_of(MAX_STRIDE);
    let canvas_h = new_h.next_multiple_of(MAX_STRIDE);
    let pad_x = ((canvas_w - new_w) / 2) as f32;
    let pad_y = ((canvas_h - new_h) / 2) as f32;

    let mut canvas = image::RgbImage::from_pixel(canvas_w, canvas_h, image::Rgb([114, 114, 114]));
    image::imageops::overlay(&mut canvas, &resized, pad_x as i64, pad_y as i64);

    Letterbox {
        image: canvas,
        scale,
        pad_x,
        pad_y,
    }
}

/// Letterbox an RGBA frame into a `(1, 3, height, width)` tensor scaled to 0-1.
pub fn preprocess(image_data: &[u8], width: u32, height: u32) -> Result<(Tensor, Letterbox)> {
    let buffer: image::RgbaImage = image::ImageBuffer::from_raw(width, height, image_data.to_vec())
        .ok_or_else(|| {
            candle_core::Error::Msg("Failed to create image buffer from raw data".to_string())
        })?;
    let lb = letterbox(&image::DynamicImage::ImageRgba8(buffer), MODEL_SIZE);
    let (w, h) = (lb.image.width() as usize, lb.image.height() as usize);
    let tensor = Tensor::from_slice(lb.image.as_raw(), (h, w, 3), &Device::Cpu)?
        .permute((2, 0, 1))?
        .to_dtype(DType::F32)?
        .affine(1. / 255., 0.)?
        .unsqueeze(0)?;
    Ok((tensor, lb))
}

/// Turn the raw head output into detections normalized to the original image.
pub fn postprocess(
    pred: &Tensor,
    lb: &Letterbox,
    width: u32,
    height: u32,
    conf_threshold: f32,
    iou_threshold: f32,
) -> Result<Vec<Detection>> {
    let pred = pred.squeeze(0)?; // (4 + classes, anchors)
    let (_, anchors) = pred.dims2()?;
    let data = pred.flatten_all()?.to_vec1::<f32>()?;
    let (boxes, scores) = data.split_at(4 * anchors);

    // Best class per anchor, scanning class by class to stay cache friendly.
    let mut best = vec![(0usize, f32::NEG_INFINITY); anchors];
    for (class_id, scores) in scores.chunks_exact(anchors).enumerate() {
        for (best, &score) in best.iter_mut().zip(scores) {
            if score > best.1 {
                *best = (class_id, score);
            }
        }
    }

    // Undo the letterbox transform: remove padding, then undo the scale,
    // finally normalize against the original image dimensions (not the
    // model input).
    let to_x = |x: f32| ((x - lb.pad_x) / lb.scale / width as f32).clamp(0.0, 1.0);
    let to_y = |y: f32| ((y - lb.pad_y) / lb.scale / height as f32).clamp(0.0, 1.0);
    let bboxes = best
        .into_iter()
        .enumerate()
        .filter(|(_, (_, confidence))| *confidence >= conf_threshold)
        .map(|(i, (class_id, confidence))| {
            let at = |row: usize| boxes[row * anchors + i];
            let (cx, cy, w, h) = (at(0), at(1), at(2), at(3));
            Bbox {
                x1: to_x(cx - w / 2.),
                y1: to_y(cy - h / 2.),
                x2: to_x(cx + w / 2.),
                y2: to_y(cy + h / 2.),
                confidence,
                class_id,
            }
        })
        .collect::<Vec<_>>();

    Ok(non_max_suppression(&bboxes, iou_threshold)
        .into_iter()
        .map(|b| Detection {
            bbox: [b.x1, b.y1, b.x2, b.y2],
            label: COCO_CLASSES
                .get(b.class_id)
                .unwrap_or(&"Unknown")
                .to_string(),
            confidence: b.confidence,
        })
        .collect())
}

fn iou(b1: &Bbox, b2: &Bbox) -> f32 {
    let x1 = b1.x1.max(b2.x1);
    let y1 = b1.y1.max(b2.y1);
    let x2 = b1.x2.min(b2.x2);
    let y2 = b1.y2.min(b2.y2);

    if x2 < x1 || y2 < y1 {
        return 0.0;
    }

    let intersection = (x2 - x1) * (y2 - y1);
    let b1_area = (b1.x2 - b1.x1) * (b1.y2 - b1.y1);
    let b2_area = (b2.x2 - b2.x1) * (b2.y2 - b2.y1);

    intersection / (b1_area + b2_area - intersection)
}

fn non_max_suppression(bboxes: &[Bbox], threshold: f32) -> Vec<Bbox> {
    let mut bboxes = bboxes.to_vec();
    bboxes.sort_by(|a, b| b.confidence.partial_cmp(&a.confidence).unwrap());

    let mut selected = Vec::new();
    let mut active = vec![true; bboxes.len()];

    for i in 0..bboxes.len() {
        if !active[i] {
            continue;
        }
        selected.push(bboxes[i].clone());
        for j in (i + 1)..bboxes.len() {
            if active[j]
                && bboxes[i].class_id == bboxes[j].class_id
                && iou(&bboxes[i], &bboxes[j]) > threshold
            {
                active[j] = false;
            }
        }
    }
    selected
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ut_pre_001_pads_only_to_the_stride() {
        for ((w, h), (in_w, in_h), (pad_x, pad_y)) in [
            ((640, 360), (640, 384), (0., 12.)),
            ((640, 480), (640, 480), (0., 0.)),
            ((360, 640), (384, 640), (12., 0.)),
            ((64, 64), (640, 640), (0., 0.)),
            ((2000, 1), (640, 32), (0., 15.)),
        ] {
            let frame = vec![255; (w * h * 4) as usize];
            let (tensor, lb) = preprocess(&frame, w, h).unwrap();
            assert_eq!(tensor.dims(), &[1, 3, in_h, in_w], "UT-PRE-001: {w}x{h}");
            assert_eq!((lb.pad_x, lb.pad_y), (pad_x, pad_y), "UT-PRE-001: {w}x{h}");

            // The white image must sit exactly where the padding says it does.
            let (left, top) = (pad_x as usize, pad_y as usize);
            let scale = 640. / w.max(h) as f32;
            let right = left + ((w as f32 * scale).round() as usize).max(1);
            let bottom = top + ((h as f32 * scale).round() as usize).max(1);
            let red = tensor.get(0).unwrap().get(0).unwrap();
            for (y, row) in red.to_vec2::<f32>().unwrap().iter().enumerate() {
                for (x, value) in row.iter().enumerate() {
                    let inside = (left..right).contains(&x) && (top..bottom).contains(&y);
                    let expected = if inside { 1. } else { 114. / 255. };
                    assert!(
                        (value - expected).abs() < 1e-5,
                        "UT-PRE-001: {w}x{h} at ({x}, {y}): {value} != {expected}"
                    );
                }
            }
        }
    }

    #[test]
    fn ut_post_001_decodes_undoes_letterbox_and_suppresses() {
        // 320x180 frame: scale 2, 12 px of padding above and below.
        let (_, lb) = preprocess(&vec![0; 320 * 180 * 4], 320, 180).unwrap();
        // Anchors: box A, overlapping A (weaker), same place but other class, below threshold.
        let rows: [[f32; 4]; 6] = [
            [320., 324., 320., 320.], // cx
            [192., 192., 192., 192.], // cy
            [320., 320., 320., 320.], // w
            [180., 180., 180., 180.], // h
            [0.9, 0.8, 0.1, 0.2],     // person
            [0.1, 0.1, 0.7, 0.1],     // bicycle
        ];
        let pred = Tensor::from_vec(rows.concat(), (1, 6, 4), &Device::Cpu).unwrap();
        let out = postprocess(&pred, &lb, 320, 180, 0.25, 0.45).unwrap();
        let labels: Vec<_> = out.iter().map(|d| d.label.as_str()).collect();
        assert_eq!(labels, ["person", "bicycle"], "UT-POST-001");
        for (actual, expected) in out[0].bbox.iter().zip([0.25, 0.25, 0.75, 0.75]) {
            assert!(
                (actual - expected).abs() < 1e-5,
                "UT-POST-001: {:?}",
                out[0].bbox
            );
        }
    }
}
