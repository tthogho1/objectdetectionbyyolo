//! YOLO11n. Weight keys follow the Ultralytics checkpoint (`model.<layer>`),
//! see `scripts/convert_yolo11.py`.

use candle_core::{Module, Result, Tensor, D};
use candle_nn::VarBuilder;

use super::blocks::{upsample2x, Bottleneck, C2f, ConvBlock, Sppf};
use super::head::{ClassBranch, DetectionHead};

/// CSP block with two bottlenecks, nested inside the deeper C3k2 layers.
#[derive(Debug)]
struct C3k {
    cv1: ConvBlock,
    cv2: ConvBlock,
    cv3: ConvBlock,
    blocks: [Bottleneck; 2],
}

impl C3k {
    fn load(vb: VarBuilder, c: usize) -> Result<Self> {
        let hidden = c / 2;
        Ok(Self {
            cv1: ConvBlock::load(vb.pp("cv1"), c, hidden, 1, 1)?,
            cv2: ConvBlock::load(vb.pp("cv2"), c, hidden, 1, 1)?,
            cv3: ConvBlock::load(vb.pp("cv3"), 2 * hidden, c, 1, 1)?,
            blocks: [
                Bottleneck::load(vb.pp("m.0"), hidden, hidden, true)?,
                Bottleneck::load(vb.pp("m.1"), hidden, hidden, true)?,
            ],
        })
    }
}

impl Module for C3k {
    fn forward(&self, xs: &Tensor) -> Result<Tensor> {
        let mut ys = self.cv1.forward(xs)?;
        for m in &self.blocks {
            ys = m.forward(&ys)?;
        }
        self.cv3
            .forward(&Tensor::cat(&[ys, self.cv2.forward(xs)?], 1)?)
    }
}

/// C3k2 with a plain bottleneck. `hidden` is the split width.
fn c3k2(vb: VarBuilder, c1: usize, c2: usize, hidden: usize) -> Result<C2f<Bottleneck>> {
    let block = Bottleneck::load(vb.pp("m.0"), hidden, hidden / 2, true)?;
    C2f::load(vb, c1, c2, hidden, vec![block])
}

/// C3k2 with a nested C3k block.
fn c3k2_deep(vb: VarBuilder, c1: usize, c2: usize) -> Result<C2f<C3k>> {
    let block = C3k::load(vb.pp("m.0"), c2 / 2)?;
    C2f::load(vb, c1, c2, c2 / 2, vec![block])
}

/// Multi-head self-attention with a depthwise positional encoding.
#[derive(Debug)]
struct Attention {
    qkv: ConvBlock,
    proj: ConvBlock,
    pe: ConvBlock,
    num_heads: usize,
    head_dim: usize,
    key_dim: usize,
}

impl Attention {
    fn load(vb: VarBuilder, dim: usize) -> Result<Self> {
        let num_heads = usize::max(dim / 64, 1);
        let head_dim = dim / num_heads;
        let key_dim = head_dim / 2;
        Ok(Self {
            qkv: ConvBlock::load_linear(vb.pp("qkv"), dim, dim + 2 * key_dim * num_heads)?,
            proj: ConvBlock::load_linear(vb.pp("proj"), dim, dim)?,
            pe: ConvBlock::load_depthwise(vb.pp("pe"), dim, false)?,
            num_heads,
            head_dim,
            key_dim,
        })
    }
}

impl Module for Attention {
    fn forward(&self, xs: &Tensor) -> Result<Tensor> {
        let (b, c, h, w) = xs.dims4()?;
        let qkv = self.qkv.forward(xs)?.reshape((
            b,
            self.num_heads,
            2 * self.key_dim + self.head_dim,
            h * w,
        ))?;
        let q = qkv.narrow(2, 0, self.key_dim)?;
        let k = qkv.narrow(2, self.key_dim, self.key_dim)?;
        let v = qkv
            .narrow(2, 2 * self.key_dim, self.head_dim)?
            .contiguous()?;

        let scale = (self.key_dim as f64).powf(-0.5);
        let attn = (q.transpose(2, 3)?.contiguous()?.matmul(&k.contiguous()?)? * scale)?;
        let attn = candle_nn::ops::softmax(&attn, D::Minus1)?;
        let ys = v
            .matmul(&attn.transpose(2, 3)?.contiguous()?)?
            .reshape((b, c, h, w))?;
        let pe = self.pe.forward(&v.reshape((b, c, h, w))?)?;
        self.proj.forward(&(ys + pe)?)
    }
}

/// C2PSA: attention plus a small feed-forward network on half of the channels.
#[derive(Debug)]
struct C2psa {
    cv1: ConvBlock,
    cv2: ConvBlock,
    attn: Attention,
    ffn0: ConvBlock,
    ffn1: ConvBlock,
}

