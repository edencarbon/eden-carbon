//! Windows server QA. No model, profile, picker, pre-existing identity or
//! certificate trust setting. The two clients see only the generated leaf.
use super::super::identity::Failure;
use super::*;

mod fixture;

fn opt_in() -> Result<()> {
    ensure!(
        std::env::var("EDEN_TEST_REMOTE_CNG").as_deref() == Ok("1"),
        "Explicit Windows Rustls/CNG test opt-in required"
    );
    Ok(())
}

fn credential() -> Result<(TlsAcceptor, String)> {
    let mut id = fixture::ephemeral()?;
    ensure!(
        matches!(
            TlsAcceptor::from_pkcs12(&mut id.archive, ""),
            Err(Failure::Input)
        ),
        "Empty password was accepted"
    );
    ensure!(
        matches!(
            TlsAcceptor::from_pkcs12(&mut [0u8; 8], &id.password),
            Err(Failure::Archive)
        ),
        "Invalid PFX was accepted"
    );
    ensure!(
        matches!(
            TlsAcceptor::from_pkcs12(&mut id.public_only, &id.password),
            Err(Failure::Key)
        ),
        "A certificate without a key passed the identity check"
    );
    ensure!(
        matches!(
            TlsAcceptor::from_pkcs12(&mut id.archive, &id.password[..16]),
            Err(Failure::Archive)
        ),
        "Invalid password was accepted"
    );
    let tls = match TlsAcceptor::from_pkcs12(&mut id.archive, &id.password) {
        Ok(tls) => tls,
        Err(Failure::Credentials) => {
            bail!("Rustls/CNG declined an ephemeral inbound credential. No persisted-key retry.")
        }
        Err(step) => bail!("Ephemeral PFX check failed at {step:?}"),
    };
    // Only the imported store and the public PEM survive this function.
    Ok((tls, id.pem))
}

#[test]
#[ignore = "Explicit Rustls/CNG opt-in. Generates a temporary Windows identity in memory. No listener."]
fn rustls_cng_in_memory_identity() -> Result<()> {
    opt_in()?;
    drop(credential()?);
    Ok(())
}

fn reject_plain_http(addr: SocketAddrV4) -> Result<()> {
    ensure!(*addr.ip() == Ipv4Addr::LOCALHOST, "Wrong test address");
    let limit = Duration::from_secs(3);
    let mut socket = TcpStream::connect_timeout(&SocketAddr::V4(addr), limit)?;
    socket.set_read_timeout(Some(limit))?;
    socket.set_write_timeout(Some(limit))?;
    // No headers containing credentials, body or API routes.
    write!(
        socket,
        "GET / HTTP/1.1\r\nHost: {addr}\r\nConnection: close\r\n\r\n"
    )?;
    let _ = socket.shutdown(Shutdown::Write);
    let mut bytes = [0; 8];
    match socket.read(&mut bytes) {
        Ok(0) => Ok(()),
        Ok(_) if bytes[0] == 0x15 => Ok(()), // TLS alert
        Err(e)
            if matches!(
                e.kind(),
                io::ErrorKind::ConnectionReset | io::ErrorKind::ConnectionAborted
            ) =>
        {
            Ok(())
        }
        _ => bail!("The TLS worker did not reject a cleartext connection"),
    }
}

#[test]
#[ignore = "Explicit Windows Rustls/CNG HTTPS QA. Requires EDEN_TEST_REMOTE_CNG=1 and EDEN_TEST_REMOTE_NODE."]
fn rustls_cng_two_devices() -> Result<()> {
    opt_in()?;
    let node = trusted_node()?;
    let deadline = Instant::now() + Duration::from_secs(42);
    // No listener and no helper are started unless native credential
    // acquisition and all negative PFX checks have already succeeded.
    let (tls, leaf) = credential()?;
    ensure!(Instant::now() < deadline, "Rustls/CNG setup deadline");
    let work = tempfile::tempdir()?;
    let app = service(work.path())?;
    let mut mobile = Node::start(&node, work.path(), "clients", deadline)?;
    let (addr, gate, run) = fixture_listener(&app)?;
    let worker = Worker {
        state: app.remote.state.clone(),
        gate: gate.clone(),
        run: run.clone(),
        addr,
        tls,
    };
    thread::scope(|scope| {
        // Use the real worker, including rate limiting, timed Wire, TLS
        // handshake and HTTP dispatch. One joinable thread suffices here.
        let guard = CloseOnExit(gate.clone());
        let server = scope.spawn(move || worker.run());
        let result = (|| -> Result<()> {
            mobile.call(json!({"op":"init","port":addr.port(),"cert":leaf}))?;
            reject_plain_http(addr)?;
            let refusal = mobile
                .call(json!({"op":"untrusted"}))
                .context("Client could not confirm rejection of an untrusted leaf")?;
            ensure!(
                refusal["rejected"] == true,
                "Untrusted certificate accepted"
            );
            let before = app.remote_action("remote.status", &json!({"project":PROJECT}))?;
            ensure!(
                before["running"] == true
                    && before["sessions"] == json!([])
                    && before["proposals"] == json!([])
                    && before["audit"]
                        .as_array()
                        .is_some_and(|events| events.iter().any(|e| e["event"] == "failure")),
                "Rejected transports changed session state or were not recorded"
            );
            scenario(&app, &mut mobile, &run, addr, &gate)
                .context("Rustls/CNG HTTPS scenario failed after credential acquisition")
        })();
        drop(guard);
        server
            .join()
            .map_err(|_| anyhow::anyhow!("Rustls/CNG worker failed"))?;
        result
    })
}
