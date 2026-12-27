//! Building blocks shared by the YOLO variants.

use candle_core::{Module, Result, Tensor};
use candle_nn::{batch_norm, conv2d_no_bias, Conv2d, Conv2dConfig, VarBuilder};

/// Conv + batch norm (+ SiLU). The batch norm is folded into the convolution
/// weights at load time, so inference only pays for the convolution.
#[derive(Debug)]
pub struct ConvBlock {
    conv: Conv,
    act: bool,
}

#[derive(Debug)]
enum Conv {
    Standard(Conv2d),
    Depthwise(DepthwiseConv3x3),
}

impl ConvBlock {
    /// `k`x`k` convolution with "same" padding, followed by SiLU.
    pub fn load(vb: VarBuilder, c1: usize, c2: usize, k: usize, stride: usize) -> Result<Self> {
        let conv = load_fused(vb, c1, c2, k, stride, 1)?;
        Ok(Self {
            conv: Conv::Standard(conv),
            act: true,
        })
    }

    /// 1x1 convolution without activation.
    pub fn load_linear(vb: VarBuilder, c1: usize, c2: usize) -> Result<Self> {
        let conv = load_fused(vb, c1, c2, 1, 1, 1)?;
        Ok(Self {
            conv: Conv::Standard(conv),
            act: false,
        })
    }

    /// 3x3 depthwise convolution, stride 1.
    pub fn load_depthwise(vb: VarBuilder, c: usize, act: bool) -> Result<Self> {
        let conv = DepthwiseConv3x3::new(&load_fused(vb, c, c, 3, 1, c)?)?;
        Ok(Self {
            conv: Conv::Depthwise(conv),
            act,
        })
    }
}

fn load_fused(
    vb: VarBuilder,
    c1: usize,
    c2: usize,
    k: usize,
    stride: usize,
    groups: usize,
) -> Result<Conv2d> {
    let cfg = Conv2dConfig {
        padding: k / 2,
        stride,
        groups,
        dilation: 1,
    };
    let conv = conv2d_no_bias(c1, c2, k, cfg, vb.pp("conv"))?;
    conv.absorb_bn(&batch_norm(c2, 1e-3, vb.pp("bn"))?)
}

impl Module for ConvBlock {
    fn forward(&self, xs: &Tensor) -> Result<Tensor> {
        let xs = match &self.conv {
            Conv::Standard(conv) => conv.forward(xs)?,
            Conv::Depthwise(conv) => conv.forward(xs)?,
        };
        if self.act {
            silu(&xs)
        } else {
            Ok(xs)
        }
    }
}

/// SiLU, `x / (1 + exp(-x))`.
///
/// Candle calls the scalar `expf` for every element, which took about a fifth
/// of the inference time. This version has no calls or branches, so the
/// compiler vectorizes it, and host tests cover the same code as the browser.
fn silu(xs: &Tensor) -> Result<Tensor> {
    let mut data = xs.flatten_all()?.to_vec1::<f32>()?;
    for x in data.iter_mut() {
        *x /= 1. + exp_approx(-*x);
    }
    Tensor::from_vec(data, xs.shape(), xs.device())
}

/// Approximates `exp(x)` to about single precision for small `|x|`, saturating
/// at 2^-126 and 2^126.
#[inline(always)]
fn exp_approx(x: f32) -> f32 {
    // exp(x) = 2^t = 2^floor(t) * 2^fract(t)
    let t = (x * std::f32::consts::LOG2_E).clamp(-126., 126.);
    let floor = t.floor();
    let f = t - floor;
    // Minimax polynomial for 2^f on [0, 1).
    let mut p = 1.877_576_7e-3;
    p = p * f + 8.989_34e-3;
    p = p * f + 5.582_631_8e-2;
    p = p * f + 2.401_536_1e-1;
    p = p * f + 6.931_530_8e-1;
    p = p * f + 9.999_999_4e-1;
    // Multiply by 2^floor by adding to the exponent bits.
    f32::from_bits(p.to_bits().wrapping_add(((floor as i32) << 23) as u32))
}

/// 3x3 depthwise convolution (stride 1, padding 1).
///
/// Candle's CPU backend runs grouped convolutions as one full `conv2d` per
/// group, which is very slow with one group per channel, so this works on the
/// raw buffers instead.
#[derive(Debug)]
struct DepthwiseConv3x3 {
    kernels: Vec<[f32; 9]>,
    bias: Vec<f32>,
}