impl C2psa {
    fn load(vb: VarBuilder, c: usize) -> Result<Self> {
        let hidden = c / 2;
        Ok(Self {
            cv1: ConvBlock::load(vb.pp("cv1"), c, 2 * hidden, 1, 1)?,
            cv2: ConvBlock::load(vb.pp("cv2"), 2 * hidden, c, 1, 1)?,
            attn: Attention::load(vb.pp("m.0.attn"), hidden)?,
            ffn0: ConvBlock::load(vb.pp("m.0.ffn.0"), hidden, 2 * hidden, 1, 1)?,
            ffn1: ConvBlock::load_linear(vb.pp("m.0.ffn.1"), 2 * hidden, hidden)?,
        })
    }
}

impl Module for C2psa {
    fn forward(&self, xs: &Tensor) -> Result<Tensor> {
        let halves = self.cv1.forward(xs)?.chunk(2, 1)?;
        let ys = (&halves[1] + self.attn.forward(&halves[1])?)?;
        let ys = (&ys + self.ffn1.forward(&self.ffn0.forward(&ys)?)?)?;
        self.cv2.forward(&Tensor::cat(&[&halves[0], &ys], 1)?)
    }
}

/// Field names carry the Ultralytics layer index.
#[derive(Debug)]
pub struct Yolo11 {
    // Backbone
    m0: ConvBlock,
    m1: ConvBlock,
    m2: C2f<Bottleneck>,
    m3: ConvBlock,
    m4: C2f<Bottleneck>,
    m5: ConvBlock,
    m6: C2f<C3k>,
    m7: ConvBlock,
    m8: C2f<C3k>,
    m9: Sppf,
    m10: C2psa,
    // Neck
    m13: C2f<Bottleneck>,
    m16: C2f<Bottleneck>,
    m17: ConvBlock,
    m19: C2f<Bottleneck>,
    m20: ConvBlock,
    m22: C2f<C3k>,
    head: DetectionHead,
}

impl Yolo11 {
    pub fn load(vb: VarBuilder, num_classes: usize) -> Result<Self> {
        let vb = vb.pp("model");
        Ok(Self {
            m0: ConvBlock::load(vb.pp("0"), 3, 16, 3, 2)?,
            m1: ConvBlock::load(vb.pp("1"), 16, 32, 3, 2)?,
            m2: c3k2(vb.pp("2"), 32, 64, 16)?,
            m3: ConvBlock::load(vb.pp("3"), 64, 64, 3, 2)?,
            m4: c3k2(vb.pp("4"), 64, 128, 32)?,
            m5: ConvBlock::load(vb.pp("5"), 128, 128, 3, 2)?,
            m6: c3k2_deep(vb.pp("6"), 128, 128)?,
            m7: ConvBlock::load(vb.pp("7"), 128, 256, 3, 2)?,
            m8: c3k2_deep(vb.pp("8"), 256, 256)?,
            m9: Sppf::load(vb.pp("9"), 256, 256, 5)?,
            m10: C2psa::load(vb.pp("10"), 256)?,
            m13: c3k2(vb.pp("13"), 256 + 128, 128, 64)?,
            m16: c3k2(vb.pp("16"), 128 + 128, 64, 32)?,
            m17: ConvBlock::load(vb.pp("17"), 64, 64, 3, 2)?,
            m19: c3k2(vb.pp("19"), 64 + 128, 128, 64)?,
            m20: ConvBlock::load(vb.pp("20"), 128, 128, 3, 2)?,
            m22: c3k2_deep(vb.pp("22"), 128 + 256, 256)?,
            head: DetectionHead::load(
                vb.pp("23"),
                num_classes,
                [64, 128, 256],
                ClassBranch::DepthwiseSeparable,
            )?,
        })
    }
}

impl Module for Yolo11 {
    fn forward(&self, xs: &Tensor) -> Result<Tensor> {
        let xs = self.m2.forward(&self.m1.forward(&self.m0.forward(xs)?)?)?;
        let p3 = self.m4.forward(&self.m3.forward(&xs)?)?;
        let p4 = self.m6.forward(&self.m5.forward(&p3)?)?;
        let xs = self.m8.forward(&self.m7.forward(&p4)?)?;
        let p5 = self.m10.forward(&self.m9.forward(&xs)?)?;

        let up4 = self
            .m13
            .forward(&Tensor::cat(&[&upsample2x(&p5)?, &p4], 1)?)?;
        let out3 = self
            .m16
            .forward(&Tensor::cat(&[&upsample2x(&up4)?, &p3], 1)?)?;
        let out4 = self
            .m19
            .forward(&Tensor::cat(&[&self.m17.forward(&out3)?, &up4], 1)?)?;
        let out5 = self
            .m22
            .forward(&Tensor::cat(&[&self.m20.forward(&out4)?, &p5], 1)?)?;
        self.head.forward([&out3, &out4, &out5])
    }
}
