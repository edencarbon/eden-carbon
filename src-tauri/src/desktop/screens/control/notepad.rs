//! A single fixed Windows application. There is deliberately no command,
//! executable, document, argument, model output or window identifier in IPC.
use super::{
    Arc, BLOCKED, Context, Duration, Instant, Pending, Permit, Result, Service, Value,
    WebviewWindow, Workspace, dialog, ensure, fields, focus, foreground, json, scope, setting,
    string,
};
use crate::util::{id, new_id};
use std::os::windows::fs::MetadataExt;
use std::process::{Command, Stdio};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GetForegroundWindow, GetWindowThreadProcessId, IsWindowVisible,
};

pub(super) struct Ticket {
    project: String,
    chat: String,
    session: String,
    issued: Instant,
}
impl Ticket {
    pub(super) fn matches(&self, p: &str, ch: &str, session: &str) -> bool {
        self.project == p && self.chat == ch && self.session == session
    }
}

fn verify(service: &Service, window: &WebviewWindow) -> Result<()> {
    service.desktop_live()?;
    ensure!(
        window.label() == "main"
            && window.is_visible()?
            && !window.is_minimized()?
            && window.is_focused()?
            && focus::ordinary_session(),
        BLOCKED
    );
    foreground(window)
}

fn issue(owner: &Workspace, version: u64, p: &str, ch: &str) -> Result<String> {
    let mut gate = owner.window_actions.0.lock().unwrap();
    ensure!(version == gate.version && gate.pending.is_none(), BLOCKED);
    // Mutually exclusive with every window list. The session can only be
    // exchanged for the native confirmation, never for a launch by itself.
    gate.revoke();
    owner.windows.lock().unwrap().take();
    let session = new_id();
    gate.note = Some(Ticket {
        project: p.into(),
        chat: ch.into(),
        session: session.clone(),
        issued: Instant::now(),
    });
    Ok(session)
}

pub(in crate::desktop::screens) fn prepare(
    service: &Service,
    a: &Value,
    p: &str,
    ch: &str,
) -> Result<Value> {
    fields(a, &[])?;
    let version = service.desktop.window_actions.version()?;
    let window = service
        .parent_window
        .lock()
        .unwrap()
        .clone()
        .context(BLOCKED)?;
    verify(service, &window)?;
    let db = service.conn()?;
    scope(&db, p, ch)?;
    service.desktop_live()?;
    Ok(json!(issue(&service.desktop, version, p, ch)?))
}

fn claim(owner: &Workspace, a: &Value, p: &str, ch: &str) -> Result<Arc<Permit>> {
    let session = id(a, "session")?;
    let mut gate = owner.window_actions.0.lock().unwrap();
    ensure!(
        gate.pending.is_none()
            && gate
                .note
                .as_ref()
                .is_some_and(|t| t.matches(p, ch, session)),
        BLOCKED
    );
    let ticket = gate.note.take().context(BLOCKED)?;
    gate.version = gate.version.wrapping_add(1);
    fields(a, &["session", "consent"])?;
    ensure!(ticket.issued.elapsed() < Duration::from_secs(5), BLOCKED);
    let permit = Arc::new(Permit::new(ticket.issued, Instant::now()));
    gate.pending = Some(Pending {
        permit: permit.clone(),
        project: p.into(),
        chat: ch.into(),
        session: session.into(),
        audit_epoch: gate.audit_epoch,
    });
    Ok(permit)
}

fn labels(locale: &str) -> (String, String, String) {
    let (title, body, allow) = match locale {
        "it" => (
            "Aprire Blocco note di Windows?",
            "Windows può riaprire le schede precedenti. EDEN non passa file o testo e non legge le schede.\n\nHai fino a 15 secondi. Premi Esc per annullare.",
            "Apri una volta",
        ),
        "es" => (
            "¿Abrir el Bloc de notas de Windows?",
            "Windows puede restaurar las pestañas anteriores. EDEN no envía archivos ni texto y no lee las pestañas.\n\nTienes hasta 15 segundos. Pulsa Esc para cancelar.",
            "Abrir una vez",
        ),
        "fr" => (
            "Ouvrir le Bloc-notes de Windows ?",
            "Windows peut rouvrir les onglets précédents. EDEN ne transmet aucun fichier ni texte et ne lit pas les onglets.\n\nVous avez 15 secondes au maximum. Échap pour annuler.",
            "Ouvrir une fois",
        ),
        "de" => (
            "Windows-Editor öffnen?",
            "Windows kann vorherige Tabs öffnen. EDEN übergibt weder Dateien noch Text und liest keine Tabs.\n\nDu hast bis zu 15 Sekunden Zeit. Mit Esc abbrechen.",
            "Einmal öffnen",
        ),
        _ => (
            "Open Windows Notepad?",
            "Windows may restore previous tabs. EDEN does not pass files or text or read any tabs.\n\nYou have up to 15 seconds. Press Esc to cancel.",
            "Open once",
        ),
    };
    (title.into(), body.into(), allow.into())
}

