use super::{
    LocalModel, Plan,
    integrity::{BASALT, Candidate, EXE, PYTHON, verified},
    progress::Phase,
    transport,
};
use crate::{Service, runtime::memory, util::*};
use anyhow::{Context, Result, anyhow, bail, ensure};
use std::{
    cell::Cell,
    fs::File,
    io::Write,
    net::{Ipv4Addr, TcpListener},
    os::windows::{
        io::{AsRawHandle, OwnedHandle},
        process::CommandExt,
    },
    path::Path,
    process::{Child, Command, ExitStatus, Stdio},
    time::{Duration, Instant},
};
use windows_sys::Win32::System::{
    JobObjects::*,
    Threading::{BELOW_NORMAL_PRIORITY_CLASS, CREATE_NO_WINDOW},
};

#[cfg(test)]
mod startup_tests;
#[cfg(test)]
mod unload_tests;

const MIB: u64 = 1024 * 1024;
const DENSE_HOST_MIB: u64 = 26624;
const GPU_MEMORY_UNKNOWN: &str = "Dati sulla memoria GPU non disponibili";
const PORT_UNAVAILABLE: &str = "Impossibile riservare la porta locale per Basalt";
const SERVICE_UNAVAILABLE: &str = "Avvio del servizio non disponibile";
const LOADING_EXIT: &str = "Basalt si è chiuso durante il caricamento";
const PROCESS_UNKNOWN: &str = "Impossibile verificare il processo Basalt";
pub(super) const RUNTIME_FAILED: &str = "Verifica del runtime Basalt non riuscita";
const MODEL_FAILED: &str = "Verifica del modello Basalt non riuscita";
const PROMPT: &str = r#"import sys
k=sys.stdin.buffer.readline(128).strip().decode("ascii")
if len(k)!=64 or not k.isalnum(): sys.exit(2)
if not (sys.flags.isolated and sys.flags.no_site and sys.dont_write_bytecode): sys.exit(2)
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
    pub hybrid: bool,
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

fn bound(group: &OwnedHandle, hybrid: bool, max_host_mib: u64) -> Result<()> {
    let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
    limits.BasicLimitInformation.LimitFlags =
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_JOB_MEMORY;
    limits.JobMemoryLimit = (max_host_mib * MIB) as usize;
    let rate = JOBOBJECT_CPU_RATE_CONTROL_INFORMATION {
        ControlFlags: JOB_OBJECT_CPU_RATE_CONTROL_ENABLE | JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP,
        Anonymous: JOBOBJECT_CPU_RATE_CONTROL_INFORMATION_0 {
            CpuRate: if hybrid { 4500 } else { 1200 },
        },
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

pub(super) fn guard(s: &Service, required: Option<u64>, hybrid: bool) -> Result<()> {
    let initial = required.is_some();
    let host = if initial {
        super::hybrid::HOST_START_MIB
    } else if hybrid {
        // Basalt first trims its own caches at HOST_RESERVE_MIB. Leave
        // space for this recovery before EDEN's last-resort shutdown.
        super::hybrid::WATCHDOG_MIB
    } else {
        16 * 1024
    };
    ensure!(
        memory::has_room(host * MIB)?,
        "Memoria di sistema insufficiente per avviare o mantenere il motore"
    );
    check_gpu(s.machine().sample().as_ref(), required)
}

fn check_gpu(sample: Option<&serde_json::Value>, required: Option<u64>) -> Result<()> {
    let gpu = sample.context("Dati GPU non disponibili. Verifica il driver NVIDIA")?;
    let total = gpu["total"]
        .as_u64()
        .filter(|&bytes| bytes > 0)
        .context(GPU_MEMORY_UNKNOWN)?;
    let used = gpu["used"].as_u64().context(GPU_MEMORY_UNKNOWN)?;
    let free = total.checked_sub(used).context(GPU_MEMORY_UNKNOWN)? / MIB;
    ensure!(
        free >= required.unwrap_or(super::RESERVE - 512),
        "VRAM insufficiente. Riduci contesto o sessioni simultanee"
    );
    let temperature = gpu["temperature"]
        .as_u64()
        .context("Temperatura della GPU non disponibile")?;
    let limit = if required.is_some() { 65 } else { 79 };
    ensure!(temperature < limit, "Temperatura della GPU troppo alta");
    Ok(())
}

fn command(root: &Path, candidate: &Candidate, plan: &Plan, model: &LocalModel) -> Result<Command> {
    let base = root.join("Componenti").join(BASALT);
    let system = crate::hardware::system_dir().context("Cartella di sistema non disponibile")?;
    let windows = system.parent().context("Cartella Windows non valida")?;
    let scratch =
        directory(root, "Componenti/Sessions").map_err(|_| anyhow!(SERVICE_UNAVAILABLE))?;
    let bin = base.join("bin");
    let path = std::env::join_paths([&bin, &system]).map_err(|_| anyhow!(SERVICE_UNAVAILABLE))?;
    let mut cmd = Command::new(base.join(PYTHON));
    cmd.current_dir(&base)
        .env_clear()
        .env("SystemRoot", windows)
        .env("WINDIR", windows)
        .env("PATH", path)
        // The isolated launcher uses -B. Pass the same policy to Python
        // children that inherit the environment rather than its flags.
        .env("PYTHONDONTWRITEBYTECODE", "1")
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
            &candidate.spec().to_string(),
            "--checkpoint-pool-mib",
            &candidate.checkpoint_mib().to_string(),
            "--vram-reserve-mib",
            &super::RESERVE.to_string(),
            "--image-remote-only",
            "--reasoning-effort",
            &plan.reasoning,
        ]);
    if candidate.hybrid {
        cmd.args([
            "--ram-reserve-mib",
            &super::hybrid::HOST_RESERVE_MIB.to_string(),
        ]);
    }
    Ok(cmd)
}

