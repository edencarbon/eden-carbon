//! These four exact safetensors blobs are the architecture allowlist. Never
//! choose the first advertised model, infer a type from a filename or accept a
//! workflow in a request. One recipe revision describes one immutable graph.
use super::*;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Debug)]
pub(super) struct Weight {
    pub folder: &'static str,
    pub name: &'static str,
    pub bytes: u64,
    pub sha256: &'static str,
}
const IMAGE: &[Weight] = &[Weight {
    folder: "checkpoints",
    name: "v1-5-pruned-emaonly.safetensors",
    bytes: 4_265_146_304,
    sha256: "6ce0161689b3853acaa03779ec93eafe75a02f4ced659bee03f50797806fa2fa",
}];
const VIDEO: &[Weight] = &[
    Weight {
        folder: "diffusion_models",
        name: "wan2.1_t2v_1.3B_fp16.safetensors",
        bytes: 2_838_303_560,
        sha256: "be531024cd9018cb5b48c40cfbb6a6191645b1c792eb8bf4f8c1c6e10f924dc5",
    },
    Weight {
        folder: "text_encoders",
        name: "umt5_xxl_fp8_e4m3fn_scaled.safetensors",
        bytes: 6_735_906_897,
        sha256: "c3355d30191f1f066b26d93fba017ae9809dce6c627dda5f6a66eaa651204f68",
    },
    Weight {
        folder: "vae",
        name: "wan_2.1_vae.safetensors",
        bytes: 253_815_318,
        sha256: "2fc39d31359a4b0a64f55876d8ff7fa8d780956ae2cb13463b0223e15148976b",
    },
];

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum Recipe {
    #[serde(rename = "sd15.1")]
    Image,
    #[serde(rename = "wan21.1")]
    Video,
}
impl Recipe {
    pub(super) fn weights(self) -> &'static [Weight] {
        match self {
            Self::Image => IMAGE,
            Self::Video => VIDEO,
        }
    }
    fn sizes(self) -> &'static [[u32; 2]] {
        match self {
            Self::Image => &[[512, 512], [512, 640], [640, 512], [768, 432], [432, 768]],
            Self::Video => &[[512, 288], [288, 512], [512, 512], [832, 480], [480, 832]],
        }
    }
    fn lengths(self) -> &'static [u32] {
        match self {
            Self::Image => &[1],
            Self::Video => &[17, 33],
        }
    }
    pub(super) fn sample(self) -> Options {
        let [width, height] = self.sizes()[0];
        let video = self == Self::Video;
        Options {
            width,
            height,
            frames: self.lengths()[0],
            steps: if video { 30 } else { 24 },
            cfg: if video { 6.0 } else { 7.0 },
            seed: 0,
            prompt: String::new(),
            negative: String::new(),
        }
    }
    pub(super) fn public(self) -> Value {
        let (name, repository, revision, license, sampler, scheduler) = match self {
            Self::Image => (
                "Stable Diffusion 1.5",
                "Comfy-Org/stable-diffusion-1.5",
                "9cfd069101959ca3828bf9c04a4419870832b74f",
                "CreativeML Open RAIL-M",
                "euler",
                "normal",
            ),
            Self::Video => (
                "Wan 2.1 T2V 1.3B",
                "Comfy-Org/Wan-2.1",
                "ddc3310a3aea914622253a6ef0f14b114ef62f3d",
                "Apache-2.0",
                "uni_pc",
                "simple",
            ),
        };
        json!({"recipe":self,"name":name,"repository":repository,"revision":revision,
            "license":license,"sampler":sampler,"scheduler":scheduler,
            "files":self.weights(),"sizes":self.sizes(),"frames":self.lengths(),
            "defaults":self.sample(),"fps":if self==Self::Video{16}else{0}})
    }
    pub(super) fn graph(self, opt: &Options, id: &str) -> Value {
        let video = self == Self::Video;
        let (model, clip, vae) = if video {
            (json!(["10", 0]), json!(["3", 0]), json!(["4", 0]))
        } else {
            (json!(["1", 0]), json!(["1", 1]), json!(["1", 2]))
        };
        let mut graph = json!({
            "5":{"class_type":"CLIPTextEncode","inputs":{"clip":clip,"text":opt.prompt}},
            "6":{"class_type":"CLIPTextEncode","inputs":{"clip":clip,"text":opt.negative}},
            "7":{"class_type":"KSampler","inputs":{"seed":opt.seed,"steps":opt.steps,"cfg":opt.cfg,
                "sampler_name":if video{"uni_pc"}else{"euler"},"scheduler":if video{"simple"}else{"normal"},
                "denoise":1.0,"model":model,"positive":["5",0],"negative":["6",0],"latent_image":["2",0]}},
            "8":{"class_type":"VAEDecode","inputs":{"samples":["7",0],"vae":vae}},
            "9":{"class_type":"SaveImage","inputs":{"images":["8",0],"filename_prefix":prefix(id)}}
        });
        if video {
            graph["1"] = json!({"class_type":"UNETLoader","inputs":{"unet_name":VIDEO[0].name,"weight_dtype":"default"}});
            graph["2"] = json!({"class_type":"EmptyHunyuanLatentVideo","inputs":{"width":opt.width,"height":opt.height,"length":opt.frames,"batch_size":1}});
            graph["3"] = json!({"class_type":"CLIPLoader","inputs":{"clip_name":VIDEO[1].name,"type":"wan"}});
            graph["4"] = json!({"class_type":"VAELoader","inputs":{"vae_name":VIDEO[2].name}});
            graph["10"] =
                json!({"class_type":"ModelSamplingSD3","inputs":{"shift":8.0,"model":["1",0]}});
        } else {
            graph["1"] =
                json!({"class_type":"CheckpointLoaderSimple","inputs":{"ckpt_name":IMAGE[0].name}});
            graph["2"] = json!({"class_type":"EmptyLatentImage","inputs":{"width":opt.width,"height":opt.height,"batch_size":1}});
        }
        graph
    }
}

