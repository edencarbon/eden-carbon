//! Metadata-only GGUF and Basalt. The empty worker exits before any job is admitted.
use super::chat_options;
use crate::{Service, connectors::tests::isolated, managed::LocalModel, store, util::new_id};
use anyhow::Result;
use serde_json::{Value, json};
use std::sync::{Arc, atomic::Ordering::SeqCst};

struct Fixture {
    app: Arc<Service>,
    project: String,
    chat: String,
    local: Value,
}

impl Fixture {
    fn new(temp: &tempfile::TempDir) -> Result<Self> {
        // Runs Service::open against temp and waits for the empty worker to exit.
        let app = isolated(temp)?;
        app.offline.store(true, SeqCst);
        let state = app.snapshot()?;
        let project = crate::util::id(&state, "project")?.to_owned();
        let chat = crate::util::id(&state, "chat")?.to_owned();
        let mut local = state["settings"].clone();
        let model = "f".repeat(64);
        app.conn()?.execute(
            "INSERT INTO models(id,name,bytes,source,installed,context)
             VALUES(?,'Local fixture',4096,'fixture',1,8192)",
            [&model],
        )?;
        local["model"] = json!(model);
        local["context"] = json!(4096);
        local["limit"] = json!(512);
        app.dispatch(
            "options",
            &json!({"project":project,"chat":chat,"value":local}),
        )?;
        Ok(Self {
            app,
            project,
            chat,
            local,
        })
    }

    fn attach(&self) -> Result<Value> {
        let model = LocalModel {
            id: "Synthetic Basalt".into(),
            generation: new_id(),
            token: new_id(),
            port: 31212,
            pid: 4401,
        };
        self.app.link_managed(
            &*self.app.conn()?,
            &self.project,
            &model,
            "none",
            32768,
            json!({"id":"a".repeat(64),"parallel":1,"context":32768,"reasoning":"none"}),
        )?;
        let link = self.app.connection_info(&self.project);
        assert_eq!(link["active"], true);
        assert_eq!(link["managed"], true);
        assert_eq!(link["residentContext"], 32768);
        Ok(link)
    }

    fn detach(&self, link: &Value) -> Result<()> {
        self.app.dispatch(
            "connection.disable",
            &json!({"project":self.project,"id":link["id"]}),
        )?;
        assert!(self.app.connection_info(&self.project).is_null());
        Ok(())
    }

    fn set_limits(&self, link: &Value, context: u64, limit: u64) -> Result<()> {
        let mut next = self.local.clone();
        next["context"] = json!(context);
        next["limit"] = json!(limit);
        let result = self.app.dispatch(
            "options",
            &json!({"project":self.project,"chat":self.chat,"connection":link["id"],"value":next}),
        )?;
        assert_eq!(result, json!({}));
        Ok(())
    }

    fn check_limits(&self, context: u64, limit: u64) -> Result<()> {
        let link = self.app.connection_info(&self.project);
        let db = self.app.conn()?;
        let effective = chat_options(&db, &self.project, &link);
        assert_eq!(effective["context"], context);
        assert_eq!(effective["limit"], limit);
        assert_eq!(store::options(&db, &self.project), self.local);
        Ok(())
    }
}

#[test]
fn service_limits_leave_the_gguf_and_its_backup_unchanged() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let f = Fixture::new(&temp)?;
    let backup = json!({"projects":[f.project],"weights":[]});
    let before = f.app.dispatch("backup.plan", &backup)?;
    assert!(before["digest"].is_string());
    let link = f.attach()?;
    f.check_limits(4096, 512)?;
    for (context, limit) in [(16384, 1024), (32768, 2048)] {
        f.set_limits(&link, context, limit)?;
        f.check_limits(context, limit)?;
        let active = f.app.connection_info(&f.project);
        assert_eq!(active["id"], link["id"]);
        assert_eq!(active["residentContext"], 32768);
        assert_eq!(
            active["requestLimits"],
            json!({"context":context,"limit":limit})
        );
    }
    assert!(f.set_limits(&link, 65536, 512).is_err());
    assert!(f.set_limits(&link, 16384, 16384).is_err());
    f.check_limits(32768, 2048)?;
    let after = f.app.dispatch("backup.plan", &backup)?;
    assert_eq!(before["digest"], after["digest"]);
    f.detach(&link)?;
    f.check_limits(4096, 512)?;
    let mut invalid = f.local.clone();
    invalid["context"] = json!(16384);
    let args = json!({"project":f.project,"chat":f.chat,"value":invalid});
    assert!(f.app.dispatch("options", &args).is_err());
    f.check_limits(4096, 512)?;
    Ok(())
}

