//! Ephemeral project capabilities and cooperative cancellation.
//! Never hold the state mutex across a picker, database call, network or file I/O.
use super::*;
use std::collections::VecDeque;
use tokio::sync::oneshot;

const TICKET_AGE: Duration = Duration::from_secs(10 * 60);
const MAX_OPERATION: Duration = Duration::from_secs(20 * 60);
const RECENT_REQUESTS: usize = 128;
const TIMEOUT: &str = "Tempo di generazione scaduto";

pub(crate) struct Job {
    pub(crate) project: String,
    pub(super) request: String,
    pub(super) id: String,
    pub(super) revoked: AtomicBool,
    cancelled: AtomicBool,
    pub(crate) deadline: Instant,
    progress: Mutex<(&'static str, u64, u64)>,
    pub(crate) encoder: crate::media::generated::ExportControl,
}

impl Job {
    pub(super) fn new(project: &str, request: &str) -> Self {
        Self {
            project: project.into(),
            request: request.into(),
            // ComfyUI expects a canonical hyphenated UUID. Do not derive a
            // server job ID, output prefix or cancel target from the caller.
            id: uuid::Uuid::new_v4().to_string(),
            revoked: false.into(),
            cancelled: false.into(),
            deadline: Instant::now() + MAX_OPERATION,
            progress: Mutex::new(("choose", 0, 0)),
            encoder: Default::default(),
        }
    }

    fn stop(&self, revoke: bool) {
        if revoke {
            self.revoked.store(true, SeqCst);
        }
        self.cancelled.store(true, SeqCst);
        self.encoder.stop();
    }

    pub(crate) fn alive(&self) -> Result<()> {
        ensure!(
            !self.revoked.load(SeqCst) && !self.cancelled.load(SeqCst),
            STOPPED
        );
        ensure!(Instant::now() < self.deadline, TIMEOUT);
        Ok(())
    }

    pub(crate) fn progress(&self, stage: &'static str, done: u64, total: u64) {
        *self.progress.lock().unwrap() = (stage, done, total);
    }

    fn snapshot(&self) -> Value {
        let (stage, done, total) = *self.progress.lock().unwrap();
        json!({"stage": stage, "done": done, "total": total})
    }
}

pub(super) struct Grant {
    token: String,
    project: String,
    request: String,
    expires: Instant,
    pub(super) recipe: Recipe,
    pub(super) port: u16,
    pub(super) install: Installation,
    pub(super) owner: Option<portable::Owner>,
    // Dropping the grant cancels the expiry timer immediately.
    _timer: oneshot::Sender<()>,
}

struct Artifact {
    token: String,
    project: String,
    request: String,
    frames: Arc<Frames>,
}

#[derive(Default)]
struct State {
    active: Option<Arc<Job>>,
    ticket: Option<Grant>,
    result: Option<Artifact>,
    recent: VecDeque<(String, String)>,
}

impl State {
    fn remember(&mut self, project: &str, request: &str) -> bool {
        if self
            .recent
            .iter()
            .any(|(p, k)| p == project && k == request)
        {
            return false;
        }
        if self.recent.len() >= RECENT_REQUESTS {
            self.recent.pop_front();
        }
        self.recent.push_back((project.into(), request.into()));
        true
    }

    fn matches(&self, project: &str, request: &str) -> Option<&Job> {
        self.active
            .as_deref()
            .filter(|j| j.project == project && j.request == request)
    }

    fn revoke(&mut self, project: Option<&str>) {
        let applies = |p: &str| project.is_none_or(|id| id == p);
        if let Some(job) = &self.active
            && applies(&job.project)
        {
            // Keep the slot occupied while a cancelled worker is winding down.
            job.stop(true);
        }
        if self.ticket.as_ref().is_some_and(|t| applies(&t.project)) {
            self.ticket = None;
        }
        if self.result.as_ref().is_some_and(|r| applies(&r.project)) {
            self.result = None;
        }
    }
}

#[derive(Default)]
pub(crate) struct Workspace {
    inner: Arc<Mutex<State>>,
    pub(super) archive_reviews: super::comfypack::Reviews,
    pub(super) portable: super::portable::Portable,
}

pub(super) struct Active<'a> {
    state: &'a Workspace,
    pub(super) job: Arc<Job>,
}

impl Drop for Active<'_> {
    fn drop(&mut self) {
        let mut state = self.state.inner.lock().unwrap();
        if state
            .active
            .as_ref()
            .is_some_and(|v| Arc::ptr_eq(v, &self.job))
        {
            state.active = None;
        }
    }
}

impl Workspace {
    pub(crate) fn revoke_all(&self) {
        self.portable.revoke(None);
        self.archive_reviews.revoke(None);
        self.inner.lock().unwrap().revoke(None);
    }

    pub(crate) fn revoke_project(&self, project: &str) {
        self.portable.revoke(Some(project));
        self.archive_reviews.revoke(Some(project));
        self.inner.lock().unwrap().revoke(Some(project));
    }

