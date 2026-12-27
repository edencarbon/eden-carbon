//! Explicit Windows-only exercise of the real portable process and HTTP
//! ownership path. The opt-in is a boolean, never a path to a program.
use super::*;
use std::{
    fs,
    os::windows::process::CommandExt,
    process::{Command, Stdio},
    thread,
};
use windows_sys::Win32::Foundation::WAIT_OBJECT_0;

const FIXTURE: &[u8] = include_bytes!("../../../../tests/fixtures/portable-service.rs");
const ROUTE: &str = "/system_stats";

fn compile_fixture(work: &Path) -> Result<PathBuf> {
    let repo = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .context("project root")?;
    let tools = repo.join(".local");
    let bin = tools.join("rust/bin");
    let gnu = tools.join("w64devkit/bin");
    let target_bin = tools.join("rust/lib/rustlib/x86_64-pc-windows-gnu/bin");
    let system = crate::hardware::system_dir().context("System32")?;
    let windows = system.parent().context("Windows")?;
    let compiler = bin.join("rustc.exe");
    let linker = gnu.join("gcc.exe");
    let _rustc = crate::media::generated::locked_model(&compiler)?;
    let _gcc = crate::media::generated::locked_model(&linker)?;
    let path = std::env::join_paths([&bin, &target_bin, &gnu, &system])?;

    // Use the source compiled into this exact test binary. No fixture path,
    // shell, interpreter, configuration file or user-supplied flags.
    let root = work.join("Portable Ω");
    fs::create_dir_all(root.join("python_embeded"))?;
    fs::create_dir_all(root.join("ComfyUI/models"))?;
    fs::write(root.join(MAIN), b"# Deliberately inert test marker.\n")?;
    fs::write(work.join("fixture.rs"), FIXTURE)?;
    let mut linker_arg = std::ffi::OsString::from("linker=");
    linker_arg.push(linker);
    let status = Command::new(compiler)
        .env_clear()
        .env("SystemRoot", windows)
        .env("WINDIR", windows)
        .env("PATH", path)
        .env("TMP", work)
        .env("TEMP", work)
        .env("USERPROFILE", work)
        .env("HOME", work)
        .current_dir(work)
        .stdin(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .args([
            "--edition=2024",
            "--target=x86_64-pc-windows-gnu",
            "-Ccodegen-units=1",
            "-Clink-self-contained=yes",
            "-Cdebuginfo=0",
            "-Cpanic=abort",
            "-C",
        ])
        .arg(linker_arg)
        .args(["fixture.rs", "-o", "fixture.exe"])
        .status()?;
    ensure!(status.success(), "portable fixture compilation failed");
    // Keep the linker output ASCII but exercise a Unicode installation path.
    fs::copy(work.join("fixture.exe"), root.join(PYTHON))?;
    Ok(root)
}

struct TestApp(Arc<Service>);

impl Drop for TestApp {
    fn drop(&mut self) {
        // Also close the exact owned job if an assertion fails mid-flight.
        if !self.0.closing.load(SeqCst) {
            self.0.close();
        }
        self.0.wait_for_worker_exit(Duration::from_secs(3));
    }
}

enum Finish {
    Stop,
    Revoke,
    ListenerLost,
    Close,
}

fn exercise(s: &Service, project: &str, root: &Path, finish: Finish) -> Result<()> {
    let portable = &s.generation.portable;
    let ticket = new_id();
    let stamps = inspect_folder(root)?.stamps;
    // Windows allocates a fresh local port for each cycle, including on
    // systems whose ephemeral range differs from the Windows default.
    let addr = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?.local_addr()?;
    let port = addr.port();
    let config = Config { port, cpu: true };
    // Only the native folder picker is replaced. Launching and stopping go
    // through the production IPC validators, job attributes and watcher.
    portable.lock().review = Some(Review {
        project: project.into(),
        ticket: ticket.clone(),
        root: root.into(),
        stamps,
        config,
        expires: Instant::now() + VALID_FOR,
    });
    let args = json!({
        "project":project,"port":port,"cpu":true,"ticket":ticket,
        "reviewed":true,"consent":true
    });
    let started = s.generation_action("generation.portable.start", &args)?;
    assert_eq!(started["state"], "starting");
    let session = id(&started, "session")?;
    assert!(
        s.generation_action("generation.portable.start", &args)
            .is_err()
    );
    let deadline = Instant::now() + Duration::from_secs(12);
    loop {
        let status =
            s.generation_action("generation.portable.status", &json!({"project":project}))?;
        assert_eq!(status["session"], session);
        assert_eq!(status["port"], port);
        assert_eq!(status["cpu"], true);
        if status["state"] == "ready" {
            break;
        }
        ensure!(
            status["state"] == "starting",
            "fixture exited before readiness"
        );
        ensure!(Instant::now() < deadline, "listener not recognized");
        thread::sleep(Duration::from_millis(40));
    }
    assert!(portable.owner(project, port, None).is_err());
    assert!(portable.owner(project, port, Some(&new_id())).is_err());
    let owner = portable
        .owner(project, port, Some(session))?
        .context("no owner")?;
    assert_eq!(owner.models()?, root.join("ComfyUI/models"));
    crate::loopback::listener(port, owner.0.pid)?;
    let stop = "generation.portable.stop";
    assert!(
        s.generation_action(stop, &json!({"project":project,"session":new_id()}))
            .is_err()
    );
    owner.check()?;
    let job = Job::new(project, &new_id());
    let api = super::super::Http::new(port, Some(owner.clone()))?;
    let answer = api.get(&job, ROUTE)?;
    assert_eq!(answer, json!({"fixture":true,"pid":owner.0.pid}));
    drop(api);
    let marker = root.join("ComfyUI/models/fixture-marker.txt");
    fs::write(&marker, b"synthetic weight lock")?;
    let grant = s.generation.grant(
        &job,
        Recipe::Image,
        port,
        Installation::locked_fixture(&marker)?,
        Some(owner.clone()),
    )?;
    assert!(File::options().write(true).open(&marker).is_err());
    let exact = json!({"project":project,"session":session});
    match finish {
        Finish::Stop => {
            assert_eq!(s.generation_action(stop, &exact)?["state"], "idle");
        }
        Finish::Revoke => s.generation.revoke_project(project),
        Finish::ListenerLost => {
            // Losing the listener must block access immediately even while
            // the supervisor is tolerating missed samples from Windows.
            let until = Instant::now() + Duration::from_secs(7);
            while owner.check().is_ok() {
                ensure!(
                    Instant::now() < until,
                    "fixture did not release its listener"
                );
                thread::sleep(Duration::from_millis(200));
            }
            assert!(owner.alive(), "the fixture should still be running");
            assert!(portable.owner(project, port, Some(session)).is_err());
            let until = Instant::now() + Duration::from_secs(20);
            loop {
                let status =
                    s.generation_action("generation.portable.status", &json!({"project":project}))?;
                if status["state"] == "exited" {
                    break;
                }
                assert_eq!(status["state"], "ready");
                ensure!(Instant::now() < until, "listener loss not detected");
                thread::sleep(Duration::from_millis(250));
            }
            assert!(portable.owner(project, port, None).is_err());
            assert_eq!(s.generation_action(stop, &exact)?["state"], "idle");
        }
        Finish::Close => s.close(),
    }
    // SAFETY: this is the exact handle held open by the original owner.
    // Verifying its signal is independent of EDEN's logical revocation flag.
    let signalled = unsafe { WaitForSingleObject(owner.0.handle.as_raw_handle(), 5000) };
    assert_eq!(signalled, WAIT_OBJECT_0, "job did not terminate the child");
    assert!(owner.0.revoked.load(SeqCst));
    assert!(owner.not_revoked().is_err());
    assert!(portable.lock().session.is_none());
    // The timer must release the file even when the UI never closes its
    // inspection ticket. Do not consume the grant until the lock is gone.
    let until = Instant::now() + Duration::from_secs(3);
    while File::options().write(true).open(&marker).is_err() {
        ensure!(Instant::now() < until, "old inspection still pins its file");
        thread::sleep(Duration::from_millis(30));
    }
    assert!(s.generation.consume(&job, id(&grant, "ticket")?).is_err());

    // Another listener on the identical endpoint cannot receive even the
    // initial GET. No data are exchanged with the replacement process.
    let replacement = TcpListener::bind(addr)?;
    replacement.set_nonblocking(true)?;
    assert!(portable.owner(project, port, Some(session)).is_err());
    assert!(owner.check().is_err());
    assert!(owner.models().is_err());
    let old = super::super::Http::new(port, Some(owner))?;
    assert!(old.get(&job, ROUTE).is_err());
    assert!(s.generation_action(stop, &exact).is_err());
    assert!(matches!(replacement.accept(), Err(e) if e.kind() == std::io::ErrorKind::WouldBlock));
    crate::loopback::listener(port, std::process::id())?;
    Ok(())
}

#[test]
#[ignore = "Explicit EDEN_TEST_PORTABLE_FIXTURE=1, local project rustc and ephemeral IPv4 loopback"]
fn managed_loopback_lifecycle() -> Result<()> {
    ensure!(
        std::env::var("EDEN_TEST_PORTABLE_FIXTURE").as_deref() == Ok("1")
            && std::env::args_os().any(|a| a == "--ignored")
            && std::env::args_os().any(|a| a == "--exact")
            && std::env::args_os().any(|a| a == "--test-threads=1"),
        "Run the individual portable fixture explicitly"
    );
    let temp = tempfile::tempdir()?;
    let root = compile_fixture(temp.path())?;
    let app = TestApp(Service::open(
        temp.path().join("Data"),
        temp.path().join("no-engine"),
        false,
        Box::new(|_| {}),
    )?);
    let project = setting(&*app.0.conn()?, "project");
    let project = project.as_str().context("no synthetic project")?;
    for end in [
        Finish::Stop,
        Finish::Revoke,
        Finish::ListenerLost,
        Finish::Close,
    ] {
        exercise(&app.0, project, &root, end)?;
    }
    drop(app);
    temp.close()?;
    Ok(())
}
