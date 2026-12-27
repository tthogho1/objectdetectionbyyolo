//! Anchor-free detection head shared by YOLOv8 and YOLO11.

use candle_core::{DType, IndexOp, Module, Result, Tensor, D};
use candle_nn::{conv2d, conv2d_no_bias, Conv2d, VarBuilder};

use super::blocks::ConvBlock;

/// Number of distribution bins per box side.
const REG_MAX: usize = 16;

#[derive(Debug)]
struct Dfl {
    conv: Conv2d,
    reg_max: usize,
}

impl Dfl {
    fn load(vb: VarBuilder, reg_max: usize) -> Result<Self> {
        let conv = conv2d_no_bias(reg_max, 1, 1, Default::default(), vb.pp("conv"))?;
        Ok(Self { conv, reg_max })
    }
}

impl Module for Dfl {
    fn forward(&self, xs: &Tensor) -> Result<Tensor> {
        let (b_sz, _channels, anchors) = xs.dims3()?;
        let xs = xs
            .reshape((b_sz, 4, self.reg_max, anchors))?
            .transpose(2, 1)?;
        let xs = candle_nn::ops::softmax(&xs, 1)?;
        self.conv.forward(&xs)?.reshape((b_sz, 4, anchors))
    }
}

fn make_anchors(
    xs0: &Tensor,
    xs1: &Tensor,
    xs2: &Tensor,
    (s0, s1, s2): (usize, usize, usize),
    grid_cell_offset: f64,
) -> Result<(Tensor, Tensor)> {
    let dev = xs0.device();
    let mut anchor_points = vec![];
    let mut stride_tensor = vec![];
    for (xs, stride) in [(xs0, s0), (xs1, s1), (xs2, s2)] {
        // xs is only used to extract the h and w dimensions.
        let (_, _, h, w) = xs.dims4()?;
        let sx = (Tensor::arange(0, w as u32, dev)?.to_dtype(DType::F32)? + grid_cell_offset)?;
        let sy = (Tensor::arange(0, h as u32, dev)?.to_dtype(DType::F32)? + grid_cell_offset)?;
        let sx = sx
            .reshape((1, sx.elem_count()))?
            .repeat((h, 1))?
            .flatten_all()?;
        let sy = sy
            .reshape((sy.elem_count(), 1))?
            .repeat((1, w))?
            .flatten_all()?;
        anchor_points.push(Tensor::stack(&[&sx, &sy], D::Minus1)?);
        stride_tensor.push((Tensor::ones(h * w, DType::F32, dev)? * stride as f64)?);
    }
    let anchor_points = Tensor::cat(anchor_points.as_slice(), 0)?;
    let stride_tensor = Tensor::cat(stride_tensor.as_slice(), 0)?.unsqueeze(1)?;
    Ok((anchor_points, stride_tensor))
}

fn dist2bbox(distance: &Tensor, anchor_points: &Tensor) -> Result<Tensor> {
    let chunks = distance.chunk(2, 1)?;
    let lt = &chunks[0];
    let rb = &chunks[1];
    let x1y1 = anchor_points.sub(lt)?;
    let x2y2 = anchor_points.add(rb)?;
    let c_xy = ((&x1y1 + &x2y2)? * 0.5)?;
    let wh = (&x2y2 - &x1y1)?;
    Tensor::cat(&[c_xy, wh], 1)
}

/// A stack of conv blocks followed by a plain 1x1 output convolution.
#[derive(Debug)]
struct Branch {
    convs: Vec<ConvBlock>,
    out: Conv2d,
}

impl Branch {
    fn load(vb: VarBuilder, convs: Vec<ConvBlock>, hidden: usize, out: usize) -> Result<Self> {
        let out = conv2d(hidden, out, 1, Default::default(), vb.pp("2"))?;
        Ok(Self { convs, out })
    }
}

impl Module for Branch {
    fn forward(&self, xs: &Tensor) -> Result<Tensor> {
        let mut xs = xs.clone();
        for conv in &self.convs {
            xs = conv.forward(&xs)?;
        }
        self.out.forward(&xs)
    }
}

/// How the classification branch is built; everything else is identical.
#[derive(Clone, Copy, Debug)]
pub enum ClassBranch {
    /// Two 3x3 convolutions (YOLOv8).
    Standard,
    /// Two depthwise 3x3 + pointwise 1x1 pairs (YOLO11).
    DepthwiseSeparable,
}

#[derive(Debug)]
pub struct DetectionHead {
    dfl: Dfl,
    boxes: Vec<Branch>,
    classes: Vec<Branch>,
    no: usize,
}

