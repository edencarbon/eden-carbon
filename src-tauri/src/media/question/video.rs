//! Decode from a locked local handle. Only a fresh silent H.264 stream with
//! regenerated timestamps can reach the model. No user path is a codec option.
use super::{Asset, Fault};
use crate::{
    media::{Task, Tools, runner::attach_with_limit},
    util::string,
};
use anyhow::{Result, ensure};
use serde_json::Value;
use std::{
    fs::File,
    io::{Read, Seek},
    os::windows::process::CommandExt,
    process::{Command, Stdio},
    sync::atomic::Ordering::SeqCst,
    time::{Duration, Instant},
};
use zeroize::Zeroizing;

const PIXELS: u64 = 1920 * 1080;
const MAX_OUTPUT: usize = 4 * 1024 * 1024;
const MAX_PROBE: usize = 64 * 1024;

#[derive(Debug)]
pub(super) struct Clip {
    width: u32,
    height: u32,
    duration: u64,
}

fn positive(v: &Value) -> Option<f64> {
    v.as_f64()
        .or_else(|| v.as_str()?.parse().ok())
        .filter(|n| n.is_finite() && *n > 0.0)
}

pub(super) fn inspect(value: &Value) -> Result<Clip> {
    let tracks = value["streams"].as_array().ok_or(Fault::Video)?;
    ensure!(
        (1..=2).contains(&tracks.len())
            && tracks.iter().filter(|v| v["codec_type"] == "video").count() == 1
            && tracks
                .iter()
                .all(|v| matches!(string(v, "codec_type"), "video" | "audio")),
        Fault::Video
    );
    let stream = tracks
        .iter()
        .find(|v| v["codec_type"] == "video")
        .ok_or(Fault::Video)?;
    ensure!(
        stream["disposition"]["attached_pic"] != 1
            && matches!(
                string(stream, "codec_name"),
                "h264" | "hevc" | "mpeg4" | "av1"
            ),
        Fault::Video
    );
    let mut width = stream["width"].as_u64().ok_or(Fault::Video)?;
    let mut height = stream["height"].as_u64().ok_or(Fault::Video)?;
    ensure!(
        width.min(height) >= 16
            && width.max(height) <= 1920
            && width.min(height) <= 1080
            && width * height <= PIXELS,
        Fault::Video
    );
    let packets = stream["nb_read_packets"]
        .as_u64()
        .or_else(|| string(stream, "nb_read_packets").parse().ok())
        .ok_or(Fault::Video)?;
    ensure!(
        (1..=600).contains(&packets) && packets * width * height <= 625_000_000,
        Fault::Video
    );
    let duration = positive(&value["format"]["duration"]).ok_or(Fault::Video)?;
    ensure!(
        (0.05..=10.0).contains(&duration) && packets <= (duration * 60.0).ceil() as u64 + 1,
        Fault::Video
    );
    for stream in tracks {
        if let Some(d) = positive(&stream["duration"]) {
            ensure!(d <= 10.0, Fault::Video);
            if stream["codec_type"] == "video" {
                ensure!((duration - d).abs() <= 0.25, Fault::Video);
            }
        }
    }
    let rotate = stream["side_data_list"]
        .as_array()
        .and_then(|list| list.iter().find_map(|x| x["rotation"].as_i64()))
        .unwrap_or(0);
    ensure!(rotate.rem_euclid(90) == 0, Fault::Video);
    if rotate.rem_euclid(180) == 90 {
        std::mem::swap(&mut width, &mut height);
    }
    Ok(Clip {
        width: width as u32,
        height: height as u32,
        duration: (duration * 1000.0).ceil() as u64,
    })
}

pub(super) fn header(bytes: &[u8]) -> bool {
    if bytes.len() < 16 || &bytes[4..8] != b"ftyp" {
        return false;
    }
    let n = u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
    (16..=4096).contains(&n)
        && n.is_multiple_of(4)
        && matches!(
            &bytes[8..12],
            b"isom"
                | b"iso2"
                | b"iso4"
                | b"iso5"
                | b"iso6"
                | b"mp41"
                | b"mp42"
                | b"avc1"
                | b"dash"
                | b"M4V "
        )
}

