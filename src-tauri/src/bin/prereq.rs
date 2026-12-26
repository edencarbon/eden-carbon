//! Setup checks local files without changing or executing them. Downloads
//! remain separate, fixed operations gated by the installer's opt-in.
#![windows_subsystem = "windows"]
#[cfg(windows)]
#[path = "prereq/recovery.rs"]
mod recovery;
use anyhow::{Result, ensure};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::time::Duration;
fn run() -> Result<i32> {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    #[cfg(windows)]
    if let [command, version, mode, root] = &args[..]
        && command == "check"
        && version == env!("CARGO_PKG_VERSION")
    {
        return recovery::check(mode, root.as_ref());
    }
    let [opt] = &args[..] else { return Ok(2) };
    let (url, expected, size, name, args) = match opt.to_str().unwrap_or_default() {
        "vc" => (
            "https://aka.ms/vc14/vc_redist.x64.exe",
            "7aca0477c32519e54d888102ecf02495c8c05f83d61858a73bf75958ddc29835",
            18863152,
            "vc_redist.x64.exe",
            &["/install", "/norestart"][..],
        ),
        "webview" => (
            "https://go.microsoft.com/fwlink/p/?LinkId=2124703",
            "63e5bf691a7ef836950a28ab98dca63a0572bdadabe15a69588e61cf7f1812a1",
            1997576,
            "MicrosoftEdgeWebview2Setup.exe",
            &["/install"][..],
        ),
        _ => return Ok(2),
    };
    let temp = tempfile::Builder::new().prefix("EDEN-").tempdir()?;
    let file = temp.path().join(name);
    let r = reqwest::blocking::Client::builder()
        .https_only(true)
        .timeout(Duration::from_secs(180))
        .build()?
        .get(url)
        .send()?
        .error_for_status()?;
    let mut body = Vec::with_capacity(size);
    r.take(size as u64 + 1).read_to_end(&mut body)?;
    ensure!(
        body.len() == size && format!("{:x}", Sha256::digest(&body)) == expected,
        "Unexpected package"
    );
    let mut out = std::fs::File::create_new(&file)?;
    out.write_all(&body)?;
    out.sync_all()?;
    drop(out);
    let status = std::process::Command::new(&file)
        .args(args)
        .current_dir(temp.path())
        .status()?;
    Ok(status.code().unwrap_or(1))
}
fn main() {
    std::process::exit(run().unwrap_or(1))
}