#[test]
fn managed_chat_effort_belongs_to_one_project_and_package() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let f = Fixture::new(&dir)?;
    let link = f.attach()?;
    let update = |conn: &Value, level: &str| {
        f.app.dispatch("options",&json!({
        "project":f.project,"chat":f.chat,"value":f.local,"connection":conn["id"],"reasoning":level
    }))
    };
    assert_eq!(link["reasoning"], "none");
    assert_eq!(link["hybrid"], false);
    assert!(update(&link, "max").is_err());
    update(&link, "medium")?;
    let current = f.app.connection_info(&f.project);
    assert_eq!(current["reasoning"], "medium");
    assert_eq!(current["id"], link["id"]);
    f.check_limits(4096, 512)?;
    f.detach(&current)?;
    let restored = f.attach()?;
    assert_eq!(restored["reasoning"], "medium");
    assert!(update(&link, "high").is_err());
    assert_eq!(f.app.connection_info(&f.project)["reasoning"], "medium");
    f.detach(&restored)?;
    let model = LocalModel {
        id: "Synthetic hybrid".into(),
        generation: new_id(),
        token: new_id(),
        port: 31213,
        pid: 4402,
    };
    let plan = json!({"id":"b".repeat(64),"parallel":1,"context":8192,"reasoning":"high"});
    let attach = || -> Result<Value> {
        f.app.bind_managed(
            &*f.app.conn()?,
            &f.project,
            &model,
            "high",
            8192,
            plan.clone(),
            true,
        )?;
        Ok(f.app.connection_info(&f.project))
    };
    let hybrid = attach()?;
    assert_eq!(hybrid["hybrid"], true);
    assert_eq!(hybrid["reasoning"], "high");
    assert!(update(&hybrid, "medium").is_err());
    update(&hybrid, "max")?;
    assert_eq!(f.app.connection_info(&f.project)["reasoning"], "max");
    let prefs = crate::util::setting(&*f.app.conn()?, "managedBasalt");
    assert_eq!(prefs, plan);
    assert!(crate::util::setting(&*f.app.conn()?, &format!("managedAuto:{}", f.project)).is_null());
    f.detach(&hybrid)?;
    let next = attach()?;
    assert_eq!(next["reasoning"], "max");
    f.detach(&next)?;
    assert_eq!(f.attach()?["reasoning"], "none");
    Ok(())
}

#[test]
fn new_hybrid_chat_uses_the_verified_window_and_leaves_local_preferences_alone() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let f = Fixture::new(&temp)?;
    for size in [8192, 100_000, 1_048_576] {
        let model = LocalModel {
            id: "Synthetic hybrid".into(),
            generation: new_id(),
            token: new_id(),
            port: 31213,
            pid: 4402,
        };
        let plan = json!({"id":"b".repeat(64),"parallel":1,"context":size,"reasoning":"high"});
        f.app.bind_managed(
            &*f.app.conn()?,
            &f.project,
            &model,
            "high",
            size,
            plan,
            true,
        )?;
        let live = f.app.connection_info(&f.project);
        f.check_limits(size, 512)?;
        assert!(f.set_limits(&live, size + 1, 512).is_err());
        f.set_limits(&live, 4096, 1024)?;
        f.check_limits(4096, 1024)?;
        f.set_limits(&live, size, 1024)?;
        f.check_limits(size, 1024)?;
        f.detach(&live)?;
        f.check_limits(4096, 512)?;
    }
    Ok(())
}

#[test]
fn a_stale_link_cannot_write_into_local_or_reconnected_settings() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let f = Fixture::new(&temp)?;
    let old = f.attach()?;
    f.set_limits(&old, 32768, 1024)?;
    f.detach(&old)?;
    // Both proposed numbers would be valid locally. Only the stale ID forbids them.
    assert!(f.set_limits(&old, 2048, 256).is_err());
    f.check_limits(4096, 512)?;
    let current = f.attach()?;
    assert_ne!(old["id"], current["id"]);
    f.check_limits(4096, 512)?;
    f.set_limits(&current, 16384, 1024)?;
    assert!(f.set_limits(&old, 8192, 512).is_err());
    f.check_limits(16384, 1024)?;
    Ok(())
}

