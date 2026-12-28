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
    choice: String,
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
    pub(crate) fn link_managed(
        &self,
        db: &Connection,
        p: &str,
        model: &LocalModel,
        reasoning: &str,
        context: u64,
        prefs: Value,
    ) -> Result<()> {
        let mut slots = self.connections.lock().unwrap();
        ensure!(
            !slots.contains_key(p) && self.can_use_owned(),
            "Scollega il servizio corrente prima di collegare Basalt"
        );
        let choice = new_id();
        let link = ConnectionInfo {
            request_limits: None,
            id: new_id(),
            engine: "Basalt".into(),
            port: model.port,
            model: model.id.clone(),
            resource: String::new(),
            auth: None,
            managed: Some(Binding {
                generation: model.generation.clone(),
                reasoning: reasoning.into(),
                context,
                choice: choice.clone(),
            }),
            active: true,
            latency: 0,
            tested: now(),
            pending: false,
            models: vec![],
        };
        let tx = db.unchecked_transaction()?;
        if setting(&tx, "managedBasalt") != prefs {
            tx.execute("DELETE FROM settings WHERE key GLOB 'managedAuto:*'", [])?;
        }
        set(&tx, "managedBasalt", &prefs)?;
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
