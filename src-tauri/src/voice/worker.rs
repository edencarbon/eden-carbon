//! Same supervised transport for local speech synthesis and transcription.
//! The child has a private working directory and processes exactly one request.
use super::Task;
use crate::runtime::memory;
use anyhow::{Context, Result, ensure};
use std::io::{Read, Write};
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::process::{Child, Command};
use std::time::{Duration, Instant};
use windows_sys::Win32::System::JobObjects::*;
use zeroize::Zeroizing;

pub(super) struct Limits {
    pub memory: usize,
    pub seconds: u64,
    pub output: usize,
    pub error: &'static str,
}

fn job(child: &Child, limit: usize, error: &'static str) -> Result<OwnedHandle> {
    // SAFETY: job is created unnamed, owned once, and held until the child exits.
    unsafe {
        let raw = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        ensure!(!raw.is_null(), error);
        let owner = OwnedHandle::from_raw_handle(raw);
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            | JOB_OBJECT_LIMIT_PROCESS_MEMORY
            | JOB_OBJECT_LIMIT_ACTIVE_PROCESS;
        limits.BasicLimitInformation.ActiveProcessLimit = 1;
        limits.ProcessMemoryLimit = limit;
        ensure!(
            SetInformationJobObject(
                raw,
                JobObjectExtendedLimitInformation,
                (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                std::mem::size_of_val(&limits) as u32
            ) != 0
                && AssignProcessToJobObject(raw, child.as_raw_handle()) != 0,
            error
        );
        Ok(owner)
    }
}

pub(super) fn exchange(
    task: &Task<'_>,
    cmd: &mut Command,
    frame: &[u8],
    limits: Limits,
) -> Result<Zeroizing<Vec<u8>>> {
    let error = limits.error;
    task.scope()?;
    ensure!(
        memory::has_room(limits.memory as u64 + memory::HEADROOM)?,
        "Memoria insufficiente per la voce"
    );
    let mut child = cmd.spawn().context(error)?;
    let _job = match job(&child, limits.memory, error) {
        Ok(v) => v,
        Err(e) => {
            let _ = child.kill();
            let _ = child.wait();
            return Err(e);
        }
    };
    let mut stdin = child.stdin.take().context(error)?;
    let stdout = child.stdout.take().context(error)?;
    let now = Instant::now();
    let raw = std::thread::scope(|ctx| -> Result<Zeroizing<Vec<u8>>> {
        let sender = ctx.spawn(move || stdin.write_all(frame));
        let reader = ctx.spawn(move || -> std::io::Result<_> {
            let mut message = Zeroizing::new(Vec::new());
            stdout
                .take(limits.output as u64 + 1)
                .read_to_end(&mut message)?;
            Ok(message)
        });
        let wait = (|| -> Result<()> {
            let mut checked = Instant::now();
            loop {
                task.check()?;
                ensure!(
                    now.elapsed() < Duration::from_secs(limits.seconds),
                    "Tempo vocale scaduto"
                );
                if let Some(status) = child.try_wait()? {
                    ensure!(status.success(), "{}", error);
                    break;
                }
                if checked.elapsed() >= Duration::from_millis(500) {
                    task.scope()?;
                    ensure!(
                        memory::has_room(memory::HEADROOM)?,
                        "Memoria insufficiente per la voce"
                    );
                    checked = Instant::now();
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            Ok(())
        })();
        if wait.is_err() {
            let _ = child.kill();
            let _ = child.wait();
        }
        wait?;
        sender
            .join()
            .map_err(|_| anyhow::anyhow!(error))?
            .context(error)?;
        let result = reader
            .join()
            .map_err(|_| anyhow::anyhow!(error))?
            .context(error)?;
        ensure!(result.len() <= limits.output, "{}", error);
        Ok(result)
    })?;
    task.scope()?;
    Ok(raw)
}
