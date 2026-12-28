use super::{
    LocalModel, Plan,
    integrity::{BASALT, Candidate, EXE, PYTHON, verified},
    transport,
};
use crate::{Service, runtime::memory, util::*};
use anyhow::{Context, Result, bail, ensure};
use std::{
    fs::File,
    io::Write,
    net::{Ipv4Addr, TcpListener},
    os::windows::{
        io::{AsRawHandle, OwnedHandle},
        process::CommandExt,
    },
    process::{Child, Command, Stdio},
    time::{Duration, Instant},
};
use windows_sys::Win32::System::{
    JobObjects::*,
    Threading::{BELOW_NORMAL_PRIORITY_CLASS, CREATE_NO_WINDOW},
};

#[cfg(test)]
mod unload_tests;

const MIB: u64 = 1024 * 1024;
const MAX_HOST_MIB: u64 = 26624;
const PROMPT: &str = r#"import sys
k=sys.stdin.buffer.readline(128).strip().decode("ascii")
if len(k)!=64 or not k.isalnum(): sys.exit(2)
import runpy
sys.argv.extend(["--api-key",k])
runpy.run_module("serve.server",run_name="__main__")
"#;

// Keep read handles throughout the session to prevent model replacement or
// cleanup of the runtime while the resident is still consuming these files.
pub(super) struct Resident {
    pub child: Child,
    pub model: LocalModel,
    pub plan: Plan,
    group: Option<OwnedHandle>,
    _files: Vec<File>,
}
impl Resident {
    // The CUDA worker belongs to the same job as the Python launcher.
    // Terminating only the launcher cannot establish that its worker exited.
    pub(super) fn begin_release(&mut self) -> Result<()> {
        if let Some(job) = &self.group {
            // SAFETY: this is the owned, unnamed job created for this resident.
            ensure!(
                unsafe { TerminateJobObject(job.as_raw_handle(), 1) } != 0,
                super::unload::UNCONFIRMED
            );
        } else {
            // Isolated tests can supply a single child without a job.
            self.child.kill().context(super::unload::UNCONFIRMED)?;
        }
        Ok(())
    }