impl DepthwiseConv3x3 {
    fn new(conv: &Conv2d) -> Result<Self> {
        let weight = conv.weight().flatten_all()?.to_vec1::<f32>()?;
        let kernels = weight
            .chunks_exact(9)
            .map(|k| std::array::from_fn(|i| k[i]))
            .collect::<Vec<[f32; 9]>>();
        let bias = match conv.bias() {
            Some(bias) => bias.to_vec1::<f32>()?,
            None => vec![0.; kernels.len()],
        };
        Ok(Self { kernels, bias })
    }
}

impl Module for DepthwiseConv3x3 {
    fn forward(&self, xs: &Tensor) -> Result<Tensor> {
        let (b, c, h, w) = xs.dims4()?;
        if c != self.kernels.len() {
            candle_core::bail!(
                "depthwise conv expects {} channels, got {c}",
                self.kernels.len()
            );
        }
        let src = xs.flatten_all()?.to_vec1::<f32>()?;
        let mut dst = vec![0f32; src.len()];
        // One channel with a zero border, reused for every channel.
        let pw = w + 2;
        let mut padded = vec![0f32; pw * (h + 2)];
        for (i, (src, dst)) in src
            .chunks_exact(h * w)
            .zip(dst.chunks_exact_mut(h * w))
            .enumerate()
        {
            let k = &self.kernels[i % c];
            let bias = self.bias[i % c];
            for (y, row) in src.chunks_exact(w).enumerate() {
                let start = (y + 1) * pw + 1;
                padded[start..start + w].copy_from_slice(row);
            }
            for (y, out) in dst.chunks_exact_mut(w).enumerate() {
                let rows = &padded[y * pw..(y + 3) * pw];
                let (r0, rest) = rows.split_at(pw);
                let (r1, r2) = rest.split_at(pw);
                // Fixed-length slices let the compiler drop bounds checks and vectorize.
                let (a0, a1, a2) = (&r0[..w], &r0[1..w + 1], &r0[2..w + 2]);
                let (b0, b1, b2) = (&r1[..w], &r1[1..w + 1], &r1[2..w + 2]);
                let (c0, c1, c2) = (&r2[..w], &r2[1..w + 1], &r2[2..w + 2]);
                for x in 0..w {
                    out[x] = bias
                        + k[0] * a0[x]
                        + k[1] * a1[x]
                        + k[2] * a2[x]
                        + k[3] * b0[x]
                        + k[4] * b1[x]
                        + k[5] * b2[x]
                        + k[6] * c0[x]
                        + k[7] * c1[x]
                        + k[8] * c2[x];
                }
            }
        }
        Tensor::from_vec(dst, (b, c, h, w), xs.device())
    }
}

/// Two 3x3 convolutions with an optional residual connection.
#[derive(Debug)]
pub struct Bottleneck {
    cv1: ConvBlock,
    cv2: ConvBlock,
    residual: bool,
}

impl Bottleneck {
    /// `hidden` is the channel count between the two convolutions.
    pub fn load(vb: VarBuilder, c: usize, hidden: usize, residual: bool) -> Result<Self> {
        let cv1 = ConvBlock::load(vb.pp("cv1"), c, hidden, 3, 1)?;
        let cv2 = ConvBlock::load(vb.pp("cv2"), hidden, c, 3, 1)?;
        Ok(Self { cv1, cv2, residual })
    }
}

impl Module for Bottleneck {
    fn forward(&self, xs: &Tensor) -> Result<Tensor> {
        let ys = self.cv2.forward(&self.cv1.forward(xs)?)?;
        if self.residual {
            xs + ys
        } else {
            Ok(ys)
        }
    }
}

/// Cross-stage block: splits the input in two and feeds one half through a
/// chain of `M`, concatenating every intermediate result (C2f in YOLOv8, C3k2
/// in YOLO11).
#[derive(Debug)]
pub struct C2f<M> {
    cv1: ConvBlock,
    cv2: ConvBlock,
    blocks: Vec<M>,
}

impl<M: Module> C2f<M> {
    /// `hidden` is the channel count each of the `blocks` works on.
    pub fn load(
        vb: VarBuilder,
        c1: usize,
        c2: usize,
        hidden: usize,
        blocks: Vec<M>,
    ) -> Result<Self> {
        let cv1 = ConvBlock::load(vb.pp("cv1"), c1, 2 * hidden, 1, 1)?;
        let cv2 = ConvBlock::load(vb.pp("cv2"), (2 + blocks.len()) * hidden, c2, 1, 1)?;
        Ok(Self { cv1, cv2, blocks })
    }
}

