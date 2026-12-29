//! Monitor geometry, switching and one reviewed window placement at a time.
//! Selecting a display never grants control, capture or input permission.
use super::{Service, Workspace, scope};
use crate::util::{hash, id, new_id, string};
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value, json};
use std::time::{Duration, Instant};
use tauri::{Monitor, WebviewWindow};
use windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

pub(super) mod control;
mod focus;
mod relocate;
const CHANGED: &str = "La disposizione degli schermi è cambiata. Aggiorna l’elenco.";
const BLOCKED: &str = "Torna in EDEN e aggiorna le finestre disponibili.";
const FIRST: &str = "Esci dallo schermo intero prima di spostare EDEN.";
const NO_ROOM: &str = "Lo schermo è troppo piccolo per la finestra.";
const TTL: Duration = Duration::from_secs(60);

struct Display {
    key: String,
    bounds: [i32; 4],
    work: [i32; 4],
    primary: bool,
    current: bool,
    scale: f64,
    ordinal: Option<u32>,
}
impl Display {
    fn read(m: &Monitor, main: &Monitor, here: &Monitor) -> Option<Self> {
        let pos = m.position();
        let size = m.size();
        let region = m.work_area();
        let width = i32::try_from(size.width).ok()?;
        let height = i32::try_from(size.height).ok()?;
        pos.x.checked_add(width)?;
        pos.y.checked_add(height)?;
        let scale = m.scale_factor();
        if width <= 0 || height <= 0 || !(0.5..=8.).contains(&scale) {
            return None;
        }
        let bounds = [pos.x, pos.y, width, height];
        let work = [
            region.position.x,
            region.position.y,
            region.size.width.try_into().ok()?,
            region.size.height.try_into().ok()?,
        ];
        let primary = pos == main.position();
        let current = pos == here.position();
        let key = hash(format!("{:?}:{bounds:?}:{work:?}:{scale}:{primary}", m.name()).as_bytes());
        let ordinal = m
            .name()
            .and_then(|n| n.strip_prefix(r"\\.\DISPLAY"))
            .and_then(|s| s.parse::<u32>().ok())
            .filter(|n| (1..=999).contains(n));
        Some(Self {
            key,
            bounds,
            work,
            scale,
            primary,
            current,
            ordinal,
        })
    }
    // The map still allows selecting this monitor and reviewing its windows.
    // The secondary-only launch flag restricts only moving Carbon itself.
    fn move_restricted(&self) -> bool {
        self.primary && std::env::args_os().any(|arg| arg == "--require-secondary")
    }
    fn value(&self, ordinal: usize) -> Value {
        let [x, y, w, h] = self.bounds;
        json!({"id":self.key,"x":x,"y":y,"width":w,"height":h,"primary":self.primary,"current":self.current,
            "moveRestricted":self.move_restricted(),
            "number":self.ordinal.unwrap_or(ordinal as u32+1)})
    }
}
fn displays(window: &WebviewWindow) -> Result<Vec<Display>> {
    let primary = window.primary_monitor()?.context(CHANGED)?;
    let here = window.current_monitor()?.context(CHANGED)?;
    let mut list = window
        .available_monitors()?
        .iter()
        .filter_map(|m| Display::read(m, &primary, &here))
        .collect::<Vec<_>>();
    list.sort_by_key(|s| (!s.primary, s.bounds[0], s.bounds[1]));
    list.dedup_by_key(|d| d.bounds);
    ensure!(
        !list.is_empty() && list.iter().any(|d| d.current) && list.len() <= 64,
        CHANGED
    );
    // Fallback numbering must not conflict with a Windows device number.
    let mut ids = std::collections::BTreeSet::new();
    if list
        .iter()
        .any(|d| !d.ordinal.is_some_and(|ordinal| ids.insert(ordinal)))
    {
        for display in &mut list {
            display.ordinal = None
        }
    }
    Ok(list)
}
fn placement(work: [i32; 4], scale: f64, original: [u32; 2]) -> Option<[i32; 4]> {
    let [x, y, aw, ah] = work;
    if !(0.5..=8.).contains(&scale) {
        return None;
    }
    x.checked_add(aw)?;
    y.checked_add(ah)?;
    let axis = |available: i32, wanted: u32, minimum: f64| {
        let low = (minimum * scale).ceil() as i32;
        if available < low {
            return None;
        }
        let max = available.saturating_sub(24).max(low);
        Some(i32::try_from(wanted).ok()?.clamp(low, max))
    };
    let w = axis(aw, original[0], 360.)?;
    let h = axis(ah, original[1], 380.)?;
    Some([
        x.checked_add((aw - w) / 2)?,
        y.checked_add((ah - h) / 2)?,
        w,
        h,
    ])
}