pub(super) fn prefix(id: &str) -> String {
    format!("EDEN_{}", id.replace('-', ""))
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(deny_unknown_fields)]
pub(super) struct Options {
    pub prompt: String,
    pub negative: String,
    pub width: u32,
    pub height: u32,
    pub frames: u32,
    pub steps: u32,
    pub cfg: f64,
    pub seed: u32,
}

impl Options {
    pub(super) fn parse(recipe: Recipe, value: &Value) -> Result<Self> {
        // Bound prompt allocation before deserialising any untrusted string.
        ensure!(
            value.as_object().is_some_and(|fields| fields.len() == 8)
                && string(value, "prompt").len() <= 700 * 4
                && string(value, "negative").len() <= 350 * 4,
            INVALID
        );
        let x = Self::deserialize(value).map_err(|_| anyhow::anyhow!(INVALID))?;
        ensure!(
            recipe.sizes().contains(&[x.width, x.height])
                && recipe.lengths().contains(&x.frames)
                && (8..=40).contains(&x.steps)
                && (1.0..=12.0).contains(&x.cfg)
                && ((x.cfg * 2.0).fract() == 0.0),
            INVALID
        );
        ensure!(
            !x.prompt.trim().is_empty()
                && x.prompt.chars().count() <= 700
                && x.negative.chars().count() <= 350,
            INVALID
        );
        for text in [&x.prompt, &x.negative] {
            // CLIP can turn a textual-inversion token into an extra disk
            // lookup. Restrict explicit embedding syntax and pathological
            // prompt weighting, including deceptive bidi control characters.
            let lower = text.to_ascii_lowercase();
            ensure!(
                !lower.contains("embedding:")
                    && !lower.contains("embedding(")
                    && !lower.contains("://")
                    && !text.chars().any(
                        |c| matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')
                            || c.is_control() && c != '\n'
                    )
                    && text.matches(['(', ')', '[', ']', '\\']).count() <= 24,
                "Usa solo testo senza URL, riferimenti a file o pesi complessi"
            );
        }
        Ok(x)
    }
}