fn perform(service: &Service, permit: &Arc<Permit>, p: &str, ch: &str) -> Result<&'static str> {
    let window = service
        .parent_window
        .lock()
        .unwrap()
        .clone()
        .context(BLOCKED)?;
    let locale = {
        let db = service.conn()?;
        scope(&db, p, ch)?;
        string(&setting(&db, "profile"), "locale").to_owned()
    };
    verify(service, &window)?;
    dialog::confirm(&window, permit.clone(), labels(&locale))?;
    ensure!(permit.approve(), BLOCKED);
    let system = crate::hardware::system_dir().context(BLOCKED)?;
    let exe = system.join("notepad.exe");
    let meta = exe.symlink_metadata()?;
    const REPARSE: u32 = 0x400;
    ensure!(
        exe.is_absolute() && meta.is_file() && meta.file_attributes() & REPARSE == 0,
        BLOCKED
    );
    let mut process = Command::new(exe);
    process
        .current_dir(&system)
        .env("PATH", &system)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    verify(service, &window)?;
    {
        let db = service.db.try_lock().ok().context(BLOCKED)?;
        scope(&db, p, ch)?;
        service.desktop_live()?;
        foreground(&window)?;
        ensure!(permit.commit(), BLOCKED);
    }
    let Ok(mut child) = process.spawn() else {
        return Ok("unavailable");
    };
    // Some editions forward to an existing app. Report that as a request,
    // not as a verified new window. Never read a title or retry a launch.
    for _ in 0..15 {
        match child.try_wait() {
            Ok(Some(exit)) if !exit.success() => return Ok("unavailable"),
            Ok(Some(_)) | Err(_) => break,
            Ok(None) => {}
        }
        let mut pid = 0;
        // SAFETY: observe only the visible foreground HWND and its PID.
        let visible = unsafe {
            let hwnd = GetForegroundWindow();
            !hwnd.is_null()
                && IsWindowVisible(hwnd) != 0
                && GetWindowThreadProcessId(hwnd, &mut pid) != 0
        };
        if visible && pid == child.id() {
            return Ok("opened");
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    Ok("requested")
}

pub(in crate::desktop::screens) fn run(
    service: &Service,
    a: &Value,
    p: &str,
    ch: &str,
) -> Result<Value> {
    let permit = claim(&service.desktop, a, p, ch)?;
    let status = match perform(service, &permit, p, ch) {
        Ok(state) => json!(state),
        Err(_) => {
            permit.revoke();
            json!(permit.stopped())
        }
    };
    let mut gate = service.desktop.window_actions.0.lock().unwrap();
    if gate
        .pending
        .as_ref()
        .is_some_and(|entry| Arc::ptr_eq(&entry.permit, &permit))
    {
        gate.pending = None;
    }
    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn offer(owner: &Workspace) -> Value {
        let version = owner.window_actions.version().unwrap();
        let session = issue(owner, version, "p", "c").unwrap();
        json!({"project":"p","chat":"c","session":session,"consent":true})
    }

    #[test]
    fn ticket_cannot_supply_a_path_or_a_consent_result() {
        let owner = Workspace::default();
        for field in [
            "path", "args", "command", "document", "approved", "target", "action",
        ] {
            let a = offer(&owner);
            let mut bad = a.clone();
            bad[field] = json!(true);
            assert!(claim(&owner, &bad, "p", "c").is_err());
            assert!(claim(&owner, &a, "p", "c").is_err());
        }
        let mut a = offer(&owner);
        a["consent"] = json!(false);
        assert!(claim(&owner, &a, "p", "c").is_err());
    }

    #[test]
    fn release_blur_and_scope_change_cannot_grant_a_launch() {
        let owner = Workspace::default();
        let state = &owner.window_actions;
        let old = offer(&owner);
        state.blur(&owner);
        assert!(claim(&owner, &old, "p", "c").is_err());
        let a = offer(&owner);
        state.release(&owner, "p", "c", string(&a, "session"));
        assert!(claim(&owner, &a, "p", "c").is_err());
        let a = offer(&owner);
        assert!(claim(&owner, &a, "q", "c").is_err());
        assert!(claim(&owner, &a, "p", "d").is_err());
        let permit = claim(&owner, &a, "p", "c").unwrap();
        assert!(!permit.commit());
        assert!(claim(&owner, &a, "p", "c").is_err());
        state.release(&owner, "p", "c", string(&a, "session"));
        assert!(!permit.approve());
        assert!(!permit.commit());
    }
}