fn foreground(window: &WebviewWindow) -> Result<()> {
    // SAFETY: this reads the foreground window handle only. It never grants
    // foreground rights to Carbon when another application is in use.
    let hwnd = window.hwnd()?.0;
    ensure!(
        !hwnd.is_null() && unsafe { GetForegroundWindow() } == hwnd,
        BLOCKED
    );
    Ok(())
}

pub(super) struct Lease {
    owner: String,
    chat: String,
    display: String,
    session: String,
    created: Instant,
    windows: Vec<(String, focus::Target)>,
}
impl Lease {
    fn permits(&self, p: &str, ch: &str, display: &str, session: &str) -> bool {
        self.owner == p
            && self.chat == ch
            && self.display == display
            && self.session == session
            && self.created.elapsed() < TTL
    }
}
impl Workspace {
    fn take_target(
        &self,
        p: &str,
        ch: &str,
        display: &str,
        session: &str,
        key: &str,
    ) -> Result<focus::Target> {
        // A stale request cannot consume a newer list. Once the session
        // matches, even a bad key or a failed activation uses up the list.
        let lease = {
            let mut list = self.windows.lock().unwrap();
            ensure!(
                list.as_ref()
                    .is_some_and(|l| l.permits(p, ch, display, session)),
                BLOCKED
            );
            list.take().context(BLOCKED)?
        };
        lease
            .windows
            .into_iter()
            .find_map(|(k, target)| (k == key).then_some(target))
            .context(BLOCKED)
    }

    fn drop_list(&self, p: &str, ch: &str, session: &str) {
        let mut slot = self.windows.lock().unwrap();
        if slot
            .as_ref()
            .is_some_and(|s| s.owner == p && s.chat == ch && s.session == session)
        {
            slot.take();
        }
    }
}

fn fields(a: &Value, more: &[&str]) -> Result<()> {
    let keys = a.as_object().context(BLOCKED)?;
    ensure!(
        keys.len() == 2 + more.len()
            && keys.contains_key("chat")
            && keys.contains_key("project")
            && more.iter().all(|k| keys.contains_key(*k)),
        BLOCKED
    );
    if more.contains(&"consent") {
        ensure!(a["consent"] == true, BLOCKED)
    }
    Ok(())
}

