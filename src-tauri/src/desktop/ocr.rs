use super::{
    CANCELLED, EMPTY, Frame, INVALID, MAX_EDGE, MAX_PIXELS, MISSING, TOO_LONG, UNAVAILABLE, clean,
};
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value, json};
use std::time::{Duration, Instant};
use windows::{
    Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap},
    Media::Ocr::OcrEngine,
    Storage::Streams::DataWriter,
    Win32::System::Com::{CO_MTA_USAGE_COOKIE, CoDecrementMTAUsage, CoIncrementMTAUsage},
    Win32::System::WinRT::{RO_INIT_MULTITHREADED, RoInitialize, RoUninitialize},
};

// Keep the process MTA alive between visits. WinRT activation factories in
// windows-rs can be cached across worker calls and must stay valid for the
// lifetime of the app service, even on an otherwise single-apartment desktop.
pub(super) struct Lease(usize);
impl Lease {
    pub(super) fn acquire() -> Result<Self> {
        let token = unsafe { CoIncrementMTAUsage() }.context(UNAVAILABLE)?;
        Ok(Self(token.0 as usize))
    }
}
impl Drop for Lease {
    fn drop(&mut self) {
        // The non-dereferenced cookie is returned exactly once. Windows permits
        // release from a different thread when the app service shuts down.
        let _ = unsafe { CoDecrementMTAUsage(CO_MTA_USAGE_COOKIE(self.0 as _)) };
    }
}

struct Apartment;
impl Apartment {
    fn open() -> Result<Self> {
        // Every successful WinRT initialization on this worker needs one matching
        // uninitialize. No COM object crosses threads or outlives this guard.
        unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.context(UNAVAILABLE)?;
        Ok(Self)
    }
}
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { RoUninitialize() }
    }
}

pub(super) fn inventory() -> Result<Value> {
    let _apartment = Apartment::open()?;
    let langs = OcrEngine::AvailableRecognizerLanguages().context(UNAVAILABLE)?;
    let max = OcrEngine::MaxImageDimension().context(UNAVAILABLE)?;
    let mut tags = Vec::new();
    for i in 0..langs.Size().context(UNAVAILABLE)? {
        let lang = langs.GetAt(i).context(UNAVAILABLE)?;
        tags.push(lang.LanguageTag().context(UNAVAILABLE)?.to_string());
    }
    tags.sort();
    tags.dedup();
    Ok(json!({"languages":tags,"edge":(max as usize).min(MAX_EDGE),"pixels":MAX_PIXELS}))
}

pub(super) fn read(frame: Frame, cancelled: impl Fn() -> bool) -> Result<Vec<String>> {
    ensure!(!cancelled(), CANCELLED);
    let _apartment = Apartment::open()?;
    let edge = OcrEngine::MaxImageDimension().context(UNAVAILABLE)? as usize;
    ensure!(frame.width <= edge && frame.height <= edge, INVALID);
    let langs = OcrEngine::AvailableRecognizerLanguages().context(UNAVAILABLE)?;
    let mut engine = None;
    for i in 0..langs.Size().context(UNAVAILABLE)? {
        let lang = langs.GetAt(i).context(UNAVAILABLE)?;
        if lang.LanguageTag().context(UNAVAILABLE)?.to_string() == frame.tag {
            engine = Some(OcrEngine::TryCreateFromLanguage(&lang).context(MISSING)?);
            break;
        }
    }
    let engine = engine.context(MISSING)?;
    let writer = DataWriter::new().context(UNAVAILABLE)?;
    writer.WriteBytes(&frame.gray).context(UNAVAILABLE)?;
    let buffer = writer.DetachBuffer().context(UNAVAILABLE)?;
    let bitmap = SoftwareBitmap::CreateCopyFromBuffer(
        &buffer,
        BitmapPixelFormat::Gray8,
        frame.width as i32,
        frame.height as i32,
    )
    .context(INVALID)?;
    drop(frame);
    drop(buffer);
    drop(writer);
    ensure!(!cancelled(), CANCELLED);
    let task = engine.RecognizeAsync(&bitmap).context(UNAVAILABLE)?;
    let deadline = Instant::now() + Duration::from_secs(30);
    // AsyncStatus.Started is zero. GetResults propagates cancellation and failures.
    loop {
        if cancelled() || Instant::now() >= deadline {
            let _ = task.Cancel();
            bail!(CANCELLED);
        }
        if task.Status().context(UNAVAILABLE)?.0 != 0 {
            break;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    let result = task.GetResults().context(UNAVAILABLE)?;
    let _ = bitmap.Close();
    let entries = result.Lines().context(UNAVAILABLE)?;
    let mut lines = Vec::new();
    let mut bytes = 0;
    for i in 0..entries.Size().context(UNAVAILABLE)? {
        ensure!(!cancelled(), CANCELLED);
        let entry = entries.GetAt(i).context(UNAVAILABLE)?;
        let text = clean(&entry.Text().context(UNAVAILABLE)?.to_string());
        bytes += text.len();
        ensure!(bytes <= 128_000 && lines.len() < 2048, TOO_LONG);
        if !text.is_empty() {
            lines.push(text)
        }
    }
    ensure!(!lines.is_empty(), EMPTY);
    Ok(lines)
}