#[test]
fn changing_only_the_service_context_invalidates_preview_and_freezes_the_new_limits() -> Result<()>
{
    let temp = tempfile::tempdir()?;
    let f = Fixture::new(&temp)?;
    let link = f.attach()?;
    let args = json!({"project":f.project,"chat":f.chat,"connection":link["id"],
        "text":"Synthetic request","refs":[],"consent":true});
    let old = f.app.dispatch("connection.preview", &args)?;
    assert!(old["digest"].is_string());
    let mut long = args.clone();
    long["text"] = json!("x".repeat(9000));
    assert!(f.app.dispatch("connection.preview", &long).is_err());
    f.set_limits(&link, 16384, 512)?;
    let mut stale = args.clone();
    stale["digest"] = old["digest"].clone();
    assert!(f.app.dispatch("chat.send", &stale).is_err());
    let state = f.app.snapshot()?;
    assert_eq!(state["messages"], json!([]));
    assert_eq!(state["jobs"], json!([]));
    let new = f.app.dispatch("connection.preview", &args)?;
    assert_ne!(new["digest"], old["digest"]);
    // This would exceed even the local GGUF's declared maximum.
    let preview = f.app.dispatch("connection.preview", &long)?;
    long["digest"] = preview["digest"].clone();
    f.app.dispatch("chat.send", &long)?;
    // Future requests can change, while this queued request keeps its approved limits.
    f.set_limits(&link, 32768, 2048)?;
    f.check_limits(32768, 2048)?;
    let state = f.app.snapshot()?;
    let job = &state["jobs"][0];
    assert_eq!(job["status"], "queued");
    assert_eq!(job["spec"]["connection"], link["id"]);
    assert_eq!(job["spec"]["settings"]["context"], 16384);
    assert_eq!(job["spec"]["settings"]["limit"], 512);
    assert_eq!(job["spec"]["digest"], preview["digest"]);
    Ok(())
}

const VOICE_WAIT: &str =
    "Attendi la risposta vocale o termina la chiamata prima di modificare i parametri.";

#[test]
fn a_queued_call_blocks_only_its_project_until_cancelled() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let f = Fixture::new(&temp)?;
    let link = f.attach()?;
    f.set_limits(&link, 16384, 1024)?;
    // The worker is stopped. Only the durable receipt drives the save guard.
    let job = crate::jobs::queue(
        &*f.app.conn()?,
        &f.project,
        Some(&f.chat),
        "chat",
        "Synthetic turn",
        &json!({"voiceCall":true,"connection":link["id"],"message":new_id(),"user":new_id()}),
        "queued",
        7,
        None,
    )?;
    let mut next = f.local.clone();
    next["context"] = json!(2048);
    let local = json!({"project":f.project,"chat":f.chat,"value":next});
    assert_eq!(
        f.app.dispatch("options", &local).unwrap_err().to_string(),
        VOICE_WAIT
    );
    assert_eq!(
        f.set_limits(&link, 32768, 2048).unwrap_err().to_string(),
        VOICE_WAIT
    );
    f.check_limits(16384, 1024)?;
    let other: String = f.app.conn()?.query_row(
        "SELECT id FROM projects WHERE id<>? LIMIT 1",
        [&f.project],
        |r| r.get(0),
    )?;
    f.app
        .dispatch("options", &json!({"project":other,"value":next}))?;
    assert_eq!(store::options(&*f.app.conn()?, &other), next);
    f.app.dispatch(
        "job.action",
        &json!({"project":f.project,"id":job,"action":"cancel"}),
    )?;
    f.set_limits(&link, 32768, 2048)?;
    f.check_limits(32768, 2048)?;
    f.app.dispatch("options", &local)?;
    assert_eq!(store::options(&*f.app.conn()?, &f.project), next);
    Ok(())
}

#[test]
fn reopening_retires_an_interrupted_local_turn_before_the_next_save() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let f = Fixture::new(&temp)?;
    let job = crate::jobs::queue(
        &*f.app.conn()?,
        &f.project,
        Some(&f.chat),
        "chat",
        "Synthetic local turn",
        &json!({"voiceCall":true,"message":new_id(),"user":new_id()}),
        "starting",
        7,
        None,
    )?;
    let mut next = f.local.clone();
    next["limit"] = json!(768);
    let args = json!({"project":f.project,"chat":f.chat,"value":next});
    let assert_frozen = || -> Result<()> {
        assert_eq!(
            f.app.dispatch("options", &args).unwrap_err().to_string(),
            VOICE_WAIT
        );
        f.check_limits(4096, 512)
    };
    assert_frozen()?;
    crate::jobs::record(&*f.app.conn()?, &job, "running", "Synthetic state")?;
    assert_frozen()?;
    let project = f.project.clone();
    drop(f);
    let reopened = isolated(&temp)?;
    let status: String =
        reopened
            .conn()?
            .query_row("SELECT status FROM jobs WHERE id=?", [&job], |r| r.get(0))?;
    assert_eq!(status, "interrupted");
    reopened.dispatch("options", &args)?;
    assert_eq!(store::options(&*reopened.conn()?, &project), next);
    Ok(())
}