    pub(super) fn begin(&self, project: &str, request: &str) -> Result<Active<'_>> {
        let mut state = self.inner.lock().unwrap();
        ensure!(state.active.is_none(), BUSY);
        ensure!(state.remember(project, request), STOPPED);
        let job = Arc::new(Job::new(project, request));
        state.active = Some(job.clone());
        Ok(Active { state: self, job })
    }

    pub(super) fn cancel(&self, project: &str, request: &str) {
        let mut state = self.inner.lock().unwrap();
        // A cancel may overtake the original dispatch on the blocking pool.
        state.remember(project, request);
        if let Some(job) = state.matches(project, request) {
            job.stop(false);
        }
        // Close only handles created by this request, including the narrow
        // window between native completion and delivery to the webview.
        if state
            .ticket
            .as_ref()
            .is_some_and(|v| v.project == project && v.request == request)
        {
            state.ticket = None;
        }
        if state
            .result
            .as_ref()
            .is_some_and(|v| v.project == project && v.request == request)
        {
            state.result = None;
        }
    }

    pub(super) fn progress(&self, project: &str, request: &str) -> Value {
        self.inner
            .lock()
            .unwrap()
            .matches(project, request)
            .filter(|j| !j.revoked.load(SeqCst))
            .map(Job::snapshot)
            .unwrap_or_default()
    }

    pub(super) fn close(&self, project: &str, ticket: &str, result: &str) {
        let mut state = self.inner.lock().unwrap();
        if state
            .ticket
            .as_ref()
            .is_some_and(|v| v.project == project && v.token == ticket)
        {
            state.ticket = None;
        }
        if state
            .result
            .as_ref()
            .is_some_and(|v| v.project == project && v.token == result)
        {
            state.result = None;
        }
    }

    pub(super) fn grant(
        &self,
        job: &Job,
        recipe: Recipe,
        port: u16,
        install: Installation,
        owner: Option<portable::Owner>,
    ) -> Result<Value> {
        let mut state = self.inner.lock().unwrap();
        job.alive()?;
        if let Some(owner) = &owner {
            owner.not_revoked()?;
        }
        let ended = owner.as_ref().map(portable::Owner::ended);
        let token = new_id();
        let mut answer = install.summary.clone();
        answer["ticket"] = json!(token);
        answer["recipe"] = json!(recipe);
        answer["port"] = json!(port);
        let expires = Instant::now() + TICKET_AGE;
        let weak = Arc::downgrade(&self.inner);
        let (timer, until_drop) = oneshot::channel::<()>();
        state.ticket = Some(Grant {
            token: token.clone(),
            project: job.project.clone(),
            request: job.request.clone(),
            recipe,
            port,
            install,
            owner,
            expires,
            _timer: timer,
        });
        // The task owns no process or model handles. Closing the job wakes
        // this grant even if the UI is gone or the service exits by itself.
        // An external service still gets its original ten-minute deadline.
        tauri::async_runtime::spawn(async move {
            let retired = async move {
                if let Some(mut signal) = ended {
                    let _ = signal.changed().await;
                } else {
                    std::future::pending::<()>().await;
                }
            };
            tokio::select! {
                _ = until_drop => return,
                _ = tokio::time::sleep_until(expires.into()) => {},
                _ = retired => {},
            }
            if let Some(shared) = weak.upgrade()
                && let Ok(mut state) = shared.lock()
                && state.ticket.as_ref().is_some_and(|v| v.token == token)
            {
                state.ticket = None;
            }
        });
        Ok(answer)
    }

    pub(super) fn consume(&self, job: &Job, ticket: &str) -> Result<Grant> {
        let mut state = self.inner.lock().unwrap();
        job.alive()?;
        ensure!(
            state
                .ticket
                .as_ref()
                .is_some_and(|t| { t.project == job.project && t.token == ticket }),
            EXPIRED
        );
        let grant = state.ticket.take().context(EXPIRED)?;
        ensure!(Instant::now() < grant.expires, EXPIRED);
        if let Some(owner) = &grant.owner {
            owner.not_revoked()?;
        }
        Ok(grant)
    }

    pub(super) fn publish(&self, job: &Job, recipe: Recipe, frames: Frames) -> Result<Value> {
        let mut state = self.inner.lock().unwrap();
        job.alive()?;
        let token = new_id();
        let answer = json!({
            "result": token, "recipe": recipe, "frames": frames.pngs.len(),
            "width": frames.width, "height": frames.height,
            "fps": if recipe == Recipe::Video { 16 } else { 0 },
        });
        state.result = Some(Artifact {
            token,
            project: job.project.clone(),
            request: job.request.clone(),
            frames: Arc::new(frames),
        });
        Ok(answer)
    }

    pub(super) fn frames(&self, project: &str, token: &str) -> Result<Arc<Frames>> {
        self.inner
            .lock()
            .unwrap()
            .result
            .as_ref()
            .filter(|r| r.project == project && r.token == token)
            .map(|r| r.frames.clone())
            .context(MISSING)
    }
}
