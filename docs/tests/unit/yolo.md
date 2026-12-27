# Unit test specification: yolo (`rust/src/yolo/`)

- Target: `Model`, SiLU, depthwise convolution, anchors, preprocessing, postprocessing
- Input: `docs/specs/detailed-design.md` 2-6
- Runner: cargo-test (`cd rust && cargo test --release`)

## 1. Test policy

- The raw outputs of both models are compared with the values Ultralytics gives for the same input. This finds mistakes in layer structure or padding more easily than checking parts one by one.
- Floating-point values are compared with a tolerance (coordinates 0.02 px, sum of class probabilities 0.001).
- Tests are in `mod tests` at the end of each file, and function names include the ID.

## 2. Test data policy

- Weights are read from `web/public/*.safetensors`. If they are still LFS pointers, the tests fail because the environment is not set up.
- The input for the reference values is a synthetic pattern (640×640) made with a formula. Expected values are literals in the tests, and no image files are used.

## 3. Test case list

| ID | Target | Aspect | Summary |
| --- | --- | --- | --- |
| UT-DWCONV-001 | DepthwiseConv3x3 | Equivalence | Gives the same result as Candle's grouped convolution |
| UT-SILU-001 | silu | Equivalence | The approximation matches the exact SiLU |
| UT-ANCHOR-001 | make_anchors | Output correctness | Coordinates of a non-square feature map are in row-major order |
| UT-PRE-001 | preprocess | Boundary value | Limits padding to a multiple of 32 |
| UT-POST-001 | postprocess | Normal value | Undoes the letterbox and applies the threshold and NMS |
| UT-V8-001 | Model (v8n) | Comparison with reference values | YOLOv8n output matches Ultralytics |
| UT-V11-001 | Model (11n) | Comparison with reference values | YOLO11n output matches Ultralytics |
| UT-MODEL-001 | Model::detect | Input validation | Both models load, and invalid sizes are rejected |
| UT-MODEL-002 | Model::load | Error case | Rejects an unknown type and weights that do not match the type |
| UT-MODEL-003 | Model::detect | Boundary value | Both models accept non-square input |

## 4. Test case details

### UT-DWCONV-001: Gives the same result as Candle's grouped convolution

- Target: DepthwiseConv3x3
- Aspect: Equivalence
- Precondition: input with 5 channels, 7×4, batch 2
- Steps: run Candle's `conv2d` (groups=5) and the custom implementation with the same weights
- Expected results:
  - The maximum difference is less than 0.00001

### UT-SILU-001: The approximation matches the exact SiLU

- Target: silu
- Aspect: Equivalence
- Precondition: inputs from -200 to 200 in steps of 0.01, and NaN
- Steps: compare with `x / (1 + exp(-x))` computed in f64
- Expected results:
  - The error is within relative 0.000002 + absolute 1e-9
  - NaN stays NaN

### UT-ANCHOR-001: Coordinates of a non-square feature map are in row-major order

- Target: make_anchors
- Aspect: Output correctness
- Precondition: feature maps of 2 rows × 3 columns, 1 row × 2 columns and 1 row × 1 column (strides 8 / 16 / 32)
- Steps: call `make_anchors`
- Expected results:
  - Coordinates are in the order (0.5, 0.5), (1.5, 0.5), (2.5, 0.5), (0.5, 1.5) …
  - Each stride is repeated for the number of elements in its map

### UT-PRE-001: Limits padding to a multiple of 32

- Target: preprocess
- Aspect: Boundary value
- Precondition: white images of 640×360, 640×480, 360×640, 64×64 and 2000×1
- Steps: call `preprocess`
- Expected results:
  - The long side is 640 and the short side is the scaled length rounded up to a multiple of 32
  - Padding is added almost equally on both sides (when the total is odd, the bottom/right gets 1 px more)
  - Only the padding is gray (114/255), and the image area is white (1.0)

### UT-POST-001: Undoes the letterbox and applies the threshold and NMS

- Target: postprocess
- Aspect: Normal value
- Precondition: a 320×180 image (12 px of padding at the top and bottom). Candidates are 2 person (overlapping), 1 bicycle in the same place and 1 below the threshold
- Steps: call `postprocess` (conf 0.25, IoU 0.45)
- Expected results:
  - 2 items, person and bicycle, are returned in order of confidence
  - The coordinates are [0.25, 0.25, 0.75, 0.75] relative to the original image

### UT-V8-001: YOLOv8n output matches Ultralytics

- Target: Model (v8n)
- Aspect: Comparison with reference values
- Precondition: `yolov8n.safetensors`, synthetic pattern
- Steps: run inference and compare 6 anchors with the reference values
- Expected results:
  - The shape is (1, 84, 8400)
  - The coordinates and the sum of class probabilities are within tolerance

### UT-V11-001: YOLO11n output matches Ultralytics

- Target: Model (11n)
- Aspect: Comparison with reference values
- Precondition: `yolo11n.safetensors`, synthetic pattern
- Steps: run inference and compare 6 anchors with the reference values
- Expected results:
  - The shape is (1, 84, 8400)
  - The coordinates and the sum of class probabilities are within tolerance

### UT-MODEL-001: Both models load, and invalid sizes are rejected

- Target: Model::detect
- Aspect: Input validation
- Precondition: the weights of both models
- Steps: call `detect` with a buffer that does not match the size, and with a uniform gray image
- Expected results:
  - A size mismatch gives an error
  - The uniform gray image gives 0 detections

### UT-MODEL-002: Rejects an unknown type and weights that do not match the type

- Target: Model::load
- Aspect: Error case
- Precondition: the YOLOv8n weights
- Steps: load them with the types `v5` and `11n`
- Expected results:
  - Both give an error

### UT-MODEL-003: Both models accept non-square input

- Target: Model::detect
- Aspect: Boundary value
- Precondition: the weights of both models
- Steps: call `detect` with images of 640×360, 360×640 and 2000×1
- Expected results:
  - No error occurs