impl<M: Module> Module for C2f<M> {
    fn forward(&self, xs: &Tensor) -> Result<Tensor> {
        let mut ys = self.cv1.forward(xs)?.chunk(2, 1)?;
        for m in self.blocks.iter() {
            ys.push(m.forward(&ys[ys.len() - 1])?)
        }
        self.cv2.forward(&Tensor::cat(ys.as_slice(), 1)?)
    }
}

#[derive(Debug)]
pub struct Sppf {
    cv1: ConvBlock,
    cv2: ConvBlock,
    k: usize,
}

impl Sppf {
    pub fn load(vb: VarBuilder, c1: usize, c2: usize, k: usize) -> Result<Self> {
        let c_ = c1 / 2;
        let cv1 = ConvBlock::load(vb.pp("cv1"), c1, c_, 1, 1)?;
        let cv2 = ConvBlock::load(vb.pp("cv2"), c_ * 4, c2, 1, 1)?;
        Ok(Self { cv1, cv2, k })
    }
}

impl Module for Sppf {
    fn forward(&self, xs: &Tensor) -> Result<Tensor> {
        let xs = self.cv1.forward(xs)?;
        // Max pooling must ignore the padding. Zeros would win over negative
        // activations, whereas repeating the edge never changes the maximum.
        let pool = |xs: &Tensor| {
            xs.pad_with_same(2, self.k / 2, self.k / 2)?
                .pad_with_same(3, self.k / 2, self.k / 2)?
                .max_pool2d_with_stride(self.k, 1)
        };
        let xs2 = pool(&xs)?;
        let xs3 = pool(&xs2)?;
        let xs4 = pool(&xs3)?;
        self.cv2.forward(&Tensor::cat(&[&xs, &xs2, &xs3, &xs4], 1)?)
    }
}

/// Nearest-neighbour 2x upsampling.
pub fn upsample2x(xs: &Tensor) -> Result<Tensor> {
    let (_, _, h, w) = xs.dims4()?;
    xs.upsample_nearest2d(2 * h, 2 * w)
}

#[cfg(test)]
mod tests {
    use super::*;
    use candle_core::Device;

    #[test]
    fn ut_silu_001_matches_exact_silu() {
        let xs: Vec<f32> = (-20_000..=20_000).map(|i| i as f32 / 100.).collect();
        let input = Tensor::new(xs.as_slice(), &Device::Cpu).unwrap();
        let actual = silu(&input).unwrap().to_vec1::<f32>().unwrap();
        for (x, actual) in xs.into_iter().zip(actual) {
            let exact = (x as f64 / (1. + (-x as f64).exp())) as f32;
            assert!(
                (actual - exact).abs() <= 2e-6 * exact.abs() + 1e-9,
                "UT-SILU-001: silu({x}) = {actual}, expected {exact}"
            );
        }
        let nan = silu(&Tensor::new(&[f32::NAN], &Device::Cpu).unwrap()).unwrap();
        assert!(nan.to_vec1::<f32>().unwrap()[0].is_nan(), "UT-SILU-001");
    }

    #[test]
    fn ut_dwconv_001_matches_candle_grouped_conv() {
        let dev = Device::Cpu;
        let ramp = |n: usize, m: f32| {
            (0..n)
                .map(|i| ((i * 37 % 101) as f32 - 50.) * m)
                .collect::<Vec<_>>()
        };
        let (b, c, h, w) = (2, 5, 7, 4);
        let xs = Tensor::from_vec(ramp(b * c * h * w, 0.02), (b, c, h, w), &dev).unwrap();
        let weight = Tensor::from_vec(ramp(c * 9, 0.01), (c, 1, 3, 3), &dev).unwrap();
        let bias = Tensor::from_vec(ramp(c, 0.1), c, &dev).unwrap();
        let cfg = Conv2dConfig {
            padding: 1,
            stride: 1,
            groups: c,
            dilation: 1,
        };
        let conv = Conv2d::new(weight, Some(bias), cfg);

        let expected = conv.forward(&xs).unwrap();
        let actual = DepthwiseConv3x3::new(&conv).unwrap().forward(&xs).unwrap();
        let diff = (expected - actual)
            .unwrap()
            .abs()
            .unwrap()
            .flatten_all()
            .unwrap();
        let diff = diff.max(0).unwrap().to_scalar::<f32>().unwrap();
        assert!(diff < 1e-5, "UT-DWCONV-001: max diff {diff}");
    }
}
