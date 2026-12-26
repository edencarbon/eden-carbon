//! Windows' built-in codecs only, selected by an explicit decoder id.
//! Flatten alpha before generating a fresh JPEG, so transparent pixels
//! and camera/author metadata never become hidden inputs.
use super::{Abort, Asset, Fault};
use anyhow::{Result, bail, ensure};
use std::time::{Duration, Instant};
use windows::{
    Graphics::Imaging::{
        BitmapAlphaMode, BitmapDecoder, BitmapEncoder, BitmapInterpolationMode, BitmapPixelFormat,
        BitmapTransform, ColorManagementMode, ExifOrientationMode,
    },
    Storage::Streams::{
        Buffer, DataReader, DataWriter, InMemoryRandomAccessStream, InputStreamOptions,
    },
    Win32::System::WinRT::{RO_INIT_MULTITHREADED, RoInitialize, RoUninitialize},
};
use zeroize::{Zeroize, Zeroizing};

struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        // This worker owns one successful RoInitialize call.
        unsafe { RoUninitialize() }
    }
}

pub(super) fn static_png(data: &[u8]) -> bool {
    if !data.starts_with(b"\x89PNG\r\n\x1a\n") {
        return false;
    }
    let mut offset = 8;
    let mut chunks = 0;
    while let Some(header) = data.get(offset..offset + 8) {
        let n = u32::from_be_bytes([header[0], header[1], header[2], header[3]]) as usize;
        let kind = &header[4..8];
        if n > data.len() - offset || data.len() - offset - n < 12 || chunks >= 16_384 {
            return false;
        }
        if chunks == 0 && (kind != b"IHDR" || n != 13) {
            return false;
        }
        if matches!(kind, b"acTL" | b"fcTL" | b"fdAT") {
            return false;
        }
        offset += n + 12;
        if kind == b"IEND" {
            return n == 0 && offset == data.len();
        }
        chunks += 1;
    }
    false
}

fn valid_size(w: u32, h: u32) -> bool {
    w > 0 && h > 0 && w.max(h) <= 8192 && u64::from(w) * u64::from(h) <= 16_777_216
}

pub(super) fn flatten(pixels: &mut [u8]) {
    for px in pixels.chunks_exact_mut(4) {
        let a = u32::from(px[3]);
        for channel in &mut px[..3] {
            *channel = ((u32::from(*channel) * a + 255 * (255 - a) + 127) / 255) as u8;
        }
        px[3] = 255;
    }
}

pub(super) fn convert(data: Zeroizing<Vec<u8>>, png: bool, abort: &Abort) -> Result<Asset> {
    let end = Instant::now() + Duration::from_secs(20);
    macro_rules! wait {
        ($op:expr) => {{
            let job = $op?;
            loop {
                if abort.stopped() || Instant::now() >= end {
                    let _ = job.Cancel();
                    bail!(Fault::Image);
                }
                if job.Status()?.0 != 0 {
                    break;
                }
                std::thread::sleep(Duration::from_millis(8));
            }
            job.GetResults()?
        }};
    }
    if png {
        ensure!(static_png(&data), Fault::Image);
    } else {
        ensure!(
            data.starts_with(b"\xff\xd8\xff") && data.ends_with(b"\xff\xd9"),
            Fault::Image
        );
    }
    // SAFETY: this is a dedicated worker with no other apartment. All WinRT
    // values below are dropped before the matching uninitialize.
    unsafe { RoInitialize(RO_INIT_MULTITHREADED) }?;
    let _apartment = Apartment;
    let input = InMemoryRandomAccessStream::new()?;
    let writer = DataWriter::new()?;
    writer.WriteBytes(&data)?;
    let buffer = writer.DetachBuffer()?;
    ensure!(
        wait!(input.WriteAsync(&buffer)) as usize == data.len(),
        Fault::Image
    );
    drop(data);
    drop(buffer);
    drop(writer);
    input.Seek(0)?;
    let codec = if png {
        BitmapDecoder::PngDecoderId()?
    } else {
        BitmapDecoder::JpegDecoderId()?
    };
    let decoder = wait!(BitmapDecoder::CreateWithIdAsync(codec, &input));
    let (width, height) = (
        decoder.OrientedPixelWidth()?,
        decoder.OrientedPixelHeight()?,
    );
    let (raw_w, raw_h) = (decoder.PixelWidth()?, decoder.PixelHeight()?);
    ensure!(
        decoder.FrameCount()? == 1
            && valid_size(raw_w, raw_h)
            && ((width, height) == (raw_w, raw_h) || (width, height) == (raw_h, raw_w)),
        Fault::Image
    );
    let edge = raw_w.max(raw_h).max(1440);
    let scaled = |v: u32| (v * 1440 / edge).max(1);
    let (w, h) = (scaled(width), scaled(height));
    let transform = BitmapTransform::new()?;
    transform.SetScaledWidth(scaled(raw_w))?;
    transform.SetScaledHeight(scaled(raw_h))?;
    transform.SetInterpolationMode(BitmapInterpolationMode::Fant)?;
    let fmt = BitmapPixelFormat::Bgra8;
    let alpha = if png {
        BitmapAlphaMode::Straight
    } else {
        BitmapAlphaMode::Ignore
    };
    let provider = wait!(decoder.GetPixelDataTransformedAsync(
        fmt,
        alpha,
        &transform,
        ExifOrientationMode::RespectExifOrientation,
        ColorManagementMode::DoNotColorManage
    ));
    let mut pixels = provider.DetachPixelData()?;
    ensure!(
        pixels.len() == (w * h * 4) as usize && !abort.stopped(),
        Fault::Image
    );
    if png {
        flatten(&mut pixels);
    }
    let output = InMemoryRandomAccessStream::new()?;
    let encoder = wait!(BitmapEncoder::CreateAsync(
        BitmapEncoder::JpegEncoderId()?,
        &output
    ));
    encoder.SetIsThumbnailGenerated(false)?;
    encoder.SetPixelData(fmt, BitmapAlphaMode::Ignore, w, h, 96.0, 96.0, &pixels)?;
    wait!(encoder.FlushAsync());
    pixels[..].zeroize();
    drop(encoder);
    let bytes = output.Size()?;
    ensure!((4..=8 * 1024 * 1024).contains(&bytes), Fault::Image);
    output.Seek(0)?;
    let buffer = Buffer::Create(bytes as u32)?;
    let encoded = wait!(output.ReadAsync(&buffer, bytes as u32, InputStreamOptions::None));
    ensure!(encoded.Length()? as u64 == bytes, Fault::Image);
    let mut clean = Zeroizing::new(vec![0u8; bytes as usize]);
    DataReader::FromBuffer(&encoded)?.ReadBytes(&mut clean)?;
    ensure!(
        clean.starts_with(b"\xff\xd8\xff") && clean.ends_with(b"\xff\xd9"),
        Fault::Image
    );
    Ok(Asset {
        width,
        height,
        duration: None,
        data: clean,
        visual: super::estimate(w, h, 1),
    })
}
