//! Only native code may construct a managed binding. The session token never
//! enters the persistent connector store, a WebView event or a job payload.
use super::*;
use crate::managed::LocalModel;
use rusqlite::Connection;

#[derive(Clone)]
pub(super) struct Binding {
    pub generation: String,
    pub reasoning: String,
    pub context: u64,
    pub hybrid: bool,
    package: String,
    launch_effort: String,
    choice: String,
}

fn chat_effort_key(p: &str) -> String {
    format!("managedEffort:{p}")
}

impl Binding {
    fn supports(&self, effort: &str) -> bool {
        matches!(effort, "none" | "high")
            || if self.hybrid {
                effort == "max"
            } else {
                effort == "medium"
            }
    }
    fn restore(&mut self, db: &Connection, p: &str) {
        let saved = setting(db, &chat_effort_key(p));
        let level = string(&saved, "reasoning");
        if !self.package.is_empty()
            && saved["id"] == self.package
            && saved["launch"] == self.launch_effort
            && self.supports(level)
        {
            self.reasoning = level.into();
        }
    }
    pub(super) fn save_effort(
        &self,
        tx: &rusqlite::Transaction<'_>,
        p: &str,
        level: &str,
    ) -> Result<()> {
        ensure!(
            !self.package.is_empty() && self.supports(level),
            "Livello di ragionamento non valido"
        );
        set(
            tx,
            &chat_effort_key(p),
            &json!({"id":self.package,"launch":self.launch_effort,"reasoning":level}),
        )
    }
}

impl Service {
    pub(super) fn can_use_owned(&self) -> bool {
        !self.closing.load(SeqCst) && !self.paused.load(SeqCst) && !self.emergency.load(SeqCst)
    }
    pub(super) fn allowed_for(&self, info: &ConnectionInfo) -> bool {
        if info.managed.is_some() {
            self.can_use_owned()
        } else {
            self.allowed()
        }
    }
    pub(crate) fn is_managed_link(&self, p: &str, generation: &str) -> bool {
        self.connections.lock().unwrap().get(p).is_some_and(|c| {
            c.active
                && c.managed
                    .as_ref()
                    .is_some_and(|m| m.generation == generation)
        })
    }
    pub(crate) fn owns_managed_choice(&self, p: &str, connection: &str, ticket: &str) -> bool {
        self.connections.lock().unwrap().get(p).is_some_and(|c| {
            c.active
                && !c.pending
                && c.id == connection
                && c.managed
                    .as_ref()
                    .is_some_and(|binding| binding.choice == ticket)
        })
    }
    #[cfg(test)]
    pub(crate) fn link_managed(
        &self,
        db: &Connection,
        p: &str,
        model: &LocalModel,
        reasoning: &str,
        context: u64,
        prefs: Value,
    ) -> Result<()> {
        self.bind_managed(db, p, model, reasoning, context, prefs, false)
    }

    pub(crate) fn bind_managed(
        &self,
        db: &Connection,
        p: &str,
        model: &LocalModel,
        reasoning: &str,
        context: u64,
        prefs: Value,
        hybrid: bool,
    ) -> Result<()> {
        let mut slots = self.connections.lock().unwrap();
        ensure!(
            !slots.contains_key(p) && self.can_use_owned(),
            "Scollega il servizio corrente prima di collegare Basalt"
        );
        let choice = new_id();
        // The per-chat effort never modifies a launch grant or the worker's
        // settings for another project, parallel role, or NOCA.
        let mut binding = Binding {
            generation: model.generation.clone(),
            reasoning: reasoning.into(),
            launch_effort: reasoning.into(),
            context,
            hybrid,
            package: crate::models::digest_id(string(&prefs, "id"))
                .unwrap_or_default()
                .into(),
            choice: choice.clone(),
        };
        binding.restore(db, p);
        let link = ConnectionInfo {
            // The hybrid launch plan is the verified resident window. A
            // previous 4K GGUF preset must not shrink a new 100K session.
            request_limits: hybrid.then(|| {
                let local = crate::store::options(db, p);
                [
                    context,
                    local["limit"]
                        .as_u64()
                        .unwrap_or(512)
                        .min(context.saturating_sub(128)),
                ]
            }),
            id: new_id(),
            engine: "Basalt".into(),
            port: model.port,
            model: model.id.clone(),
            resource: String::new(),
            auth: None,
            managed: Some(binding),
            active: true,
            latency: 0,
            tested: now(),
            pending: false,
            models: vec![],
        };
        let tx = db.unchecked_transaction()?;
        crate::managed::remember_launch(&tx, &prefs, hybrid)?;
        crate::store::service_choice::record(&tx, p, &choice, string(&prefs, "id"))?;
        tx.commit()?;
        slots.insert(p.to_owned(), link);
        Ok(())
    }
    pub(crate) fn unlink_managed(&self, generation: &str) -> Result<()> {
        let db = self.conn()?;
        let links = self
            .connections
            .lock()
            .unwrap()
            .iter()
            .filter_map(|(p, c)| {
                c.managed
                    .as_ref()
                    .filter(|b| b.generation == generation)
                    .map(|_| (p.clone(), c.id.clone()))
            })
            .collect::<Vec<_>>();
        let mut result = Ok(());
        for (project, id) in links {
            if let Err(e) = self.revoke_connections(&db, Some((&project, Some(&id)))) {
                result = Err(e)
            }
        }
        result
    }

    // Called with the DB and resident locked. No new job or managed link can
    // be admitted between checking the last use and taking this generation.
    pub(crate) fn unlink_idle_managed(
        &self,
        db: &Connection,
        project: &str,
        generation: &str,
        begin_stop: impl FnOnce() -> Result<()>,
    ) -> Result<()> {
        let mut slots = self.connections.lock().unwrap();
        let owns = |info: &ConnectionInfo| {
            info.managed
                .as_ref()
                .is_some_and(|b| b.generation == generation)
        };
        ensure!(
            !slots.iter().any(|(p, info)| p != project && owns(info)),
            "Basalt è collegato a un altro progetto. Scollegalo prima di liberare la memoria."
        );
        let current = slots.get(project).filter(|c| owns(c));
        if let Some(info) = current {
            checks::require_idle(db, project, &info.id).context(
                "Attendi la fine delle richieste a Basalt, comprese quelle in pausa o in coda.",
            )?;
        }
        // All preconditions hold. Keep the link intact if Windows refuses
        // termination. No operation below this point may fail or wait.
        begin_stop()?;
        if current.is_some() {
            slots.remove(project);
        }
        Ok(())
    }
}
