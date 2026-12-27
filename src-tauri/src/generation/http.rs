//! Fixed, local-only ComfyUI transport. Neither callers nor response data can
//! provide a URL, a filename, a redirect destination or a cancellation ID.
use super::*;
use hyper::{Request, client::conn::http1};
use hyper_util::rt::TokioIo;
use reqwest::{Body, Response};
use std::io::Cursor;
use std::net::{Ipv4Addr, SocketAddrV4};
use tokio::{net::TcpStream, runtime::Runtime, task::JoinSet, time::timeout};
#[cfg(test)]
mod tests;

const UNREACHABLE: &str = "ComfyUI non raggiungibile. Controlla porta e avvio locale";
const BAD: &str = "Risposta ComfyUI non valida per questa ricetta";
const TOO_BIG: &str = "Risposta troppo grande. Prova un formato più piccolo";
const OUTPUT: &str = "Fotogramma non valido. Esportazione bloccata";
const UNCERTAIN: &str = "Esito incerto. Controlla la coda di ComfyUI prima di riprovare";
const JSON_LIMIT: usize = 2 * 1024 * 1024;
const FRAME_LIMIT: usize = 3 * 1024 * 1024;
const TOTAL_LIMIT: usize = 48 * 1024 * 1024;

pub(super) struct Http {
    pub port: u16,
    pub(super) owner: Option<portable::Owner>,
    runtime: Runtime,
}

impl Http {
    pub(super) fn new(port: u16, owner: Option<portable::Owner>) -> Result<Self> {
        ensure!(port >= 1024, INVALID);
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .context(UNREACHABLE)?;
        Ok(Self {
            port,
            owner,
            runtime,
        })
    }

    fn address(&self) -> SocketAddrV4 {
        SocketAddrV4::new(Ipv4Addr::LOCALHOST, self.port)
    }

    // One socket for one request. A standalone server is expressly selected
    // by the user. For an EDEN-managed server we also bind every operation,
    // including targeted cancellation and PNG reads, to the child process.
    fn body(
        &self,
        route: &str,
        data: Option<&Value>,
        content: &str,
        limit: usize,
        job: Option<&Job>,
    ) -> Result<Vec<u8>> {
        ensure!(route.starts_with('/') && !route.starts_with("//"), INVALID);
        let budget = Duration::from_secs(if job.is_some() { 8 } else { 3 });
        let address = self.address();
        let check = || -> Result<()> {
            if let Some(job) = job {
                job.alive()?;
            }
            if let Some(owner) = &self.owner {
                owner.check()?;
            }
            Ok(())
        };
        check()?;
        self.runtime.block_on(async {
            let exchange = async {
                let stream = timeout(Duration::from_secs(2), TcpStream::connect(address))
                    .await
                    .context(UNREACHABLE)?
                    .context(UNREACHABLE)?
                    .into_std()
                    .context(UNREACHABLE)?;
                if let Some(owner) = &self.owner {
                    // Windows can publish the established row just after connect.
                    // Retry identity checks only on this same, still empty socket.
                    let until = Instant::now() + Duration::from_millis(250);
                    while let Err(error) = owner.verify(&stream) {
                        if Instant::now() >= until {
                            return Err(error);
                        }
                        check()?;
                        tokio::time::sleep(Duration::from_millis(20)).await;
                    }
                }
                let io = TokioIo::new(TcpStream::from_std(stream).context(UNREACHABLE)?);
                let (mut client, connection) =
                    http1::handshake::<_, Body>(io).await.context(UNREACHABLE)?;
                // No detached worker after cancellation, timeout or a bad response.
                let mut driver = JoinSet::new();
                driver.spawn(connection);
                let mut request = Request::builder()
                    .method(if data.is_some() { "POST" } else { "GET" })
                    .uri(route)
                    .header("Host", address.to_string())
                    .header("Accept", content)
                    .header("Connection", "close");
                if data.is_some() {
                    request = request.header("Content-Type", "application/json");
                }
                let body = data
                    .map(serde_json::to_vec)
                    .transpose()
                    .context(INVALID)?
                    .unwrap_or_default();
                let request = request.body(Body::from(body)).context(INVALID)?;
                check()?;
                let wire = client.send_request(request).await.context(UNREACHABLE)?;
                let mut response = Response::from(wire.map(Body::wrap));
                ensure!(response.status() == reqwest::StatusCode::OK, BAD);
                let mut types = response
                    .headers()
                    .get_all(reqwest::header::CONTENT_TYPE)
                    .iter();
                let ty = types
                    .next()
                    .and_then(|x| x.to_str().ok())
                    .unwrap_or_default();
                ensure!(
                    types.next().is_none()
                        && ty
                            .split(';')
                            .next()
                            .is_some_and(|s| s.trim().eq_ignore_ascii_case(content))
                        && !response
                            .headers()
                            .contains_key(reqwest::header::CONTENT_ENCODING),
                    BAD
                );
                ensure!(
                    response.content_length().is_none_or(|n| n <= limit as u64),
                    TOO_BIG
                );
                let mut bytes = Vec::with_capacity(response.content_length().unwrap_or(0) as usize);
                while let Some(chunk) = response.chunk().await.context(UNREACHABLE)? {
                    if let Some(job) = job {
                        job.alive()?;
                    }
                    ensure!(chunk.len() <= limit - bytes.len(), TOO_BIG);
                    bytes.extend_from_slice(&chunk);
                }
                check()?;
                Ok(bytes)
            };
            // A service may stop responding before it sends its first byte.
            // Do not wait out the read timeout when the user has cancelled.
            // The targeted per-job cancellation call keeps its own budget.
            let stopped = async {
                if let Some(job) = job {
                    loop {
                        tokio::time::sleep(Duration::from_millis(100)).await;
                        if let Err(error) = job.alive() {
                            return Err(error);
                        }
                    }
                }
                std::future::pending().await
            };
            tokio::select! {
                result = timeout(budget, exchange) => result.context(UNREACHABLE)?,
                cancelled = stopped => cancelled,
            }
        })
    }