impl DetectionHead {
    /// `filters` are the channel counts of the three feature maps (strides 8, 16, 32).
    pub fn load(vb: VarBuilder, nc: usize, filters: [usize; 3], kind: ClassBranch) -> Result<Self> {
        let dfl = Dfl::load(vb.pp("dfl"), REG_MAX)?;
        let c_box = usize::max(filters[0] / 4, REG_MAX * 4);
        let c_cls = usize::max(filters[0], nc);
        let mut boxes = Vec::with_capacity(3);
        let mut classes = Vec::with_capacity(3);
        for (i, &c) in filters.iter().enumerate() {
            let vb_box = vb.pp(format!("cv2.{i}"));
            let convs = vec![
                ConvBlock::load(vb_box.pp("0"), c, c_box, 3, 1)?,
                ConvBlock::load(vb_box.pp("1"), c_box, c_box, 3, 1)?,
            ];
            boxes.push(Branch::load(vb_box, convs, c_box, 4 * REG_MAX)?);

            let vb_cls = vb.pp(format!("cv3.{i}"));
            let convs = match kind {
                ClassBranch::Standard => vec![
                    ConvBlock::load(vb_cls.pp("0"), c, c_cls, 3, 1)?,
                    ConvBlock::load(vb_cls.pp("1"), c_cls, c_cls, 3, 1)?,
                ],
                ClassBranch::DepthwiseSeparable => vec![
                    ConvBlock::load_depthwise(vb_cls.pp("0.0"), c, true)?,
                    ConvBlock::load(vb_cls.pp("0.1"), c, c_cls, 1, 1)?,
                    ConvBlock::load_depthwise(vb_cls.pp("1.0"), c_cls, true)?,
                    ConvBlock::load(vb_cls.pp("1.1"), c_cls, c_cls, 1, 1)?,
                ],
            };
            classes.push(Branch::load(vb_cls, convs, c_cls, nc)?);
        }
        Ok(Self {
            dfl,
            boxes,
            classes,
            no: nc + 4 * REG_MAX,
        })
    }

    /// Returns `(batch, 4 + classes, anchors)`: box as cx, cy, w, h in input
    /// pixels, then the class probabilities.
    pub fn forward(&self, features: [&Tensor; 3]) -> Result<Tensor> {
        let mut outs = Vec::with_capacity(3);
        for (i, xs) in features.into_iter().enumerate() {
            outs.push(Tensor::cat(
                &[self.boxes[i].forward(xs)?, self.classes[i].forward(xs)?],
                1,
            )?);
        }
        let (anchors, strides) = make_anchors(&outs[0], &outs[1], &outs[2], (8, 16, 32), 0.5)?;
        let anchors = anchors.transpose(0, 1)?.unsqueeze(0)?;
        let strides = strides.transpose(0, 1)?;

        let flat = outs
            .iter()
            .map(|xs| {
                let d = xs.dim(0)?;
                xs.reshape((d, self.no, xs.elem_count() / (d * self.no)))
            })
            .collect::<Result<Vec<_>>>()?;
        let x_cat = Tensor::cat(&flat, 2)?;
        let boxes = x_cat.i((.., ..4 * REG_MAX))?;
        let classes = x_cat.i((.., 4 * REG_MAX..))?;

        let boxes = dist2bbox(&self.dfl.forward(&boxes)?, &anchors)?.broadcast_mul(&strides)?;
        Tensor::cat(&[boxes, candle_nn::ops::sigmoid(&classes)?], 1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use candle_core::Device;

    #[test]
    fn ut_anchor_001_orders_non_square_grid_by_row() {
        let map = |h, w| Tensor::zeros((1, 1, h, w), DType::F32, &Device::Cpu).unwrap();
        let (points, strides) =
            make_anchors(&map(2, 3), &map(1, 2), &map(1, 1), (8, 16, 32), 0.5).unwrap();
        assert_eq!(
            points.to_vec2::<f32>().unwrap(),
            [
                // 2 rows x 3 columns, as (x, y)
                [0.5, 0.5],
                [1.5, 0.5],
                [2.5, 0.5],
                [0.5, 1.5],
                [1.5, 1.5],
                [2.5, 1.5],
                // 1 x 2
                [0.5, 0.5],
                [1.5, 0.5],
                // 1 x 1
                [0.5, 0.5],
            ],
            "UT-ANCHOR-001"
        );
        assert_eq!(
            strides.flatten_all().unwrap().to_vec1::<f32>().unwrap(),
            [8., 8., 8., 8., 8., 8., 16., 16., 32.],
            "UT-ANCHOR-001"
        );
    }
}
