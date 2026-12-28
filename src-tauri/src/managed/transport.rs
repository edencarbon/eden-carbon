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

pub(super) async fn ready(model: &LocalModel) -> Result<bool> {
    let state = send(model, "/health", None, || Ok(())).await?;
    if state.status().as_u16() == 503 {
        return Ok(false);
    }
    let info = json(state).await?;
    if info["loaded"] != true {
        return Ok(false);
    }
    let received = json(models(model).await?).await?;
    ensure!(
        received["data"]
            .as_array()
            .is_some_and(|rows| rows.len() == 1 && rows[0]["id"] == model.id),
        "Identità del modello diversa da quella richiesta"
    );
    Ok(true)
}
