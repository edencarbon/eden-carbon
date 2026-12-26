//! Windows SAPI is restricted to in-memory 16 kHz, mono, signed PCM16. Neither
//! the default microphone nor an audio sink is ever opened by this module.
use super::engines::Engine;
use anyhow::{Result, ensure};
use std::ptr::null_mut;
use std::time::{Duration, Instant};
use windows::Win32::{
    Foundation::HGLOBAL,
    Media::{Audio::WAVEFORMATEX, Speech::*},
    System::Com::{StructuredStorage::CreateStreamOnHGlobal, *},
};
use windows::core::{GUID, IUnknown, Interface, PCWSTR, PWSTR};

// SPDFID_WaveFormatEx from SAPI. All streams are raw PCM, never paths.
const WAVE: GUID = GUID::from_u128(0xc31adbae_527f_4ff5_a230_f62bb61ff70c);
const SAMPLE_RATE: u32 = 16_000;
pub(super) const BYTES_PER_SEC: usize = (2 * SAMPLE_RATE) as usize;
pub(super) const MAX_SPEECH: usize = BYTES_PER_SEC * 90;
const TIMEOUT: &str = "Tempo vocale scaduto";
struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        // SAFETY: exactly balances the successful call in the same scoped thread.
        unsafe { CoUninitialize() }
    }
}
pub(super) fn with_com<T: Send>(work: impl FnOnce() -> Result<T> + Send) -> Result<T> {
    // The Tauri worker pool may already have another COM apartment. Never share
    // COM objects between threads, or uninitialize the caller's apartment.
    std::thread::scope(|scope| {
        let task = std::thread::Builder::new()
            .name("eden-voice".into())
            .spawn_scoped(scope, move || {
                // SAFETY: the scoped worker is new and owns all its COM handles.
                unsafe { CoInitializeEx(None, COINIT_MULTITHREADED).ok()? }
                let _apartment = Apartment;
                work()
            })?;
        task.join()
            .map_err(|_| anyhow::anyhow!("Motore vocale non disponibile"))?
    })
}
fn wide(input: &str) -> Vec<u16> {
    input.encode_utf16().chain([0]).collect()
}
fn token(engine: &Engine) -> Result<ISpObjectToken> {
    let id = wide(&engine.token);
    // SAFETY: callers own a COM apartment and id is NUL terminated. Never create
    // a token if the machine no longer contains the approved installed engine.
    unsafe {
        let t: ISpObjectToken = CoCreateInstance(&SpObjectToken, None, CLSCTX_INPROC_SERVER)?;
        t.SetId(PCWSTR::null(), PCWSTR(id.as_ptr()), false)?;
        Ok(t)
    }
}
fn stream(data: &[u8]) -> Result<(IStream, ISpStream)> {
    let fmt = WAVEFORMATEX {
        wFormatTag: 1,
        nChannels: 1,
        nSamplesPerSec: SAMPLE_RATE,
        nAvgBytesPerSec: 2 * SAMPLE_RATE,
        nBlockAlign: 2,
        wBitsPerSample: 16,
        cbSize: 0,
    };
    // SAFETY: CreateStreamOnHGlobal owns and frees its allocation. The Write
    // buffer is valid for data.len() bytes. SAPI retains the base stream.
    unsafe {
        let base = CreateStreamOnHGlobal(HGLOBAL::default(), true)?;
        if !data.is_empty() {
            let mut count = 0;
            base.Write(data.as_ptr().cast(), data.len() as u32, Some(&mut count))
                .ok()?;
            ensure!(count as usize == data.len());
            base.Seek(0, STREAM_SEEK_SET, None)?;
        }
        let sp: ISpStream = CoCreateInstance(&SpStream, None, CLSCTX_INPROC_SERVER)?;
        sp.SetBaseStream(&base, &WAVE, &fmt)?;
        Ok((base, sp))
    }
}
fn read(base: &IStream) -> Result<Vec<u8>> {
    let mut length = 0;
    // SAFETY: size and read count are both checked. The stream was created in
    // this apartment and is read only after synthesis completed.
    unsafe {
        base.Seek(0, STREAM_SEEK_END, Some(&mut length))?;
        ensure!((2..=MAX_SPEECH as u64).contains(&length) && length.is_multiple_of(2));
        base.Seek(0, STREAM_SEEK_SET, None)?;
        let mut pcm = vec![0; length as usize];
        let mut got = 0;
        base.Read(pcm.as_mut_ptr().cast(), length as u32, Some(&mut got))
            .ok()?;
        ensure!(got as u64 == length);
        Ok(pcm)
    }
}
pub(super) fn synthesize(
    engine: &Engine,
    text: &str,
    rate: i32,
    check: &dyn Fn() -> Result<()>,
) -> Result<Vec<u8>> {
    ensure!(engine.mode == "voice");
    check()?;
    let (base, target) = stream(&[])?;
    let token = token(engine)?;
    let input = wide(text);
    let started = Instant::now();
    // SAFETY: only Speak after SetOutput succeeded on a memory stream. A forced
    // plain-text flag keeps user input and model responses out of the XML parser.
    unsafe {
        let voice: ISpVoice = CoCreateInstance(&SpVoice, None, CLSCTX_INPROC_SERVER)?;
        voice.SetOutput(&target, false)?;
        voice.SetVoice(&token)?;
        voice.SetRate(rate)?;
        voice.SetVolume(100)?;
        check()?;
        voice.Speak(
            PCWSTR(input.as_ptr()),
            (SVSFlagsAsync.0 | SVSFIsNotXML.0) as u32,
            None,
        )?;
        let outcome = (|| -> Result<()> {
            loop {
                check()?;
                ensure!(started.elapsed() < Duration::from_secs(30), TIMEOUT);
                let mut status = SPVOICESTATUS::default();
                voice.GetStatus(&mut status, null_mut())?;
                status.hrLastResult.ok()?;
                if status.dwRunningState == SPRS_DONE.0 as u32 {
                    break;
                }
                std::thread::sleep(Duration::from_millis(20));
            }
            Ok(())
        })();
        if let Err(e) = outcome {
            let _ = voice.Speak(PCWSTR::null(), SVSFPurgeBeforeSpeak.0 as u32, None);
            return Err(e);
        }
        drop(voice);
        drop(target);
    }
    check()?;
    read(&base)
}
fn recognized(event: &SPEVENT) -> Result<Option<String>> {
    // SPEVENT stores two contiguous 16-bit enum fields in the low DWORD.
    let code = event._bitfield & 0xffff;
    let kind = event._bitfield >> 16;
    if event.lParam.0 == 0 {
        return Ok(None);
    }
    let raw = event.lParam.0 as *mut std::ffi::c_void;
    // SAFETY: the SAPI event transfers ownership of its typed lParam to us.
    // Release object/token references exactly once and free CoTaskMem strings.
    unsafe {
        if kind == SPET_LPARAM_IS_OBJECT.0 || kind == SPET_LPARAM_IS_TOKEN.0 {
            let object = IUnknown::from_raw(raw);
            if code != SPEI_RECOGNITION.0 {
                return Ok(None);
            }
            let result = object.cast::<ISpRecoResult>()?;
            let mut text = PWSTR::null();
            result.GetText(0, u32::MAX, true, &mut text, None)?;
            if text.is_null() {
                return Ok(None);
            }
            let phrase = text.to_string();
            CoTaskMemFree(Some(text.0.cast()));
            return Ok(Some(phrase?));
        }
        if kind == SPET_LPARAM_IS_POINTER.0 || kind == SPET_LPARAM_IS_STRING.0 {
            CoTaskMemFree(Some(raw));
        }
    }
    Ok(None)
}
pub(super) fn recognize(
    engine: &Engine,
    pcm: &[u8],
    check: &dyn Fn() -> Result<()>,
) -> Result<String> {
    ensure!(engine.mode == "dictation");
    check()?;
    let token = token(engine)?;
    let (_base, input) = stream(pcm)?;
    let start = Instant::now();
    // SAFETY: only an in-process recognizer with a private PCM stream is used.
    // SetInput is mandatory, and occurs before the first active grammar.
    unsafe {
        let reco: ISpRecognizer =
            CoCreateInstance(&SpInprocRecognizer, None, CLSCTX_INPROC_SERVER)?;
        reco.SetRecognizer(&token)?;
        reco.SetRecoState(SPRST_INACTIVE)?;
        reco.SetInput(&input, false)?;
        let ctx = reco.CreateRecoContext()?;
        ctx.SetNotifyWin32Event()?;
        let mask = (1u64 << SPEI_RESERVED1.0)
            | (1u64 << SPEI_RESERVED2.0)
            | (1u64 << SPEI_END_SR_STREAM.0)
            | (1u64 << SPEI_RECOGNITION.0);
        ctx.SetInterest(mask, mask)?;
        let grammar = ctx.CreateGrammar(1)?;
        let _ = reco.SetPropertyNum(SPPROP_ADAPTATION_ON, 0);
        grammar.LoadDictation(PCWSTR::null(), SPLO_STATIC)?;
        grammar.SetDictationState(SPRS_ACTIVE)?;
        check()?;
        reco.SetRecoState(SPRST_ACTIVE_ALWAYS)?;
        let outcome = (|| -> Result<String> {
            let mut words = Vec::new();
            loop {
                check()?;
                ensure!(start.elapsed() < Duration::from_secs(35), TIMEOUT);
                let mut event = SPEVENT::default();
                let mut count = 0;
                ctx.GetEvents(1, &mut event, &mut count)?;
                if count == 0 {
                    ctx.WaitForNotifyEvent(25)?;
                    continue;
                }
                if let Some(phrase) = recognized(&event)? {
                    let part = phrase.trim();
                    if !part.is_empty() {
                        ensure!(words.len() < 200 && part.len() < 8000);
                        words.push(part.to_owned())
                    }
                }
                if event._bitfield & 0xffff == SPEI_END_SR_STREAM.0 {
                    break;
                }
            }
            Ok(words.join(" "))
        })();
        let _ = reco.SetRecoState(SPRST_INACTIVE_WITH_PURGE);
        outcome
    }
}