    fn json(&self, route: &str, data: Option<&Value>, job: Option<&Job>) -> Result<Value> {
        let bytes = self.body(route, data, "application/json", JSON_LIMIT, job)?;
        serde_json::from_slice(&bytes).map_err(|_| anyhow::anyhow!(BAD))
    }

    pub(super) fn get(&self, job: &Job, route: &str) -> Result<Value> {
        self.json(route, None, Some(job))
    }

    fn cancel(&self, job: &Job) -> bool {
        // Never fall back to /interrupt, /queue or a global clear.
        if job.revoked.load(SeqCst) {
            return false;
        }
        let route = format!("/api/jobs/{}/cancel", job.id);
        self.json(&route, Some(&json!({})), None)
            .is_ok_and(|v| v["cancelled"] == true)
    }
    fn wait(&self, job: &Job, pressure: &mut impl FnMut() -> Result<()>) -> Result<Value> {
        let route = format!("/history/{}", job.id);
        loop {
            job.alive()?;
            pressure()?;
            let history = self.get(job, &route)?;
            let entries = history.as_object().context(BAD)?;
            if !entries.is_empty() {
                ensure!(entries.len() == 1, BAD);
                return entries.get(&job.id).cloned().context(BAD);
            }
            for _ in 0..10 {
                job.alive()?;
                std::thread::sleep(Duration::from_millis(100));
            }
        }
    }
    pub(super) fn generate(
        &self,
        job: &Job,
        recipe: Recipe,
        opt: &Options,
        mut pressure: impl FnMut() -> Result<()>,
    ) -> Result<Frames> {
        let request = json!({"prompt_id":job.id,"client_id":uuid::Uuid::new_v4().to_string(),
            "prompt":recipe.graph(opt,&job.id)});
        job.progress("submit", 0, 0);
        job.alive()?;
        let issue = (|| -> Result<Value> {
            let response = self.json("/prompt", Some(&request), Some(job))?;
            ensure!(
                response["prompt_id"] == job.id
                    && response["number"].is_number()
                    && response["node_errors"]
                        .as_object()
                        .is_some_and(|v| v.is_empty()),
                BAD
            );
            job.progress("queue", 0, 0);
            self.wait(job, &mut pressure)
        })();
        let entry = match issue {
            Ok(raw) => raw,
            Err(e) => {
                // A failed POST may already have queued the work. Never retry.
                // A best-effort targeted cancel is covered by execution consent.
                if self.cancel(job) {
                    return Err(e);
                }
                bail!(UNCERTAIN)
            }
        };
        ensure!(
            entry["status"]["completed"] == true && entry["status"]["status_str"] == "success",
            "Generazione non riuscita. Controlla memoria e registro locale di ComfyUI"
        );
        let images = entry["outputs"]["9"]["images"].as_array().context(BAD)?;
        let count = opt.frames as usize;
        ensure!(images.len() == count, BAD);
        let mut total = 0usize;
        let mut pngs = Vec::with_capacity(count);
        for (i, image) in images.iter().enumerate() {
            let expected = format!("{}_{:05}_.png", recipes::prefix(&job.id), i + 1);
            ensure!(
                image["filename"] == expected
                    && image["type"] == "output"
                    && image["subfolder"] == "",
                BAD
            );
        }
        for i in 1..=count {
            job.progress("frames", (i - 1) as u64, count as u64);
            job.alive()?;
            pressure()?;
            let route = format!(
                "/view?filename={}_{:05}_.png&type=output&subfolder=",
                recipes::prefix(&job.id),
                i
            );
            let bytes = self.body(&route, None, "image/png", FRAME_LIMIT, Some(job))?;
            job.alive()?;
            let png = normalize(&bytes, opt.width, opt.height)?;
            total += png.len();
            ensure!(total <= TOTAL_LIMIT, TOO_BIG);
            pngs.push(png);
        }
        job.progress("frames", count as u64, count as u64);
        Ok(Frames {
            width: opt.width,
            height: opt.height,
            pngs,
        })
    }
}

