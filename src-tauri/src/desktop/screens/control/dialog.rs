//! The renderer can request this modal but cannot return its answer.
//! All callbacks run synchronously on the native main window thread.
use super::{
    Action, Arc, AtomicBool, BLOCKED, CANCELLED, Duration, Permit, Result, SeqCst, WebviewWindow,
    ensure,
};
use std::sync::mpsc;
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    System::RemoteDesktop::{
        NOTIFY_FOR_THIS_SESSION, WTSRegisterSessionNotification, WTSUnRegisterSessionNotification,
    },
    UI::{
        Controls::*,
        Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::*,
    },
};

const ALLOW: i32 = 1001;
const SUBCLASS: usize = 0xED511;

fn strings(locale: &str, action: Action, app: &str, screen: u32) -> (String, String, String) {
    let (screen_name, actions, details, allow) = match locale {
        "it" => (
            "Schermo",
            [
                "Porta in primo piano",
                "Ingrandisci",
                "Ripristina",
                "Affianca a sinistra",
                "Affianca a destra",
            ],
            "Sul tuo PC verrà modificata solo questa finestra. Potrebbe passare in primo piano. Nessun testo, tasto o clic verrà inviato all’app.\n\nLa richiesta scade entro 15 secondi. Premi Esc per annullare.",
            "Consenti una volta",
        ),
        "fr" => (
            "Écran",
            [
                "Mettre au premier plan",
                "Agrandir",
                "Restaurer",
                "Placer à gauche",
                "Placer à droite",
            ],
            "Seule cette fenêtre de votre PC sera modifiée. Elle peut passer au premier plan. Aucun texte, touche ou clic ne sera envoyé à l’application.\n\nLa demande expire dans 15 secondes au plus. Échap pour annuler.",
            "Autoriser une fois",
        ),
        "es" => (
            "Pantalla",
            [
                "Traer al frente",
                "Maximizar",
                "Restaurar",
                "Ajustar a la izquierda",
                "Ajustar a la derecha",
            ],
            "Solo se modificará esta ventana de tu PC. Puede pasar al primer plano. No se enviará texto, teclas ni clics a la aplicación.\n\nLa solicitud caduca en un máximo de 15 segundos. Pulsa Esc para cancelar.",
            "Permitir una vez",
        ),
        "de" => (
            "Bildschirm",
            [
                "In den Vordergrund holen",
                "Maximieren",
                "Wiederherstellen",
                "Links anordnen",
                "Rechts anordnen",
            ],
            "Nur dieses Fenster auf deinem PC wird geändert. Es kann in den Vordergrund wechseln. Es werden keine Texte, Tasten oder Klicks an die App gesendet.\n\nDie Anfrage läuft nach spätestens 15 Sekunden ab. Mit Esc abbrechen.",
            "Einmal zulassen",
        ),
        _ => (
            "Display",
            [
                "Bring to front",
                "Maximize",
                "Restore",
                "Tile left",
                "Tile right",
            ],
            "Only this window on your PC will change. It may come to the front. No text, keyboard or mouse input will be sent to the app.\n\nThis request expires within 15 seconds. Press Esc to cancel.",
            "Allow once",
        ),
    };
    let verb = actions[match action {
        Action::Focus => 0,
        Action::Maximize => 1,
        Action::Restore => 2,
        Action::Left => 3,
        Action::Right => 4,
    }];
    (
        format!("{verb} · {app}\n{screen_name} {screen}"),
        details.into(),
        allow.into(),
    )
}

struct Dialog<'a> {
    owner: HWND,
    permit: &'a Permit,
    approved: AtomicBool,
}

impl Dialog<'_> {
    fn valid(&self, hwnd: HWND) -> bool {
        // SAFETY: hwnd is supplied by our TaskDialog callback. Check both
        // the native owner and the actual foreground, never a renderer flag.
        self.permit.pending()
            && unsafe {
                GetForegroundWindow() == hwnd
                    && GetWindow(hwnd, GW_OWNER) == self.owner
                    && IsWindowVisible(self.owner) != 0
                    && IsIconic(self.owner) == 0
                    && IsWindowVisible(hwnd) != 0
                    && IsIconic(hwnd) == 0
            }
    }
}

