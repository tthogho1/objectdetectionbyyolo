//! YOLOv8n. Weight keys follow the `lmz/candle-yolo-v8` safetensors
//! (`net` / `fpn` / `head` prefixes).

use candle_core::{Module, Result, Tensor};
use candle_nn::VarBuilder;

use super::blocks::{upsample2x, Bottleneck, C2f, ConvBlock, Sppf};
use super::head::{ClassBranch, DetectionHead};

#[derive(Debug)]
pub struct YoloV8 {
    // Backbone
    b1_0: ConvBlock,
    b1_1: ConvBlock,
    b2_0: C2f<Bottleneck>,
    b2_1: ConvBlock,
    b2_2: C2f<Bottleneck>,
    b3_0: ConvBlock,
    b3_1: C2f<Bottleneck>,
    b4_0: ConvBlock,
    b4_1: C2f<Bottleneck>,
    b5: Sppf,
    // Neck
    n1: C2f<Bottleneck>,
    n2: C2f<Bottleneck>,
    n3: ConvBlock,
    n4: C2f<Bottleneck>,
    n5: ConvBlock,
    n6: C2f<Bottleneck>,
    head: DetectionHead,
}

fn c2f(vb: VarBuilder, c1: usize, c2: usize, n: usize, shortcut: bool) -> Result<C2f<Bottleneck>> {
    let c = c2 / 2;
    let blocks = (0..n)
        .map(|i| Bottleneck::load(vb.pp(format!("bottleneck.{i}")), c, c, shortcut))
        .collect::<Result<Vec<_>>>()?;
    C2f::load(vb, c1, c2, c, blocks)
}

impl YoloV8 {
    pub fn load(vb: VarBuilder, num_classes: usize) -> Result<Self> {
        let net = vb.pp("net");
        let fpn = vb.pp("fpn");
        Ok(Self {
            b1_0: ConvBlock::load(net.pp("b1.0"), 3, 16, 3, 2)?,
            b1_1: ConvBlock::load(net.pp("b1.1"), 16, 32, 3, 2)?,
            b2_0: c2f(net.pp("b2.0"), 32, 32, 1, true)?,
            b2_1: ConvBlock::load(net.pp("b2.1"), 32, 64, 3, 2)?,
            b2_2: c2f(net.pp("b2.2"), 64, 64, 2, true)?,
            b3_0: ConvBlock::load(net.pp("b3.0"), 64, 128, 3, 2)?,
            b3_1: c2f(net.pp("b3.1"), 128, 128, 2, true)?,
            b4_0: ConvBlock::load(net.pp("b4.0"), 128, 256, 3, 2)?,
            b4_1: c2f(net.pp("b4.1"), 256, 256, 1, true)?,
            b5: Sppf::load(net.pp("b5.0"), 256, 256, 5)?,
            n1: c2f(fpn.pp("n1"), 256 + 128, 128, 1, false)?,
            n2: c2f(fpn.pp("n2"), 128 + 64, 64, 1, false)?,
            n3: ConvBlock::load(fpn.pp("n3"), 64, 64, 3, 2)?,
            n4: c2f(fpn.pp("n4"), 64 + 128, 128, 1, false)?,
            n5: ConvBlock::load(fpn.pp("n5"), 128, 128, 3, 2)?,
            n6: c2f(fpn.pp("n6"), 128 + 256, 256, 1, false)?,
            head: DetectionHead::load(
                vb.pp("head"),
                num_classes,
                [64, 128, 256],
                ClassBranch::Standard,
            )?,
        })
    }
}

impl Module for YoloV8 {
    fn forward(&self, xs: &Tensor) -> Result<Tensor> {
        let xs = self.b1_1.forward(&self.b1_0.forward(xs)?)?;
        let p3 = self
            .b2_2
            .forward(&self.b2_1.forward(&self.b2_0.forward(&xs)?)?)?;
        let p4 = self.b3_1.forward(&self.b3_0.forward(&p3)?)?;
        let p5 = self
            .b5
            .forward(&self.b4_1.forward(&self.b4_0.forward(&p4)?)?)?;

        let up4 = self
            .n1
            .forward(&Tensor::cat(&[&upsample2x(&p5)?, &p4], 1)?)?;
        let out3 = self
            .n2
            .forward(&Tensor::cat(&[&upsample2x(&up4)?, &p3], 1)?)?;
        let out4 = self
            .n4
            .forward(&Tensor::cat(&[&self.n3.forward(&out3)?, &up4], 1)?)?;
        let out5 = self
            .n6
            .forward(&Tensor::cat(&[&self.n5.forward(&out4)?, &p5], 1)?)?;
        self.head.forward([&out3, &out4, &out5])
    }
}