    pub(super) fn released(&mut self) -> Result<bool> {
        if self
            .child
            .try_wait()
            .context(super::unload::UNCONFIRMED)?
            .is_none()
        {
            return Ok(false);
        }
        let Some(job) = &self.group else {
            return Ok(true);
        };
        let mut info = JOBOBJECT_BASIC_ACCOUNTING_INFORMATION::default();
        // SAFETY: job is held for the duration of this call. The API fills
        // the given fixed-size accounting buffer and retains no pointer.
        ensure!(
            unsafe {
                QueryInformationJobObject(
                    job.as_raw_handle(),
                    JobObjectBasicAccountingInformation,
                    std::ptr::from_mut(&mut info).cast(),
                    std::mem::size_of::<JOBOBJECT_BASIC_ACCOUNTING_INFORMATION>() as u32,
                    std::ptr::null_mut(),
                )
            } != 0,
            super::unload::UNCONFIRMED
        );
        Ok(info.ActiveProcesses == 0)
    }
}
impl Drop for Resident {
    fn drop(&mut self) {
        drop(self.group.take());
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn bound(group: &OwnedHandle) -> Result<()> {
    let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
    limits.BasicLimitInformation.LimitFlags =
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_JOB_MEMORY;
    limits.JobMemoryLimit = (MAX_HOST_MIB * MIB) as usize;
    let rate = JOBOBJECT_CPU_RATE_CONTROL_INFORMATION {
        ControlFlags: JOB_OBJECT_CPU_RATE_CONTROL_ENABLE | JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP,
        Anonymous: JOBOBJECT_CPU_RATE_CONTROL_INFORMATION_0 { CpuRate: 1200 },
    };
    // SAFETY: this job remains open for both calls, and both inputs match the
    // requested Windows information classes and live until the call returns.
    let ok = unsafe {
        SetInformationJobObject(
            group.as_raw_handle(),
            JobObjectExtendedLimitInformation,
            (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
            std::mem::size_of_val(&limits) as u32,
        ) != 0
            && SetInformationJobObject(
                group.as_raw_handle(),
                JobObjectCpuRateControlInformation,
                (&rate as *const JOBOBJECT_CPU_RATE_CONTROL_INFORMATION).cast(),
                std::mem::size_of_val(&rate) as u32,
            ) != 0
    };
    ensure!(ok, "Impossibile applicare i limiti di memoria e CPU");
    Ok(())
}

pub(super) fn guard(s: &Service, required: Option<u64>) -> Result<()> {
    let initial = required.is_some();
    let host = if initial { 34 * 1024 } else { 16 * 1024 };
    ensure!(
        memory::has_room(host * MIB)?,
        "Memoria di sistema insufficiente per avviare o mantenere il motore"
    );
    let gpu = s
        .machine()
        .sample()
        .context("Dati GPU non disponibili. Verifica il driver NVIDIA")?;
    let free = gpu["total"]
        .as_u64()
        .unwrap_or_default()
        .saturating_sub(gpu["used"].as_u64().unwrap_or(u64::MAX))
        / MIB;
    ensure!(
        free >= required.unwrap_or(super::RESERVE - 512),
        "VRAM insufficiente. Riduci contesto o sessioni simultanee"
    );
    ensure!(
        gpu["temperature"]
            .as_u64()
            .is_some_and(|t| t < if initial { 65 } else { 79 }),
        "Temperatura della GPU elevata o non disponibile"
    );
    Ok(())
}

fn command(s: &Service, candidate: &Candidate, plan: &Plan, model: &LocalModel) -> Result<Command> {
    let base = s.root.join("Componenti").join(BASALT);
    let system = crate::hardware::system_dir().context("Cartella di sistema non disponibile")?;
    let windows = system.parent().context("Cartella Windows non valida")?;
    let scratch = directory(&s.root, "Componenti/Sessions")?;
    let bin = base.join("bin");
    let path = std::env::join_paths([&bin, &system])?;
    let mut cmd = Command::new(base.join(PYTHON));
    cmd.current_dir(&base)
        .env_clear()
        .env("SystemRoot", windows)
        .env("WINDIR", windows)
        .env("PATH", path)
        .env("NO_COLOR", "1")
        .env("OMP_WAIT_POLICY", "PASSIVE")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY_CLASS);
    for var in ["USERPROFILE", "HOME", "TMP", "TEMP", "LOCALAPPDATA"] {
        cmd.env(var, &scratch);
    }
    for var in [
        "OMP_NUM_THREADS",
        "OMP_THREAD_LIMIT",
        "MKL_NUM_THREADS",
        "OPENBLAS_NUM_THREADS",
        "NUMEXPR_NUM_THREADS",
    ] {
        cmd.env(var, "1");
    }
    for var in [
        "SYSTEMDRIVE",
        "PROGRAMDATA",
        "PROCESSOR_ARCHITECTURE",
        "NUMBER_OF_PROCESSORS",
    ] {
        if let Some(val) = std::env::var_os(var) {
            cmd.env(var, val);
        }
    }
    cmd.args(["-I", "-S", "-B", "-c", PROMPT, "--engine-bin"])
        .arg(base.join(EXE))
        .arg("--model")
        .arg(&candidate.path)
        .args([
            "--alias",
            &model.id,
            "--host",
            "127.0.0.1",
            "--port",
            &model.port.to_string(),
            "--gpu",
            "0",
            "--kv",
            "int8",
            "--max-context",
            &plan.context.to_string(),
            "--max-running",
            &plan.parallel.to_string(),
            "--vision",
            "dynamic",
            "--spec",
            "16",
            // Share a small pinned host pool across all slots. No reduction
            // to the context length, precision, or reply budget.
            "--checkpoint-pool-mib",
            "512",
            "--vram-reserve-mib",
            &super::RESERVE.to_string(),
            "--image-remote-only",
            "--reasoning-effort",
            &plan.reasoning,
        ]);
    Ok(cmd)
}

pub(super) fn start(
    s: &Service,
    generation: &str,
    plan: &Plan,
    item: &Candidate,
) -> Result<Resident> {
    let keep = || s.starting_managed(generation);
    let estimate = plan.estimate(item.bytes);
    guard(s, Some(estimate))?;
    let mut files = verified(&s.root, BASALT, &[PYTHON, EXE], &keep)
        .context("Verifica del runtime Basalt non riuscita")?;
    files.push(
        item.lock(&keep)
            .context("Verifica del modello Basalt non riuscita")?,
    );
    ensure!(keep(), "Avvio annullato");
    guard(s, Some(estimate))?;
    let held = TcpListener::bind((Ipv4Addr::LOCALHOST, 8082))
        .or_else(|_| TcpListener::bind((Ipv4Addr::LOCALHOST, 0)))?;
    let model = LocalModel {
        id: item.name.clone(),
        port: held.local_addr()?.port(),
        pid: 0,
        token: format!("{}{}", new_id(), new_id()),
        generation: generation.to_owned(),
    };
    let mut cmd = command(s, item, plan, &model)?;
    drop(held);
    let child = cmd.spawn().context("Avvio di Basalt non riuscito")?;
    let mut running = Resident {
        model: LocalModel {
            pid: child.id(),
            ..model
        },
        child,
        group: None,
        plan: plan.clone(),
        _files: files,
    };
    // The launcher blocks on an inherited pipe. Only after admission to our
    // kill-on-close job may it receive a secret and start the CUDA process.
    let group = crate::runtime::child_group(&running.child)?;
    bound(&group)?;
    running.group = Some(group);
    ensure!(keep(), "Avvio annullato");
    let mut pipe = running
        .child
        .stdin
        .take()
        .context("Avvio del servizio non disponibile")?;
    writeln!(pipe, "{}", running.model.token)?;
    drop(pipe);
    let start = Instant::now();
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?;
    while start.elapsed() < Duration::from_secs(150) {
        ensure!(keep(), "Avvio annullato");
        ensure!(
            running.child.try_wait()?.is_none(),
            "Basalt si è chiuso. Verifica il modello, il driver e la memoria disponibile"
        );
        guard(s, None)?;
        if crate::loopback::listener(running.model.port, running.model.pid).is_ok() {
            let ready = rt.block_on(async {
                tokio::time::timeout(Duration::from_secs(2), transport::ready(&running.model)).await
            });
            if matches!(ready, Ok(Ok(true))) && keep() {
                return Ok(running);
            }
        }
        std::thread::sleep(Duration::from_millis(300));
    }
    bail!("Basalt non ha confermato il caricamento entro il tempo previsto")
}
