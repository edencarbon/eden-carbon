//! A private test process supplies a real Windows handle without starting a
//! server, sampling the GPU, opening a port or loading a model.
use super::*;
use crate::jobs;
use serde_json::{Value, json};
use std::{
    io::Read,
    os::windows::io::AsHandle,
    sync::{Arc, atomic::Ordering::SeqCst},
};
use windows_sys::Win32::{
    Foundation::{WAIT_OBJECT_0, WAIT_TIMEOUT},
    System::Threading::WaitForSingleObject,
};

#[test]
fn unload_only_the_reviewed_resident() -> Result<()> {
    const PIPE: &str = "EDEN_TEST_UNLOAD_PIPE";
    if std::env::var_os(PIPE).is_some() {
        // The parent owns the only writer. EOF also releases this child if
        // its parent test process exits unexpectedly.
        let _ = std::io::stdin().read(&mut [0u8; 1]);
        return Ok(());
    }

    let temp = tempfile::tempdir()?;
    let service = Service::open(
        temp.path().join("data"),
        temp.path().join("engine"),
        true,
        Box::new(|_| {}),
    )?;
    service.closing.store(true, SeqCst);
    service.wake();
    assert!(service.wait_for_worker_exit(Duration::from_secs(8)));
    let mut service = Arc::try_unwrap(service)
        .ok()
        .context("test worker still running")?;
    service.closing.store(false, SeqCst);
    service.suspend_gpu_monitor = true;
    let service = Arc::new(service);
    let state = service.snapshot()?;
    let project = string(&state, "project");
    let chat = string(&state, "chat");
    let other = state["projects"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| string(p, "id"))
        .find(|&p| p != project)
        .unwrap();
    let plan = Plan {
        id: "c".repeat(64),
        parallel: 2,
        context: 8192,
        reasoning: "none".into(),
    };
    let generation = new_id();
    let request = json!({"project":project,"chat":chat,"id":plan.id,
        "generation":generation,"consent":true});
    let unload = |value: &Value| service.dispatch("managed.unload", value);
    assert!(unload(&request).is_err());
    {
        let mut slot = service.managed.inner.lock().unwrap();
        slot.pending = Some(crate::managed::Pending::new(generation.clone(), plan.clone()));
    }
    assert!(service.managed.uses_package(&plan.id));
    assert!(!service.managed.uses_package(&"e".repeat(64)));
    assert!(unload(&request).is_err());
    {
        let mut slot = service.managed.inner.lock().unwrap();
        assert!(slot.pending.take().is_some() && !slot.stopping);
        slot.stopping = true;
    }
    assert!(service.managed.uses_package(&plan.id));
    assert!(unload(&request).is_err());
    let child = Command::new(std::env::current_exe()?)
        .args([
            "--exact",
            "managed::engine::unload_tests::unload_only_the_reviewed_resident",
        ])
        .current_dir(temp.path())
        .env(PIPE, "1")
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()?;
    let process = child.as_handle().try_clone_to_owned()?;
    let group = crate::runtime::child_group(&child)?;
    // SAFETY: this is a retained handle of the original synthetic child.
    let signal = || unsafe { WaitForSingleObject(process.as_raw_handle(), 0) };
    assert_eq!(signal(), WAIT_TIMEOUT);
    let model = LocalModel {
        generation: generation.clone(),
        id: "example".into(),
        pid: child.id(),
        port: 8082,
        token: new_id(),
    };
    {
        let mut slot = service.managed.inner.lock().unwrap();
        slot.stopping = false;
        slot.live = Some(Resident {
            child,
            model: model.clone(),
            plan: plan.clone(),
            hybrid: false,
            group: Some(group),
            _files: vec![],
        });
        slot.stopping = true;
        assert!(!slot.reap_release()?);
        assert!(slot.stopping && slot.live.is_some());
        slot.stopping = false;
    }
    let auto = format!("managedAuto:{project}");
    {
        let db = service.conn()?;
        service.link_managed(&db, project, &model, "none", plan.context, plan.save())?;
        set(&db, &auto, &plan.save())?;
    }
    let status = service.dispatch("managed.status", &json!({"project":project}))?;
    assert_eq!(
        status["live"],
        json!({"id":plan.id,"generation":generation})
    );
    assert!(status["selected"].is_null());
    assert!(!status.to_string().contains(&model.token));
    let old = service.connection_info(project);
    for (field, invalid) in [
        ("chat", json!(new_id())),
        ("project", json!(other)),
        ("generation", json!(new_id())),
        ("id", json!("a".repeat(64))),
        ("consent", json!(false)),
        ("pid", json!(model.pid)),
        ("generation", json!(format!(" {generation}"))),
    ] {
        let mut bad = request.clone();
        bad[field] = invalid;
        assert!(unload(&bad).is_err());
        assert_eq!(service.connection_info(project), old);
        assert!(service.managed.uses_package(&plan.id));
    }
    {
        let db = service.conn()?;
        service.link_managed(&db, other, &model, "none", plan.context, plan.save())?;
    }
    assert!(unload(&request).is_err());
    assert!(service.is_managed_link(other, &generation));
    assert_eq!(service.connection_info(project), old);
    service.forget_connection(other);
    let job = jobs::queue(
        &*service.conn()?,
        project,
        None,
        "arena",
        "synthetic",
        &json!({"connection":old["id"]}),
        "paused",
        1,
        None,
    )?;
    for phase in ["paused", "queued", "starting", "running"] {
        service
            .conn()?
            .execute("UPDATE jobs SET status=? WHERE id=?", [phase, &job])?;
        assert!(unload(&request).is_err());
        assert_eq!(service.connection_info(project), old);
        assert!(service.conn()?.has_row(
            "SELECT 1 FROM jobs WHERE id=? AND status=?",
            [&job[..], phase]
        )?);
    }
    service
        .conn()?
        .execute("UPDATE jobs SET status='done' WHERE id=?", [&job])?;
    assert_eq!(signal(), WAIT_TIMEOUT);
    assert_eq!(unload(&request)?, json!({"unloaded":true}));
    assert_eq!(signal(), WAIT_OBJECT_0);
    assert!(!service.managed.busy());
    assert!(!service.managed.uses_package(&plan.id));
    assert!(service.connection_info(project).is_null());
    assert_eq!(setting(&*service.conn()?, &auto), plan.save());
    assert_eq!(setting(&*service.conn()?, "managedBasalt"), plan.save());
    assert!(unload(&request).is_err());
    service.close();
    Ok(())
}