// Treat any launcher exit before readiness as an interrupted load. The
// exit code alone cannot establish why Python or its worker terminated.
fn check_launcher(status: std::io::Result<Option<ExitStatus>>) -> Result<()> {
    match status {
        Ok(None) => Ok(()),
        Ok(Some(_)) => bail!(LOADING_EXIT),
        Err(_) => bail!(PROCESS_UNKNOWN),
    }
}

fn verify_input<T>(
    keep: &dyn Fn() -> bool,
    failure: &'static str,
    verify: impl FnOnce(&dyn Fn() -> bool) -> Result<T>,
) -> Result<T> {
    // A quick resume after a cancelled read must not look like damaged files.
    let running = Cell::new(true);
    let check = || {
        running.set(running.get() && keep());
        running.get()
    };
    let result = verify(&check);
    ensure!(check(), "Avvio annullato");
    result.map_err(|_| anyhow!(failure))
}

pub(super) fn start(
    s: &Service,
    generation: &str,
    plan: &Plan,
    item: &Candidate,
) -> Result<Resident> {
    let keep = || s.starting_managed(generation);
    if item.hybrid {
        super::hybrid::check(plan)?;
    }
    let estimate = item.required(plan);
    guard(s, Some(estimate), item.hybrid)?;
    let mut files = verify_input(&keep, RUNTIME_FAILED, |check| {
        verified(&s.root, BASALT, &[PYTHON, EXE], check)
    })?;
    let progress = |done| {
        s.managed.set_phase(
            generation,
            Phase::Model {
                done,
                total: item.bytes,
            },
        )
    };
    progress(0);
    files.push(verify_input(&keep, MODEL_FAILED, |check| {
        item.lock(check, &progress)
    })?);
    s.managed.set_phase(generation, Phase::Loading);
    guard(s, Some(estimate), item.hybrid)?;
    let max_host_mib = if item.hybrid {
        let available = memory::usable_mib()
            .context("Memoria di sistema insufficiente per avviare o mantenere il motore")?;
        super::hybrid::host_limit_mib(available)?
    } else {
        DENSE_HOST_MIB
    };
    let held = TcpListener::bind((Ipv4Addr::LOCALHOST, 8082))
        .or_else(|_| TcpListener::bind((Ipv4Addr::LOCALHOST, 0)))
        .map_err(|_| anyhow!(PORT_UNAVAILABLE))?;
    let address = held.local_addr().map_err(|_| anyhow!(PORT_UNAVAILABLE))?;
    let model = LocalModel {
        id: item.name.clone(),
        port: address.port(),
        pid: 0,
        token: format!("{}{}", new_id(), new_id()),
        generation: generation.to_owned(),
    };
    let mut cmd = command(&s.root, item, plan, &model)?;
    drop(held);
    let child = cmd
        .spawn()
        .map_err(|_| anyhow!("Avvio di Basalt non riuscito"))?;
    let mut running = Resident {
        model: LocalModel {
            pid: child.id(),
            ..model
        },
        child,
        group: None,
        plan: plan.clone(),
        hybrid: item.hybrid,
        _files: files,
    };
    // The launcher blocks on an inherited pipe. Only after admission to our
    // kill-on-close job may it receive a secret and start the CUDA process.
    let group = crate::runtime::child_group(&running.child)?;
    bound(&group, item.hybrid, max_host_mib)?;
    running.group = Some(group);
    ensure!(keep(), "Avvio annullato");
    let mut pipe = running.child.stdin.take().context(SERVICE_UNAVAILABLE)?;
    if writeln!(pipe, "{}", running.model.token).is_err() {
        check_launcher(running.child.try_wait())?;
        bail!(SERVICE_UNAVAILABLE);
    }
    drop(pipe);
    let start = Instant::now();
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|_| anyhow!("Impossibile inizializzare il collegamento locale a Basalt"))?;
    while start.elapsed() < Duration::from_secs(if item.hybrid { 240 } else { 150 }) {
        ensure!(keep(), "Avvio annullato");
        check_launcher(running.child.try_wait())?;
        guard(s, None, item.hybrid)?;
        if crate::loopback::listener(running.model.port, running.model.pid).is_ok() {
            s.managed.set_phase(generation, Phase::Connecting);
            let ready = rt.block_on(async {
                tokio::time::timeout(
                    Duration::from_secs(2),
                    transport::ready(&running.model, plan.context),
                )
                .await
            });
            match ready {
                Ok(Ok(transport::Readiness::Ready)) if keep() => return Ok(running),
                Ok(Ok(transport::Readiness::WrongContext)) => {
                    bail!(
                        "Basalt ha segnalato una finestra di contesto diversa da quella richiesta"
                    );
                }
                _ => {}
            }
        }
        std::thread::sleep(Duration::from_millis(300));
    }
    // The launcher may have exited during the last readiness check. Only
    // classify a timeout by the listener we can still attribute to it now.
    ensure!(keep(), "Avvio annullato");
    check_launcher(running.child.try_wait())?;
    if crate::loopback::listener(running.model.port, running.model.pid).is_ok() {
        bail!("Basalt non ha confermato il modello sulla porta locale entro il tempo previsto")
    }
    bail!("Impossibile confermare la porta locale di Basalt entro il tempo previsto")
}

