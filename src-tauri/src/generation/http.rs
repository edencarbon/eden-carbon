//! Fixed, local-only ComfyUI transport. Neither callers nor response data can
//! provide a URL, a filename, a redirect destination or a cancellation ID.
use super::*;
use reqwest::{
    blocking::{Client, RequestBuilder},
    redirect::Policy,
};
use std::io::{Cursor, Read};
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
    client: Client,
    pub port: u16,
}
impl Http {
    pub(super) fn new(port: u16) -> Result<Self> {
        ensure!(port >= 1024, INVALID);
        let client = Client::builder()
            .no_proxy()
            .redirect(Policy::none())
            .http1_only()
            .no_gzip()
            .no_deflate()
            .no_brotli()
            .no_zstd()
            .retry(reqwest::retry::never())
            .connect_timeout(Duration::from_secs(2))
            .timeout(Duration::from_secs(8))
            .pool_max_idle_per_host(1)
            .build()
            .map_err(|_| anyhow::anyhow!(UNREACHABLE))?;
        Ok(Self { client, port })
    }
    fn url(&self, route: &str) -> String {
        format!("http://127.0.0.1:{}{}", self.port, route)
    }
    fn body(
        request: RequestBuilder,
        content: &str,
        limit: usize,
        job: Option<&Job>,
    ) -> Result<Vec<u8>> {
        let deadline = Instant::now() + Duration::from_secs(if job.is_some() { 8 } else { 3 });
        if let Some(job) = job {
            job.alive()?;
        }
        let response = request
            .header("Accept", content)
            .send()
            .map_err(|_| anyhow::anyhow!(UNREACHABLE))?;
        ensure!(response.status() == reqwest::StatusCode::OK, BAD);
        let ty = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|x| x.to_str().ok())
            .unwrap_or_default();
        ensure!(
            ty.split(';')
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
        let mut input = response.take(limit as u64 + 1);
        let mut buffer = [0u8; 16 * 1024];
        loop {
            if let Some(job) = job {
                job.alive()?;
            }
            ensure!(Instant::now() < deadline, UNREACHABLE);
            let n = input
                .read(&mut buffer)
                .map_err(|_| anyhow::anyhow!(UNREACHABLE))?;
            if n == 0 {
                break;
            }
            ensure!(bytes.len() + n <= limit, TOO_BIG);
            bytes.extend_from_slice(&buffer[..n]);
        }
        Ok(bytes)
    }
    fn json(request: RequestBuilder, job: Option<&Job>) -> Result<Value> {
        let bytes = Self::body(request, "application/json", JSON_LIMIT, job)?;
        serde_json::from_slice(&bytes).map_err(|_| anyhow::anyhow!(BAD))
    }
    pub(super) fn get(&self, job: &Job, route: &str) -> Result<Value> {
        job.alive()?;
        let data = Self::json(self.client.get(self.url(route)), Some(job))?;
        job.alive()?;
        Ok(data)
    }
    fn cancel(&self, job: &Job) -> bool {
        // This endpoint targets the exact server job, whether queued or
        // running. Do not fall back to /interrupt, /queue or a global clear.
        if job.revoked.load(SeqCst) {
            return false;
        }
        let url = self.url(&format!("/api/jobs/{}/cancel", job.id));
        Self::json(
            self.client
                .post(url)
                .timeout(Duration::from_secs(3))
                .json(&json!({})),
            None,
        )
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
            let response = Self::json(
                self.client.post(self.url("/prompt")).json(&request),
                Some(job),
            )?;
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
            let bytes = Self::body(
                self.client.get(self.url(&route)),
                "image/png",
                FRAME_LIMIT,
                Some(job),
            )?;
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
