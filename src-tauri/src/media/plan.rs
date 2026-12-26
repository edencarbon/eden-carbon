//! Build codec arguments exclusively from bounded numeric settings and enums.
use super::*;
use serde::Serialize;

#[derive(Clone, Debug, Serialize)]
pub(super) struct Media {
    pub duration: u64,
    pub video: Option<u64>,
    pub audio: Option<u64>,
    pub width: u64,
    pub height: u64,
    pub fps: f64,
    pub bitrate: u64,
}
fn number(s: &Value) -> f64 {
    s.as_f64()
        .or_else(|| s.as_str()?.parse().ok())
        .filter(|v| v.is_finite())
        .unwrap_or_default()
}
fn duration_ok(ms: u64, actual: u64) -> Result<()> {
    ensure!(
        ms.abs_diff(actual) <= 350 + ms / 1000,
        "Durata diversa da quella prevista. Esportazione annullata"
    );
    Ok(())
}
impl Media {
    pub(super) fn inspect(raw: &Value) -> Result<Self> {
        let streams = raw["streams"]
            .as_array()
            .context("Nessuna traccia disponibile")?;
        ensure!(streams.len() <= 32, "Troppe tracce nel file");
        let video = streams
            .iter()
            .find(|x| x["codec_type"] == "video" && x["disposition"]["attached_pic"] != 1);
        let audio = streams.iter().find(|x| x["codec_type"] == "audio");
        ensure!(
            video.is_some() || audio.is_some(),
            "Nessuna traccia disponibile"
        );
        let v = video.unwrap_or(&Value::Null);
        let a = audio.unwrap_or(&Value::Null);
        let d = number(&raw["format"]["duration"]);
        let duration = if d > 0. {
            d
        } else {
            number(&v["duration"]).max(number(&a["duration"]))
        };
        ensure!(
            (0.05..=1210.).contains(&duration),
            "Durata del file non supportata"
        );
        let mut width = v["width"].as_u64().unwrap_or(0);
        let mut height = v["height"].as_u64().unwrap_or(0);
        let mut fps = 0.;
        if video.is_some() {
            ensure!(
                (2..=8192).contains(&width)
                    && (2..=8192).contains(&height)
                    && width * height <= 34_000_000,
                "Risoluzione non supportata"
            );
            let rotate = v["side_data_list"]
                .as_array()
                .and_then(|list| list.iter().find_map(|x| x["rotation"].as_i64()))
                .unwrap_or(0);
            if rotate.rem_euclid(180) == 90 {
                std::mem::swap(&mut width, &mut height)
            }
            if let Some((n, d)) = string(v, "avg_frame_rate").split_once('/') {
                let n = n.parse::<u64>().unwrap_or_default();
                let d = d.parse::<u64>().unwrap_or_default();
                if d > 0 {
                    fps = n as f64 / d as f64
                }
            }
            ensure!(fps <= 240., "Frequenza video non supportata");
        }
        Ok(Self {
            duration: (duration * 1000.).round() as u64,
            video: v["index"].as_u64(),
            audio: a["index"].as_u64(),
            width,
            height,
            fps,
            bitrate: number(&raw["format"]["bit_rate"]) as u64,
        })
    }
    pub fn compatible(&self, other: &Self) -> Result<()> {
        ensure!(
            self.video.is_some() == other.video.is_some()
                && self.audio.is_some() == other.audio.is_some(),
            "Traccia mancante nell’anteprima"
        );
        duration_ok(self.duration, other.duration)
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Recipe {
    pub format: String,
    cuts: Vec<[u64; 2]>,
    speed: u64,
    gain: u64,
    muted: bool,
    fade: u64,
    ratio: String,
    size: u64,
}
#[derive(Debug)]
pub(super) struct Plan {
    pub duration: u64,
    pub estimate: u64,
    pub limit: u64,
    video: Option<u64>,
    audio: Option<u64>,
    width: u64,
    height: u64,
}
impl Plan {
    pub fn compatible(&self, other: &Media) -> Result<()> {
        ensure!(
            self.video.is_some() == other.video.is_some()
                && self.audio.is_some() == other.audio.is_some()
                && self.width == other.width
                && self.height == other.height,
            "Le tracce esportate non corrispondono al montaggio"
        );
        duration_ok(self.duration, other.duration)
    }
}
impl Recipe {
    pub fn validate(&self, m: &Media) -> Result<Plan> {
        let is_wave = self.format == "wav";
        let is_gif = self.format == "gif";
        ensure!(
            is_wave || is_gif || matches!(self.format.as_str(), "mp4" | "webm"),
            "Formato non disponibile"
        );
        ensure!(
            matches!(self.speed, 50 | 75 | 100 | 125 | 150 | 200)
                && self.gain <= 100
                && self.fade <= 5000
                && matches!(self.size, 0 | 720 | 1080)
                && matches!(
                    self.ratio.as_str(),
                    "original" | "wide" | "portrait" | "square"
                ),
            "Impostazioni del montaggio non valide"
        );
        ensure!(
            (1..=16).contains(&self.cuts.len()),
            "Scegli da 1 a 16 segmenti"
        );
        let mut total = 0;
        let mut previous = 0;
        for &[start, end] in &self.cuts {
            ensure!(
                start >= previous && end <= m.duration && end.saturating_sub(start) >= 200,
                "Intervallo del montaggio non valido"
            );
            total += end - start;
            previous = end;
        }
        let duration = (total * 100 + self.speed / 2) / self.speed;
        ensure!(self.fade * 2 <= duration, "Riduci la dissolvenza");
        ensure!(
            !is_gif || duration <= 15_000,
            "Per una GIF seleziona al massimo 15 secondi"
        );
        let video = if is_wave {
            None
        } else {
            Some(m.video.context("Il file non contiene un video")?)
        };
        let audio = if is_gif || self.muted { None } else { m.audio };
        ensure!(
            video.is_some() || audio.is_some(),
            "Scegli una traccia audio attiva"
        );
        let even = |n: u64| (n / 2 * 2).max(2);
        let (width, height) = if is_wave {
            (0, 0)
        } else {
            let (a, b) = match self.ratio.as_str() {
                "wide" => (16, 9),
                "portrait" => (9, 16),
                "square" => (1, 1),
                _ => (m.width, m.height),
            };
            let edge = if is_gif {
                360
            } else if self.size == 0 {
                m.width.min(m.height).min(1080)
            } else {
                self.size
            };
            let short = if is_gif {
                edge.min(m.width.min(m.height))
            } else {
                edge
            };
            let long = even(short * a.max(b) / a.min(b));
            ensure!(long <= 4096, "Risoluzione non supportata");
            if a >= b {
                (long, even(short))
            } else {
                (even(short), long)
            }
        };
        let bps = if is_wave {
            1_536_000
        } else if is_gif {
            8_000_000
        } else if width * height <= 1280 * 720 {
            4_000_000
        } else {
            8_000_000
        };
        let estimate =
            (bps + if !is_wave && audio.is_some() {
                160_000
            } else {
                0
            }) * duration
                / 8000
                + 1_000_000;
        Ok(Plan {
            duration,
            estimate,
            limit: (estimate * 3 + 16_000_000).min(4_000_000_000),
            video,
            audio,
            width,
            height,
        })
    }
}
fn args(out: &mut Vec<String>, items: &[&str]) {
    out.extend(items.iter().copied().map(String::from))
}
fn webm(out: &mut Vec<String>, threads: usize, rate: &str) {
    args(
        out,
        &[
            "-c:v",
            "libvpx-vp9",
            "-deadline",
            "realtime",
            "-cpu-used",
            "6",
            "-row-mt",
            "1",
            "-threads",
            &threads.to_string(),
            "-b:v",
            rate,
            "-pix_fmt",
            "yuv420p",
        ],
    )
}
fn seconds(ms: u64) -> String {
    format!("{}.{:03}", ms / 1000, ms % 1000)
}
pub(super) fn proxy(m: &Media, threads: usize) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(i) = m.video {
        args(
            &mut out,
            &[
                "-map",
                &format!("0:{i}"),
                "-vf",
                "fps=24,scale='min(iw,640)':'min(ih,360)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
                "-g",
                "24",
            ],
        );
        webm(&mut out, threads, "550k");
    }
    if let Some(i) = m.audio {
        args(
            &mut out,
            &[
                "-map",
                &format!("0:{i}"),
                "-c:a",
                "libopus",
                "-b:a",
                "64k",
                "-ac",
                "2",
                "-ar",
                "48000",
            ],
        );
    }
    args(
        &mut out,
        &["-t", &seconds(m.duration), "-f", "webm", "result.webm"],
    );
    if let Some(i) = m.audio {
        args(
            &mut out,
            &[
                "-map",
                &format!("0:{i}"),
                "-map_metadata",
                "-1",
                "-vn",
                "-ac",
                "1",
                "-ar",
                "8000",
                "-c:a",
                "pcm_s16le",
                "-f",
                "s16le",
                "-t",
                &seconds(m.duration),
                "-fs",
                "10000000",
                "peaks.raw",
            ],
        )
    }
    out
}
pub(super) fn waveform(path: &Path) -> Result<Vec<u16>> {
    checked_file(path)?;
    ensure!(path.metadata()?.len() <= 10_000_000, "Anteprima non valida");
    let bytes = fs::read(path)?;
    let mut peaks = vec![0; 384];
    let len = (bytes.len() / 2).max(1);
    for (i, pair) in bytes.chunks_exact(2).enumerate() {
        let v = i16::from_le_bytes([pair[0], pair[1]]).unsigned_abs();
        let ix = i * 384 / len;
        peaks[ix] = peaks[ix].max(v);
    }
    Ok(peaks)
}
fn graph(r: &Recipe, p: &Plan) -> String {
    let mut filters = Vec::new();
    let mut labels = String::new();
    let video = p.video.is_some() as u8;
    let audio = p.audio.is_some() as u8;
    for (i, &[from, to]) in r.cuts.iter().enumerate() {
        let times = format!("start={}:end={}", seconds(from), seconds(to));
        if let Some(index) = p.video {
            filters.push(format!("[0:{index}]trim={times},setpts=PTS-STARTPTS[v{i}]"));
            labels.push_str(&format!("[v{i}]"));
        }
        if let Some(index) = p.audio {
            filters.push(format!(
                "[0:{index}]atrim={times},asetpts=PTS-STARTPTS[a{i}]"
            ));
            labels.push_str(&format!("[a{i}]"));
        }
    }
    let mix = format!(
        "{labels}concat=n={}:v={video}:a={audio}{}{}",
        r.cuts.len(),
        if video > 0 { "[video]" } else { "" },
        if audio > 0 { "[audio]" } else { "" }
    );
    filters.push(mix);
    let fade = |prefix: &str| {
        if r.fade == 0 {
            String::new()
        } else {
            let d = seconds(r.fade);
            let start = seconds(p.duration - r.fade);
            format!(",{prefix}fade=t=in:st=0:d={d},{prefix}fade=t=out:st={start}:d={d}")
        }
    };
    if video > 0 {
        let (w, h) = (p.width, p.height);
        let fps = if r.format == "gif" { 15 } else { 30 };
        filters.push(format!("[video]setpts=PTS*100/{},fps={fps},scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},setsar=1{}[picture]",r.speed,fade("")));
    }
    if audio > 0 {
        filters.push(format!(
            "[audio]atempo={:.2},volume={:.2},aresample=48000{}[sound]",
            r.speed as f64 / 100.,
            r.gain as f64 / 100.,
            fade("a")
        ))
    }
    filters.join(";")
}
pub(super) fn export(_m: &Media, r: &Recipe, p: &Plan, threads: usize) -> Vec<String> {
    let mut out = vec!["-filter_complex".into(), graph(r, p)];
    if p.video.is_some() {
        args(&mut out, &["-map", "[picture]"]);
        let bitrate = if p.width * p.height <= 1280 * 720 {
            "4M"
        } else {
            "8M"
        };
        match r.format.as_str() {
            "gif" => args(&mut out, &["-loop", "0", "-c:v", "gif"]),
            "mp4" => args(
                &mut out,
                &[
                    "-c:v",
                    "libx264",
                    "-b:v",
                    bitrate,
                    "-pix_fmt",
                    "yuv420p",
                    "-preset",
                    "veryfast",
                    "-threads",
                    &threads.to_string(),
                    "-movflags",
                    "+faststart",
                ],
            ),
            _ => webm(&mut out, threads, bitrate),
        }
    }
    if p.audio.is_some() {
        args(&mut out, &["-map", "[sound]", "-ar", "48000", "-ac", "2"]);
        match r.format.as_str() {
            "wav" => args(&mut out, &["-c:a", "pcm_s16le"]),
            "mp4" => args(&mut out, &["-c:a", "aac", "-b:a", "160k"]),
            _ => args(&mut out, &["-c:a", "libopus", "-b:a", "160k"]),
        }
    }
    args(
        &mut out,
        &[
            "-t",
            &seconds(p.duration),
            "-f",
            &r.format,
            &format!("result.{}", r.format),
        ],
    );
    out
}
