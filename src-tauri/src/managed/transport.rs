//! Only communicate with the server we launched. Check the actual socket, not
//! just an earlier observation of a listener. No redirection, proxy or retry.
use super::LocalModel;
use anyhow::{Context, Result, ensure};
use hyper::{
    Request,
    client::conn::http1,
    header::{AUTHORIZATION, HeaderValue},
};
use hyper_util::rt::TokioIo;
use reqwest::{Body, Response};
use serde_json::Value;
use std::time::Duration;
use tokio::{net::TcpStream, time::timeout};

pub(crate) async fn post(model: &LocalModel, body: &Value) -> Result<Response> {
    post_checked(model, body, || Ok(())).await
}
pub(crate) async fn post_checked(
    model: &LocalModel,
    body: &Value,
    admit: impl FnOnce() -> Result<()>,
) -> Result<Response> {
    send(model, "/v1/chat/completions", Some(body), admit).await
}
pub(crate) async fn models(model: &LocalModel) -> Result<Response> {
    send(model, "/v1/models", None, || Ok(())).await
}

async fn send(
    model: &LocalModel,
    path: &'static str,
    body: Option<&Value>,
    admit: impl FnOnce() -> Result<()>,
) -> Result<Response> {
    let address = std::net::SocketAddrV4::new(std::net::Ipv4Addr::LOCALHOST, model.port);
    let stream = timeout(Duration::from_secs(2), TcpStream::connect(address))
        .await??
        .into_std()?;
    crate::loopback::verify(&stream, model.pid)?;
    let io = TokioIo::new(TcpStream::from_std(stream)?);
    let (mut client, connection) = http1::handshake::<_, Body>(io).await?;
    tokio::spawn(async move {
        let _ = connection.await;
    });
    let mut key = HeaderValue::from_str(&format!("Bearer {}", model.token))?;
    key.set_sensitive(true);
    let request = Request::builder()
        .method(if body.is_some() { "POST" } else { "GET" })
        .uri(path)
        .header("Host", address.to_string())
        .header("Content-Type", "application/json")
        .header("Connection", "close")
        .header(AUTHORIZATION, key)
        .body(Body::from(
            body.map(serde_json::to_vec)
                .transpose()?
                .unwrap_or_default(),
        ))?;
    // Permission may have been withdrawn during loopback verification or
    // handshake. The request, including its body, is still private here.
    admit()?;
    let response = client.send_request(request).await?;
    Ok(Response::from(response.map(Body::wrap)))
}

async fn json(mut res: Response) -> Result<Value> {
    let mut body = Vec::new();
    ensure!(
        res.status().as_u16() == 200,
        "Stato del motore non disponibile"
    );
    while let Some(bytes) = res.chunk().await? {
        ensure!(
            bytes.len() + body.len() <= 65536,
            "Stato del motore troppo grande"
        );
        body.extend_from_slice(&bytes);
    }
    serde_json::from_slice(&body).context("Stato del motore non valido")
}

#[derive(Debug, PartialEq)]
pub(super) enum Readiness {
    Loading,
    Ready,
    WrongContext,
}

// The pinned Basalt runtime reports its live context on both endpoints.
// Don't attach chat budgets to a window the engine did not allocate.
fn confirmed(info: &Value, row: &Value, requested: u64) -> Readiness {
    if info["max_context"].as_u64() == Some(requested)
        && row["context_length"].as_u64() == Some(requested)
    {
        Readiness::Ready
    } else {
        Readiness::WrongContext
    }
}

pub(super) async fn ready(model: &LocalModel, requested: u64) -> Result<Readiness> {
    let state = send(model, "/health", None, || Ok(())).await?;
    if state.status().as_u16() == 503 {
        return Ok(Readiness::Loading);
    }
    let info = json(state).await?;
    if info["loaded"] != true {
        return Ok(Readiness::Loading);
    }
    let received = json(models(model).await?).await?;
    let rows = received["data"]
        .as_array()
        .filter(|rows| rows.len() == 1 && rows[0]["id"] == model.id)
        .context("Identità del modello diversa da quella richiesta")?;
    Ok(confirmed(&info, &rows[0], requested))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_a_confirmed_resident_context_is_attached() {
        let health = json!({"loaded":true,"max_context":100000});
        let model = json!({"context_length":100000});
        assert_eq!(confirmed(&health, &model, 100000), Readiness::Ready);
        assert_eq!(confirmed(&health, &model, 8192), Readiness::WrongContext);
        for n in [json!(8192), json!("100000"), Value::Null] {
            assert_eq!(
                confirmed(&health, &json!({"context_length":n}), 100000),
                Readiness::WrongContext
            );
            assert_eq!(
                confirmed(&json!({"max_context":n}), &model, 100000),
                Readiness::WrongContext
            );
        }
    }
}
