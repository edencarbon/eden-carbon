use super::*;
use std::io::{BufRead, BufReader};
use std::os::windows::{
    io::{AsRawHandle, FromRawHandle, OwnedHandle},
    process::CommandExt,
};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};
use windows_sys::Win32::System::JobObjects::*;

// SHA-256 of the two executable entries in the FFmpeg 9.1 Essentials archive
// pinned in components.json. The installed archive may already have been removed.
const FFMPEG: &str = "ed8f66cb877087a96f5bbb40a2944f0e764f2ad8870d5cb647360d912e62bc07";
const FFPROBE: &str = "df0199f606faa88e9ad192732a7c3987acfb647663534c297772e17730611a08";
const MISSING: &str = "Installa o verifica FFmpeg in Componenti";
const MALFORMED: &str = "Controlla il formato del file e lo spazio disponibile";
pub(super) struct Tools {
    pub(super) bin: PathBuf,
    _locks: [File; 2],
}
fn attach(child: &Child) -> Result<OwnedHandle> {
    attach_with_limit(child, 3 * 1024 * 1024 * 1024)
}
pub(super) fn attach_with_limit(child: &Child, bytes: usize) -> Result<OwnedHandle> {
    // SAFETY: the unnamed job is owned exactly once. Child's handle stays valid
    // throughout the assignment, and the Job Object is held until the child exits.
    unsafe {
        let raw = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        ensure!(!raw.is_null(), "Impossibile creare il gruppo di processi");
        let owner = OwnedHandle::from_raw_handle(raw);
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            | JOB_OBJECT_LIMIT_PROCESS_MEMORY
            | JOB_OBJECT_LIMIT_ACTIVE_PROCESS;
        limits.BasicLimitInformation.ActiveProcessLimit = 1;
        limits.ProcessMemoryLimit = bytes;
        ensure!(
            SetInformationJobObject(
                raw,
                JobObjectExtendedLimitInformation,
                (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                std::mem::size_of_val(&limits) as u32
            ) != 0
                && AssignProcessToJobObject(raw, child.as_raw_handle()) != 0,
            "Protezione del processo video non disponibile"
        );
        Ok(owner)
    }
}
impl Tools {
    pub(super) fn verify(app: &Service) -> Result<Self> {
        ensure!(
            components::pin("ffmpeg")?["revision"] == "9.1"
                && setting(&*app.conn()?, "installed:ffmpeg")["hash"].is_string(),
            MISSING
        );
        let bin = app.component_dir()?.join("env-ffmpeg/bin");
        let check = |name: &str, digest: &str| -> Result<File> {
            let path = bin.join(name);
            let file = local::locked(&path).context(MISSING)?;
            ensure!(
                file.metadata()?.len() < 200_000_000 && file_hash(&path)? == digest,
                MISSING
            );
            Ok(file)
        };
        let ffmpeg = check("ffmpeg.exe", FFMPEG)?;
        let probe = check("ffprobe.exe", FFPROBE)?;
        // This static build ships no DLLs. Reject extra executable search targets.
        for entry in fs::read_dir(&bin)? {
            let entry = entry?;
            ensure!(
                entry.file_type()?.is_file()
                    && matches!(
                        entry.file_name().to_str(),
                        Some("ffmpeg.exe" | "ffprobe.exe" | "ffplay.exe")
                    ),
                MISSING
            )
        }
        Ok(Self {
            bin,
            _locks: [ffmpeg, probe],
        })
    }
    fn command(
        &self,
        task: &Task<'_>,
        dir: &Path,
        input: &mut File,
        format: &str,
        probe: bool,
    ) -> Result<Command> {
        task.check()?;
        let sys = crate::hardware::system_dir().context("Windows non disponibile")?;
        let windir = sys.parent().context("Windows non disponibile")?;
        let exe = self
            .bin
            .join(if probe { "ffprobe.exe" } else { "ffmpeg.exe" });
        input.rewind()?;
        let mut cmd = Command::new(exe);
        cmd.current_dir(dir)
            .env_clear()
            .env("PATH", &sys)
            .env("WINDIR", windir)
            .env("SystemRoot", windir)
            .env("TEMP", dir)
            .env("TMP", dir)
            .creation_flags(0x08000000)
            .stdin(Stdio::from(input.try_clone()?))
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .args([
                "-hide_banner",
                "-loglevel",
                "error",
                "-max_alloc",
                "268435456",
            ]);
        if !probe {
            cmd.args([
                "-nostdin",
                "-nostats",
                "-progress",
                "pipe:1",
                "-n",
                "-filter_complex_threads",
                "2",
                "-filter_threads",
                "2",
            ]);
        }
        // An inherited, read-only handle is the only permitted input protocol. No
        // filesystem paths, remote references, manifests or extension auto-detection.
        cmd.args([
            "-f",
            format,
            "-protocol_whitelist",
            "fd",
            "-probesize",
            "8000000",
            "-analyzeduration",
            "5000000",
            "-threads",
            "2",
        ]);
        if format == "mov" {
            cmd.args(["-enable_drefs", "0", "-use_absolute_path", "0"]);
        }
        cmd.args(["-i", "fd:"]);
        Ok(cmd)
    }
    fn run(&self, task: &Task<'_>, cmd: &mut Command, progress_ms: Option<u64>) -> Result<Vec<u8>> {
        task.scope()?;
        let mut child = cmd.spawn().context(MISSING)?;
        let _job = match attach(&child) {
            Ok(x) => x,
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(e);
            }
        };
        let work = task.work.clone();
        let stream = child.stdout.take().context(MALFORMED)?;
        let capture = std::thread::spawn(move || -> Result<Vec<u8>> {
            if let Some(duration) = progress_ms {
                for line in BufReader::new(stream.take(16 * 1024 * 1024)).lines() {
                    let line = line?;
                    if let Some(n) = line
                        .strip_prefix("out_time_us=")
                        .and_then(|v| v.parse::<u64>().ok())
                    {
                        let pct = (n / 10 / duration.max(1)).min(99) as u32;
                        work.progress.fetch_max(pct, SeqCst);
                    }
                }
                Ok(Vec::new())
            } else {
                let mut data = Vec::new();
                stream.take(128 * 1024).read_to_end(&mut data)?;
                Ok(data)
            }
        });
        let start = Instant::now();
        let timeout = Duration::from_secs(if progress_ms.is_some() { 1800 } else { 45 });
        let result = (|| -> Result<()> {
            loop {
                task.check()?;
                ensure!(start.elapsed() < timeout, "Tempo di conversione scaduto");
                if let Some(status) = child.try_wait()? {
                    ensure!(status.success(), MALFORMED);
                    break;
                }
                std::thread::sleep(Duration::from_millis(45));
            }
            Ok(())
        })();
        if result.is_err() {
            let _ = child.kill();
            let _ = child.wait();
        }
        let bytes = capture.join().map_err(|_| anyhow::anyhow!(MALFORMED))?;
        result?;
        task.scope()?;
        bytes
    }
    pub(super) fn probe(
        &self,
        task: &Task<'_>,
        dir: &Path,
        file: &mut File,
        format: &str,
    ) -> Result<Media> {
        let mut cmd = self.command(task, dir, file, format, true)?;
        cmd.args(["-show_entries","format=duration,bit_rate:stream=index,codec_type,width,height,avg_frame_rate,duration:stream_disposition=attached_pic:stream_side_data=rotation","-print_format","json"]);
        let out = self.run(task, &mut cmd, None)?;
        Media::inspect(&serde_json::from_slice(&out).context(MALFORMED)?)
    }
    pub(super) fn inspect_output(&self, task: &Task<'_>, path: &Path) -> Result<Media> {
        let (mut file, format) = if path.extension().is_some_and(|e| e == "gif") {
            (local::locked(path)?, "gif")
        } else {
            local::open_source(path)?
        };
        self.probe(task, path.parent().context(MALFORMED)?, &mut file, format)
    }
    #[allow(clippy::too_many_arguments)]
    pub(super) fn convert(
        &self,
        task: &Task<'_>,
        dir: &Path,
        file: &mut File,
        format: &str,
        args: &[String],
        duration: u64,
        limit: u64,
    ) -> Result<()> {
        let mut cmd = self.command(task, dir, file, format, false)?;
        cmd.args([
            "-map_metadata",
            "-1",
            "-map_chapters",
            "-1",
            "-sn",
            "-dn",
            "-fs",
            &limit.to_string(),
        ])
        .args(args);
        self.run(task, &mut cmd, Some(duration))?;
        Ok(())
    }
}