impl Service {
    pub(super) fn screen_action(
        &self,
        method: &str,
        a: &Value,
        p: &str,
        ch: &str,
    ) -> Result<Value> {
        match method {
            "desktop.screens.release" => {
                fields(a, &["session"])?;
                self.desktop
                    .window_actions
                    .release(&self.desktop, p, ch, id(a, "session")?);
                return Ok(Value::Null);
            }
            "desktop.screens.audit" => {
                fields(a, &[])?;
                scope(&*self.conn()?, p, ch)?;
                return Ok(self.desktop.window_actions.audit(p, ch));
            }
            "desktop.screens.window" => return control::run(self, a, p, ch),
            "desktop.screens.notepad.prepare" => return control::notepad::prepare(self, a, p, ch),
            "desktop.screens.notepad" => return control::notepad::run(self, a, p, ch),
            "desktop.screens.layout" => fields(a, &[])?,
            "desktop.screens.list" if a["manage"] == true => {
                fields(a, &["display", "consent", "manage"])?
            }
            "desktop.screens.list" if a["namesOnly"] == true => {
                fields(a, &["display", "consent", "namesOnly"])?
            }
            "desktop.screens.place" | "desktop.screens.list" => fields(a, &["display", "consent"])?,
            "desktop.screens.focus" => fields(a, &["display", "session", "target", "consent"])?,
            _ => bail!(BLOCKED),
        }
        self.desktop_live()?;
        scope(&*self.conn()?, p, ch)?;
        let window = self
            .parent_window
            .lock()
            .unwrap()
            .clone()
            .context(CHANGED)?;
        let screens = displays(&window)?;
        if method == "desktop.screens.layout" {
            return Ok(Value::Array(
                screens
                    .iter()
                    .enumerate()
                    .map(|(i, d)| d.value(i))
                    .collect(),
            ));
        }
        foreground(&window)?;
        let selected = screens
            .iter()
            .find(|m| m.key == string(a, "display"))
            .context(CHANGED)?;
        if method == "desktop.screens.place" {
            relocate::run(self, &window, selected, p, ch)?;
            return Ok(Value::Null);
        }
        if method == "desktop.screens.list" {
            let version = self.desktop.window_actions.version()?;
            let candidates = if a["manage"] == true {
                focus::manageable(selected.bounds)
            } else {
                focus::candidates(selected.bounds)
            };
            let targets = candidates
                .into_iter()
                .take(40)
                .map(|w| (new_id(), w))
                .collect::<Vec<_>>();
            let session = new_id();
            let options =
                (a["manage"] == true).then(|| control::Options::for_targets(&targets, selected));
            let reply = json!({"session":session,"windows":targets.iter().map(|(key,w)|{
                let mut row = json!({"key":key,"name":w.name});
                if let Some(book) = &options {
                    row["actions"] = json!(book.verbs(key));
                }
                row
            }).collect::<Vec<_>>()});
            foreground(&window)?;
            let db = self.conn()?;
            scope(&db, p, ch)?;
            self.desktop_live()?;
            if a["namesOnly"] == true {
                self.desktop
                    .window_actions
                    .names_only(&self.desktop, version)?;
                return Ok(reply);
            }
            self.desktop.window_actions.publish(
                &self.desktop,
                version,
                options,
                Lease {
                    owner: p.into(),
                    chat: ch.into(),
                    display: selected.key.clone(),
                    session,
                    windows: targets,
                    created: Instant::now(),
                },
            )?;
            return Ok(reply);
        }
        let session = id(a, "session")?;
        let key = id(a, "target")?;
        let target = self.desktop.window_actions.manual(
            &self.desktop,
            p,
            ch,
            &selected.key,
            session,
            key,
        )?;
        scope(&*self.conn()?, p, ch)?;
        foreground(&window)?;
        self.desktop_live()?;
        ensure!(focus::activate(&target, selected.bounds), BLOCKED);
        Ok(Value::Null)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fit_eden_in_the_actual_work_area() {
        assert_eq!(
            placement([-1080, -473, 1080, 1872], 1., [2560, 1440]),
            Some([-1068, -257, 1056, 1440])
        );
        assert_eq!(
            placement([0, 0, 1920, 1080], 1.5, [450, 260]),
            Some([690, 255, 540, 570])
        );
        assert_eq!(
            placement([-360, -380, 360, 380], 1., [490, 510]),
            Some([-360, -380, 360, 380])
        );
        assert!(placement([0, 0, 700, 780], 2., [10, 12]).is_none());
        assert!(placement([i32::MAX, 0, 801, 600], 1., [600, 640]).is_none());
    }
    #[test]
    fn target_permissions_are_local_and_expire() {
        let mut lease = Lease {
            owner: "p".into(),
            chat: "c".into(),
            display: "display".into(),
            session: "token".into(),
            created: Instant::now(),
            windows: vec![],
        };
        assert!(lease.permits("p", "c", "display", "token"));
        for (p, c, d, t) in [
            ("p2", "c", "display", "token"),
            ("p", "other", "display", "token"),
            ("p", "c", "alternate", "token"),
            ("p", "c", "display", "replay"),
        ] {
            assert!(!lease.permits(p, c, d, t))
        }
        lease.created = Instant::now() - TTL;
        assert!(!lease.permits("p", "c", "display", "token"));
        let ws = Workspace::default();
        *ws.windows.lock().unwrap() = Some(lease);
        ws.drop_list("p", "c", "old-token");
        assert!(ws.windows.lock().unwrap().is_some());
        ws.revoke_all();
        assert!(ws.windows.lock().unwrap().is_none());
    }
    #[test]
    fn cannot_supply_an_arbitrary_window_or_input() {
        let mut a = json!({"project":"p","chat":"c","display":"x","consent":true});
        let allowed = &["display", "consent"];
        fields(&a, allowed).unwrap();
        a["consent"] = false.into();
        assert!(fields(&a, allowed).is_err());
        a["consent"] = true.into();
        for bad in [
            "hwnd", "pid", "click", "text", "keys", "mouse", "command", "path",
        ] {
            let mut altered = a.clone();
            altered[bad] = "X".into();
            assert!(fields(&altered, allowed).is_err());
        }
    }
}