unsafe extern "system" fn activity(
    hwnd: HWND,
    message: u32,
    w: WPARAM,
    l: LPARAM,
    id: usize,
    data: usize,
) -> LRESULT {
    // SAFETY: installed only on the owned native modal. TaskDialogIndirect
    // remains on the stack until this window and its subclass are destroyed.
    let dialog = unsafe { &*(data as *const Dialog<'_>) };
    let left = matches!(
        message,
        WM_WTSSESSION_CHANGE | WM_DISPLAYCHANGE | WM_ENDSESSION
    ) || (message == WM_ACTIVATEAPP && w == 0)
        || (message == WM_ACTIVATE && w & 0xffff == WA_INACTIVE as usize);
    if left && !dialog.approved.load(SeqCst) {
        dialog.permit.revoke();
    }
    if message == WM_NCDESTROY {
        // SAFETY: same thread, same transient dialog. No permanent hook.
        unsafe {
            WTSUnRegisterSessionNotification(hwnd);
            RemoveWindowSubclass(hwnd, Some(activity), id);
        }
    }
    // SAFETY: forward the untouched notification to the owned dialog.
    unsafe { DefSubclassProc(hwnd, message, w, l) }
}

unsafe extern "system" fn notify(
    hwnd: HWND,
    message: u32,
    w: WPARAM,
    _: LPARAM,
    data: isize,
) -> i32 {
    // SAFETY: the dialog context is borrowed only during the call below.
    let dialog = unsafe { &*(data as *const Dialog<'_>) };
    match message as i32 {
        TDN_CREATED => {
            // SAFETY: register only on this native confirmation, on its own
            // thread. Missing session notifications mean we cannot approve.
            if unsafe {
                SetWindowSubclass(hwnd, Some(activity), SUBCLASS, data as usize) == 0
                    || WTSRegisterSessionNotification(hwnd, NOTIFY_FOR_THIS_SESSION) == 0
            } {
                dialog.permit.revoke();
            }
        }
        TDN_TIMER if !dialog.valid(hwnd) => {
            dialog.permit.revoke();
            // SAFETY: close only our current confirmation with its Cancel
            // response. No message is sent to any target application.
            unsafe { SendMessageW(hwnd, TDM_CLICK_BUTTON as u32, IDCANCEL as usize, 0) };
        }
        TDN_BUTTON_CLICKED => {
            if w == ALLOW as usize && dialog.valid(hwnd) {
                dialog.approved.store(true, SeqCst);
            } else {
                dialog.permit.transition(CANCELLED);
            }
        }
        _ => {}
    }
    0
}

fn show(owner: HWND, permit: &Permit, labels: (String, String, String)) -> bool {
    let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<_>>();
    let title = wide("EDEN Carbon · Windows");
    let heading = wide(&labels.0);
    let explanation = wide(&labels.1);
    let approval = wide(&labels.2);
    let button = TASKDIALOG_BUTTON {
        nButtonID: ALLOW,
        pszButtonText: approval.as_ptr(),
    };
    let dialog = Dialog {
        owner,
        permit,
        approved: AtomicBool::new(false),
    };
    let config = TASKDIALOGCONFIG {
        cbSize: size_of::<TASKDIALOGCONFIG>() as u32,
        hwndParent: owner,
        dwFlags: TDF_POSITION_RELATIVE_TO_WINDOW
            | TDF_ALLOW_DIALOG_CANCELLATION
            | TDF_CALLBACK_TIMER,
        dwCommonButtons: TDCBF_CANCEL_BUTTON,
        pszWindowTitle: title.as_ptr(),
        pszMainInstruction: heading.as_ptr(),
        pszContent: explanation.as_ptr(),
        cButtons: 1,
        pButtons: &button,
        nDefaultButton: IDCANCEL,
        pfCallback: Some(notify),
        lpCallbackData: std::ptr::from_ref(&dialog) as isize,
        ..Default::default()
    };
    let mut selected = IDCANCEL;
    permit.modal.store(true, SeqCst);
    // SAFETY: require Carbon to own focus before showing a modal on its main
    // window. All strings and the callback context outlive this blocking call.
    let ok = permit.pending()
        && !owner.is_null()
        && unsafe {
            GetForegroundWindow() == owner
                && IsWindowVisible(owner) != 0
                && IsIconic(owner) == 0
                && TaskDialogIndirect(
                    &config,
                    &mut selected,
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                ) == 0
        };
    permit.modal.store(false, SeqCst);
    ok && selected == ALLOW && dialog.approved.load(SeqCst) && permit.pending()
}

pub(super) fn review(
    window: &WebviewWindow,
    permit: Arc<Permit>,
    action: Action,
    app: &str,
    number: u32,
    locale: &str,
) -> Result<()> {
    let labels = strings(locale, action, app, number);
    confirm(window, permit, labels)
}

pub(super) fn confirm(
    window: &WebviewWindow,
    permit: Arc<Permit>,
    labels: (String, String, String),
) -> Result<()> {
    let owner = window.hwnd()?.0 as usize;
    let limit = permit
        .deadline
        .saturating_duration_since(std::time::Instant::now());
    ensure!(permit.pending(), BLOCKED);
    let (send, receive) = mpsc::channel();
    let ui = window.clone();
    window.run_on_main_thread(move || {
        let allowed =
            ui.hwnd().is_ok_and(|h| h.0 as usize == owner) && show(owner as HWND, &permit, labels);
        let _ = send.send(allowed);
    })?;
    ensure!(
        receive.recv_timeout(limit + Duration::from_secs(1)) == Ok(true),
        BLOCKED
    );
    Ok(())
}