fn normalize(data: &[u8], w: u32, h: u32) -> Result<Vec<u8>> {
    use png::{BitDepth, ColorType, Compression, Decoder, Encoder, Limits};
    ensure!(
        data.len() <= FRAME_LIMIT && (1..=832).contains(&w) && (1..=832).contains(&h),
        OUTPUT
    );
    let mut dec = Decoder::new(Cursor::new(data));
    dec.set_limits(Limits {
        bytes: 8 * 1024 * 1024,
    });
    dec.set_ignore_text_chunk(true);
    dec.set_ignore_iccp_chunk(true);
    dec.ignore_checksums(false);
    let mut reader = dec.read_info().context(OUTPUT)?;
    let info = reader.info();
    ensure!(
        info.width == w
            && info.height == h
            && !info.interlaced
            && info.animation_control.is_none()
            && info.color_type == ColorType::Rgb
            && info.bit_depth == BitDepth::Eight,
        OUTPUT
    );
    let size = reader.output_buffer_size().context(OUTPUT)?;
    ensure!(size == w as usize * h as usize * 3, OUTPUT);
    let mut pixels = vec![0u8; size];
    reader.next_frame(&mut pixels).context(OUTPUT)?;
    reader.finish().context(OUTPUT)?;
    // No original chunks, text, profiles or trailing bytes reach the webview,
    // a file export or the FFmpeg process.
    let mut result = Vec::new();
    let mut enc = Encoder::new(&mut result, w, h);
    enc.set_color(ColorType::Rgb);
    enc.set_depth(BitDepth::Eight);
    enc.set_compression(Compression::Fast);
    let mut writer = enc.write_header().context(OUTPUT)?;
    writer.write_image_data(&pixels).context(OUTPUT)?;
    writer.finish().context(OUTPUT)?;
    Ok(result)
}