#[cfg(test)]
mod diagnostics {
    use super::*;
    use serde_json::json;
    use std::os::windows::process::ExitStatusExt;

    #[test]
    fn early_exit_and_status_failure_are_distinct_and_redacted() {
        assert!(check_launcher(Ok(None)).is_ok());
        for code in [0, 1, 0xc0000005] {
            let result = check_launcher(Ok(Some(ExitStatus::from_raw(code))));
            assert_eq!(result.unwrap_err().to_string(), LOADING_EXIT);
        }
        let error = std::io::Error::other("private system detail");
        let result = check_launcher(Err(error)).unwrap_err();
        assert_eq!(format!("{result:#}"), PROCESS_UNKNOWN);
    }

    #[test]
    fn missing_gpu_readings_do_not_imply_overheating_or_low_vram() {
        let required = Some(20 * 1024);
        assert_eq!(
            check_gpu(None, required).unwrap_err().to_string(),
            "Dati GPU non disponibili. Verifica il driver NVIDIA"
        );
        for sample in [
            json!({"total": 1}),
            json!({"total": 0, "used": 0}),
            json!({"total": 1, "used": 2}),
        ] {
            assert_eq!(
                check_gpu(Some(&sample), required).unwrap_err().to_string(),
                GPU_MEMORY_UNKNOWN
            );
        }
        let sample = json!({"total": 20 * 1024 * MIB, "used": 0, "temperature": null});
        assert_eq!(
            check_gpu(Some(&sample), required).unwrap_err().to_string(),
            "Temperatura della GPU non disponibile"
        );
    }

    #[test]
    fn startup_and_running_thresholds_are_preserved() {
        for (required, minimum, limit) in [(Some(20 * 1024), 20 * 1024, 65), (None, 3584, 79)] {
            let mut sample = json!({"total": minimum * MIB, "used": 0, "temperature": limit - 1});
            assert!(check_gpu(Some(&sample), required).is_ok());
            sample["temperature"] = json!(limit);
            assert_eq!(
                check_gpu(Some(&sample), required).unwrap_err().to_string(),
                "Temperatura della GPU troppo alta"
            );
            sample["used"] = json!(1);
            sample["temperature"] = json!(limit - 1);
            assert_eq!(
                check_gpu(Some(&sample), required).unwrap_err().to_string(),
                "VRAM insufficiente. Riduci contesto o sessioni simultanee"
            );
        }
    }
}