fn command(task: &Task<'_>, tools: &Tools, file: &mut File, probe: bool) -> Result<Command> {
    task.check()?;
    let system = crate::hardware::system_dir().ok_or(Fault::Tools)?;
    let windows = system.parent().ok_or(Fault::Tools)?;
    file.rewind()?;
    let mut cmd = Command::new(
        tools
            .bin
            .join(if probe { "ffprobe.exe" } else { "ffmpeg.exe" }),
    );
    cmd.current_dir(&tools.bin)
        .env_clear()
        .env("PATH", &system)
        .env("SystemRoot", windows)
        .env("WINDIR", windows)
        .creation_flags(0x08000000 | 0x00004000)
        .stdin(Stdio::from(file.try_clone()?))
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-max_alloc",
            "67108864",
        ]);
    if !probe {
        cmd.args([
            "-nostdin",
            "-nostats",
            "-xerror",
            "-filter_threads",
            "1",
            "-filter_complex_threads",
            "1",
        ]);
    }
    // No implicit demuxer probing, network, external data references, absolute
    // references, separate sound files, or inherited user FFmpeg configuration.
    cmd.args([
        "-f",
        "mov",
        "-protocol_whitelist",
        "fd",
        "-enable_drefs",
        "0",
        "-use_absolute_path",
        "0",
        "-probesize",
        "4194304",
        "-analyzeduration",
        "2000000",
        "-threads",
        "1",
        "-max_pixels",
        "2097152",
        "-i",
        "fd:",
    ]);
    Ok(cmd)
}

fn run(task: &Task<'_>, cmd: &mut Command, max: usize, deadline: Instant) -> Result<Vec<u8>> {
    task.scope()?;
    ensure!(
        !task.app.paused.load(SeqCst) && Instant::now() < deadline,
        Fault::Video
    );
    let mut child = cmd.spawn().map_err(|_| Fault::Tools)?;
    let _job = match attach_with_limit(&child, 512 * 1024 * 1024) {
        Ok(job) => job,
        Err(_) => {
            let _ = child.kill();
            let _ = child.wait();
            return Err(Fault::Tools.into());
        }
    };
    let stream = child.stdout.take().ok_or(Fault::Tools)?;
    let reader = std::thread::Builder::new()
        .name("eden-media-pipe".into())
        .spawn(move || {
            let mut bytes = Vec::new();
            stream
                .take((max + 1) as u64)
                .read_to_end(&mut bytes)
                .map(|_| bytes)
        });
    let reader = match reader {
        Ok(reader) => reader,
        Err(e) => {
            let _ = child.kill();
            let _ = child.wait();
            return Err(e.into());
        }
    };
    let status = (|| -> Result<()> {
        loop {
            task.check()?;
            ensure!(
                !task.app.paused.load(SeqCst) && Instant::now() < deadline,
                Fault::Video
            );
            if let Some(status) = child.try_wait()? {
                ensure!(status.success(), Fault::Video);
                return Ok(());
            }
            std::thread::sleep(Duration::from_millis(32));
        }
    })();
    if status.is_err() {
        let _ = child.kill();
        let _ = child.wait();
    }
    let bytes = reader.join().map_err(|_| Fault::Video)??;
    status?;
    task.scope()?;
    ensure!(!bytes.is_empty() && bytes.len() <= max, Fault::Video);
    Ok(bytes)
}

pub(super) fn convert(task: &Task<'_>, tools: &Tools, file: &mut File) -> Result<Asset> {
    let deadline = Instant::now() + Duration::from_secs(30);
    let mut probe = command(task, tools, file, true)?;
    probe.args(["-count_packets","-show_entries",
        "format=duration:stream=codec_name,codec_type,width,height,duration,nb_read_packets:stream_disposition=attached_pic:stream_side_data=rotation",
        "-print_format","json"]);
    let clip = inspect(&serde_json::from_slice(&run(
        task, &mut probe, MAX_PROBE, deadline,
    )?)?)?;
    drop(probe);
    let mut cmd = command(task, tools, file, false)?;
    let edge = clip.width.max(clip.height).max(448);
    let even = |n: u32| ((n * 448 / edge) / 2 * 2).max(2);
    let (w, h) = (even(clip.width), even(clip.height));
    let filters = format!(
        "fps=2:start_time=0:round=up:eof_action=pass,scale={w}:{h}:flags=bilinear,setsar=1,format=yuv420p"
    );
    cmd.args([
        "-map",
        "0:v:0",
        "-an",
        "-sn",
        "-dn",
        "-map_metadata",
        "-1",
        "-map_metadata:s:v",
        "-1",
        "-map_chapters",
        "-1",
        "-vf",
        &filters,
        "-frames:v",
        "20",
        "-t",
        "10",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-threads",
        "1",
        "-crf",
        "23",
        "-g",
        "4",
        "-bf",
        "0",
        "-bsf:v",
        "filter_units=remove_types=6",
        "-movflags",
        "+empty_moov+frag_keyframe+default_base_moof",
        "-f",
        "mp4",
        "pipe:1",
    ]);
    let clean = Zeroizing::new(run(task, &mut cmd, MAX_OUTPUT, deadline)?);
    ensure!(header(&clean), Fault::Video);
    let frames = clip.duration.div_ceil(500).clamp(1, 20);
    Ok(Asset {
        width: clip.width,
        height: clip.height,
        duration: Some(clip.duration),
        data: clean,
        visual: super::estimate(w, h, frames),
    })
}
