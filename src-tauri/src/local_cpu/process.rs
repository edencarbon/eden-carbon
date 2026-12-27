//! Launch the verified CPU executable suspended and resume only once Windows
//! has applied the resource limits. No shell, console, logs or inherited pipes.
use super::*;
use std::os::windows::{
    ffi::OsStrExt,
    io::{AsRawHandle, FromRawHandle, OwnedHandle},
};
use windows_sys::Win32::{
    Foundation::WAIT_TIMEOUT,
    System::{JobObjects::*, Threading::*},
};

const CPU_RATE: u32 = 1000; // 10% in hundredths of one percent
const THREADS: usize = 2;

fn affinity(available: usize) -> usize {
    let mut result = 0usize;
    // Leave room for one HTTP worker alongside two inference threads. Stay
    // inside the process's allowed CPU set even on a restricted machine.
    for i in (0..usize::BITS)
        .step_by(2)
        .chain((1..usize::BITS).step_by(2))
    {
        result |= (1usize << i) & available;
        if result.count_ones() == 3 {
            break;
        }
    }
    result
}

fn limited_job(task: Task<'_>) -> Result<OwnedHandle> {
    let mut allowed = 0usize;
    let mut system = 0usize;
    // SAFETY: pseudo handle is borrowed, output masks are disjoint, and the
    // two limit structures remain live for both synchronous setters.
    unsafe {
        ensure!(
            GetProcessAffinityMask(GetCurrentProcess(), &mut allowed, &mut system) != 0
                && allowed & system != 0,
            FAILED
        );
        let raw = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        ensure!(!raw.is_null(), FAILED);
        let owner = OwnedHandle::from_raw_handle(raw);
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            | JOB_OBJECT_LIMIT_JOB_MEMORY
            | JOB_OBJECT_LIMIT_ACTIVE_PROCESS
            | JOB_OBJECT_LIMIT_AFFINITY
            | JOB_OBJECT_LIMIT_PRIORITY_CLASS;
        limits.BasicLimitInformation.ActiveProcessLimit = 1;
        limits.BasicLimitInformation.PriorityClass = BELOW_NORMAL_PRIORITY_CLASS;
        limits.BasicLimitInformation.Affinity = affinity(allowed & system);
        limits.JobMemoryLimit = usize::try_from(task.bytes()).context(FAILED)?;
        let rate = JOBOBJECT_CPU_RATE_CONTROL_INFORMATION {
            ControlFlags: JOB_OBJECT_CPU_RATE_CONTROL_ENABLE | JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP,
            Anonymous: JOBOBJECT_CPU_RATE_CONTROL_INFORMATION_0 {
                CpuRate: match task {
                    Task::Vision(_) => CPU_RATE,
                    Task::Embed => 250,
                },
            },
        };
        ensure!(
            SetInformationJobObject(
                raw,
                JobObjectExtendedLimitInformation,
                (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                std::mem::size_of_val(&limits) as u32,
            ) != 0
                && SetInformationJobObject(
                    raw,
                    JobObjectCpuRateControlInformation,
                    (&rate as *const JOBOBJECT_CPU_RATE_CONTROL_INFORMATION).cast(),
                    std::mem::size_of_val(&rate) as u32,
                ) != 0,
            FAILED
        );
        Ok(owner)
    }
}

fn wide(path: &Path) -> Vec<u16> {
    path.as_os_str().encode_wide().chain([0]).collect()
}

fn file_arg(file: &Path) -> Result<&str> {
    let text = file.to_str().context(MISSING)?;
    ensure!(
        file.is_absolute()
            && file.file_name().is_some()
            && !text.ends_with(['\\', '/'])
            && !text.contains('"')
            && !text.chars().any(char::is_control),
        MISSING
    );
    Ok(text)
}

fn embedding_command(exe: &Path, model: &Path, port: u16) -> Result<Vec<u16>> {
    ensure!(port != 0, FAILED);
    // The pinned E5 GGUF omits this scalar. Its token_types.weight tensor
    // is [384,2], matching the upstream model's type_vocab_size of 2.
    let line = format!(
        "\"{}\" -m \"{}\" --host 127.0.0.1 --port {port} --offline --no-webui --no-agent \
         --no-slots --no-ui-mcp-proxy --no-mmproj --alias {EMBED_ALIAS} --device none \
         --n-gpu-layers 0 --parallel 1 --ctx-size 512 --threads 1 --threads-batch 1 \
         --batch-size 512 --ubatch-size 512 --embeddings --pooling mean --cache-ram 0 \
         --threads-http 1 --override-kv tokenizer.ggml.token_type_count=int:2 \
         --no-warmup --cors-origins localhost --log-disable",
        file_arg(exe)?,
        file_arg(model)?
    );
    let command = line.encode_utf16().chain([0]).collect::<Vec<_>>();
    ensure!(command.len() < 32767, MISSING);
    Ok(command)
}

fn command(exe: &Path, model: &Path, projector: &Path, port: u16) -> Result<Vec<u16>> {
    ensure!(port != 0, FAILED);
    let prefix = format!(
        "\"{}\" -m \"{}\" --mmproj \"{}\" --host 127.0.0.1 --port {port}",
        file_arg(exe)?,
        file_arg(model)?,
        file_arg(projector)?
    );
    let line = format!(
        "{prefix} --offline --no-webui --no-agent --no-slots --no-ui-mcp-proxy \
         --alias {ALIAS} --no-mmproj-offload --device none --n-gpu-layers 0 \
         --parallel 1 --ctx-size {CONTEXT} --threads {THREADS} --threads-batch {THREADS} \
         --image-max-tokens {VISUAL} --no-context-shift --cache-ram 0 \
         --no-warmup --cors-origins localhost --log-disable"
    );
    let command = line.encode_utf16().chain([0]).collect::<Vec<_>>();
    ensure!(command.len() < 32_767, MISSING);
    Ok(command)
}

fn environment(sys: &Path, key: &str) -> Result<Zeroizing<Vec<u16>>> {
    ensure!(
        key.len() == 64 && key.bytes().all(|c| c.is_ascii_hexdigit()),
        FAILED
    );
    let system = sys.to_str().context(MISSING)?;
    let windows = sys.parent().and_then(Path::to_str).context(MISSING)?;
    // Sorted, private environment. Avoid inheriting proxy settings, external
    // GPU library paths, server flags or repository credentials.
    let mut block = Zeroizing::new(Vec::with_capacity(512 + system.len() + windows.len() * 2));
    for (name, value) in [
        ("LLAMA_API_KEY", key),
        ("MKL_NUM_THREADS", "2"),
        ("OMP_NUM_THREADS", "2"),
        ("OMP_THREAD_LIMIT", "2"),
        ("OMP_WAIT_POLICY", "PASSIVE"),
        ("OPENBLAS_NUM_THREADS", "2"),
        ("PATH", system),
        ("SystemRoot", windows),
        ("WINDIR", windows),
    ] {
        block.extend(name.encode_utf16());
        block.push(b'=' as u16);
        block.extend(value.encode_utf16());
        block.push(0);
    }
    block.push(0);
    Ok(block)
}

pub(super) struct Server {
    process: OwnedHandle,
    job: OwnedHandle,
    pub(super) pid: u32,
}
impl Server {
    pub(super) fn launch(
        dir: &Path,
        model: &Path,
        reserve: TcpListener,
        key: &str,
        input: &Input<'_>,
    ) -> Result<Self> {
        alive(input)?;
        let exe = dir.join("llama-server.exe");
        let port = reserve.local_addr()?.port();
        let mut args = match input.task {
            Task::Vision(projector) => command(&exe, model, projector, port)?,
            Task::Embed => embedding_command(&exe, model, port)?,
        };
        let app = wide(&exe);
        let cwd = wide(dir);
        let sys = crate::hardware::system_dir().context(MISSING)?;
        let env = environment(&sys, key)?;
        let job = limited_job(input.task)?;
        ensure!(has_room(HEADROOM + input.task.bytes())?, FAILED);
        alive(input)?;
        // SAFETY: strings are pinned NUL-terminated UTF-16 buffers. The command
        // line is mutable. Windows gets no inherited handles and copies the
        // private double-NUL-terminated environment before CreateProcessW returns.
        unsafe {
            let mut start: STARTUPINFOW = std::mem::zeroed();
            start.cb = std::mem::size_of_val(&start) as u32;
            let mut info: PROCESS_INFORMATION = std::mem::zeroed();
            ensure!(
                CreateProcessW(
                    app.as_ptr(),
                    args.as_mut_ptr(),
                    std::ptr::null(),
                    std::ptr::null(),
                    0,
                    CREATE_SUSPENDED
                        | CREATE_NO_WINDOW
                        | CREATE_UNICODE_ENVIRONMENT
                        | BELOW_NORMAL_PRIORITY_CLASS,
                    env.as_ptr().cast(),
                    cwd.as_ptr(),
                    &start,
                    &mut info,
                ) != 0,
                FAILED
            );
            drop(env);
            let thread = OwnedHandle::from_raw_handle(info.hThread);
            let child = Self {
                process: OwnedHandle::from_raw_handle(info.hProcess),
                job,
                pid: info.dwProcessId,
            };
            // From here on even an early return kills this exact process.
            ensure!(
                AssignProcessToJobObject(child.job.as_raw_handle(), child.process.as_raw_handle())
                    != 0,
                FAILED
            );
            alive(input)?;
            drop(reserve);
            ensure!(ResumeThread(thread.as_raw_handle()) == 1, FAILED);
            Ok(child)
        }
    }

    pub(super) fn running(&self) -> bool {
        // SAFETY: the handle stays alive for the borrowed Server's lifetime.
        unsafe { WaitForSingleObject(self.process.as_raw_handle(), 0) == WAIT_TIMEOUT }
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        if self.running() {
            // SAFETY: both handles are owned by this invocation. The job
            // also terminates its only member if the parent exits abruptly.
            unsafe {
                if TerminateProcess(self.process.as_raw_handle(), 1) == 0 {
                    TerminateJobObject(self.job.as_raw_handle(), 1);
                }
                WaitForSingleObject(self.process.as_raw_handle(), 2000);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn configuration_uses_only_fixed_cpu_flags_and_paths() -> Result<()> {
        let exe = Path::new(r"C:\EDEN Test\llama-server.exe");
        let model = Path::new(r"C:\Dati\test.gguf");
        let projector = Path::new(r"C:\Dati\vision.gguf");
        let line = String::from_utf16(&command(exe, model, projector, 50100)?)?;
        for flag in [
            "--host 127.0.0.1",
            "--port 50100",
            "--device none",
            "--n-gpu-layers 0",
            "--no-mmproj-offload",
            "--offline",
            "--log-disable",
            "--no-webui",
            "--no-agent",
            "--ctx-size 4096",
            "--image-max-tokens 768",
            "--threads 2",
            "--threads-batch 2",
            "--parallel 1",
            "--no-context-shift",
            "--cache-ram 0",
        ] {
            assert!(line.contains(flag), "{flag}");
        }
        assert!(!line.contains("--api-key"));
        assert!(!line.contains("--model-url"));
        assert!(command(exe, Path::new("relative.gguf"), projector, 1).is_err());
        assert!(command(exe, model, Path::new("C:\\bad\"file"), 1).is_err());
        assert!(command(exe, model, projector, 0).is_err());
        let embed = String::from_utf16(&embedding_command(exe, model, 50101)?)?;
        for flag in [
            "--offline",
            "--no-webui",
            "--no-mmproj",
            "--embeddings",
            "--pooling mean",
            "--device none",
            "--n-gpu-layers 0",
            "--threads 1",
            "--alias eden-recall",
            "--log-disable",
        ] {
            assert!(embed.contains(flag), "{flag}");
        }
        assert!(!embed.contains("vision.gguf"));
        assert!(embed.contains("--override-kv tokenizer.ggml.token_type_count=int:2"));
        assert!(!line.contains("--override-kv"));
        assert!(!embed.contains("--api-key"));
        assert!(embedding_command(exe, model, 0).is_err());
        let synthetic = "a".repeat(64);
        let block = environment(Path::new(r"C:\Windows\System32"), &synthetic)?;
        let text = String::from_utf16(&block)?;
        assert!(text.starts_with(&format!("LLAMA_API_KEY={synthetic}\0")));
        assert!(text.ends_with("\0\0"));
        assert!(!text.contains("GGML_BACKEND_PATH"));
        assert!(!text.contains("PROXY"));
        assert_eq!(affinity(0b1010), 0b1010);
        assert_eq!(affinity(usize::MAX).count_ones(), 3);
        Ok(())
    }
}
