//! Public metadata only. Download commands resolve an opaque ticket issued here.
//! The caller cannot supply a URL, a path, executable code or its own checksum.
use crate::{
    Service,
    models::{client, digest_id},
    util::*,
};
use anyhow::{Context, Result, bail, ensure};
use reqwest::{Url, blocking::RequestBuilder};
use rusqlite::OptionalExtension;
use serde_json::{Value, json};
use std::io::Read;
use std::path::PathBuf;
use std::sync::atomic::Ordering::SeqCst;
use std::time::Duration;

fn repo_id(name: &str) -> bool {
    name.len() <= 191
        && name.split('/').count() == 2
        && name.split('/').all(|s| {
            !s.is_empty()
                && s.len() <= 96
                && !s.starts_with(['.', '-'])
                && !s.ends_with(['.', '-'])
                && !s.contains("..")
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        })
}
fn revision(s: &str) -> bool {
    matches!(s.len(), 40 | 64) && s.bytes().all(|b| b.is_ascii_hexdigit())
}
fn safe_name(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 185
        && s.split('/').all(|part| {
            let first = part
                .split('.')
                .next()
                .unwrap_or("")
                .trim()
                .to_ascii_uppercase();
            let special = matches!(first.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CLOCK$")
                || ["LPT", "COM"].iter().any(|k| {
                    first
                        .strip_prefix(k)
                        .is_some_and(|x| x.len() == 1 && x.as_bytes()[0].is_ascii_digit())
                });
            !special
                && !first.is_empty()
                && !part.starts_with(['.', ' '])
                && !part.ends_with(['.', ' '])
                && part
                    .chars()
                    .all(|c| c.is_alphanumeric() || "_-. +()[]".contains(c))
        })
}
fn extension(name: &str) -> Option<&'static str> {
    match name.rsplit_once('.')?.1.to_ascii_lowercase().as_str() {
        "gguf" => Some("GGUF"),
        "basalt" => Some("Basalt"),
        "strata" => Some("Strata"),
        "safetensors" => Some("Safetensors"),
        "onnx" => Some("ONNX"),
        "tflite" => Some("TFLite"),
        _ => None,
    }
}
fn tags(repo: &Value) -> Vec<&str> {
    repo["tags"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .filter(|s| s.len() <= 200)
        .collect()
}
fn public(repo: &Value) -> bool {
    if repo["private"] != false || repo["gated"] != false || repo["disabled"] == true {
        return false;
    }
    let labels = format!("{} {}", string(repo, "id"), tags(repo).join(" ")).to_ascii_lowercase();
    ![
        "not-for-all-audiences",
        "nsfw",
        "18+",
        "adult-only",
        "age-restricted",
        "pornographic",
        "pornography",
        "explicit-adult",
    ]
    .iter()
    .any(|k| labels.contains(k))
}
fn license(repo: &Value) -> String {
    let l = tags(repo)
        .into_iter()
        .find_map(|s| s.strip_prefix("license:"))
        .or_else(|| repo["cardData"]["license"].as_str())
        .unwrap_or_default();
    cut(l, 70)
}
fn variant_labels(repo: &Value) -> Vec<&'static str> {
    // Match declared labels, not author handles, parent models or substrings
    // such as "unbounded". These are search hints, never a capability check.
    const LABELS: [&str; 5] = [
        "Abliterated",
        "Uncensored",
        "Unrestricted",
        "Unfiltered",
        "Unbound",
    ];
    let name = string(repo, "id").rsplit('/').next().unwrap_or_default();
    let mut found = [false; LABELS.len()];
    let plain_tags = tags(repo)
        .into_iter()
        .filter(|s| !s.contains([':', '/', '\\']));
    for source in std::iter::once(name).chain(plain_tags) {
        let mut negated = false;
        for word in source
            .split(|c: char| !c.is_ascii_alphanumeric())
            .filter(|s| !s.is_empty())
        {
            if let Some(i) = LABELS
                .iter()
                .position(|label| word.eq_ignore_ascii_case(label))
            {
                found[i] |= !negated;
            }
            negated = ["not", "no", "non", "de", "anti", "without"]
                .iter()
                .any(|v| word.eq_ignore_ascii_case(v));
        }
    }
    LABELS
        .into_iter()
        .zip(found)
        .filter_map(|(label, present)| present.then_some(label))
        .collect()
}
fn quant(name: &str) -> String {
    use std::sync::OnceLock;
    static QUANT: OnceLock<regex::Regex> = OnceLock::new();
    let re=QUANT.get_or_init(||regex::Regex::new(r"(?i)(?:^|[ ./_-])((?:[IT]?Q[0-9](?:_[0-9A-Z]{1,4}){0,3})|(?:B?FP?(?:8|16|32))|NVFP4|MXFP[48]|GPTQ|AWQ|INT[48]|compact|balanced)(?:$|[ ._-])").unwrap());
    re.captures(name)
        .map(|c| c[1].to_uppercase())
        .unwrap_or_default()
}
fn standalone_gguf(file: &str) -> bool {
    let path = file.to_ascii_lowercase();
    extension(file) == Some("GGUF")
        && ![
            "-of-",
            "mmproj",
            "projector",
            "adapter_model",
            "lora-",
            "-lora.",
        ]
        .iter()
        .any(|s| path.contains(s))
}
fn metadata(req: RequestBuilder) -> Result<(Value, Option<String>)> {
    let res = req
        .timeout(Duration::from_secs(30))
        .send()
        .context("Catalogo non raggiungibile. Verifica la connessione")?;
    match res.status().as_u16() {
        200 => (),
        401 | 403 => {
            bail!("Accesso limitato. Sono disponibili soltanto repository pubblici aperti")
        }
        404 => bail!("Modello non disponibile. Ripeti la ricerca"),
        429 => bail!("Limite di Hugging Face raggiunto. Riprova più tardi"),
        n => bail!("Hugging Face ha restituito HTTP {n}. Riprova più tardi"),
    }
    let cursor = res
        .headers()
        .get("link")
        .and_then(|v| v.to_str().ok())
        .and_then(|links| {
            let s = links
                .split(',')
                .find(|s| s.contains("rel=\"next\"") || s.contains("rel=next"))?
                .trim()
                .strip_prefix('<')?
                .split('>')
                .next()?;
            let url = Url::parse(s).ok()?;
            url.query_pairs()
                .find(|(k, v)| k == "cursor" && v.len() <= 4096)
                .map(|(_, v)| v.into_owned())
        });
    let mut bytes = Vec::new();
    res.take(16_000_001).read_to_end(&mut bytes)?;
    ensure!(
        bytes.len() <= 16_000_000,
        "Troppi dati. Restringi i filtri di ricerca"
    );
    Ok((
        serde_json::from_slice(&bytes).context("Metadati del catalogo illeggibili")?,
        cursor,
    ))
}
fn describe(repo: &Value, filter: &str, variant: &str) -> Option<Value> {
    let name = string(repo, "id");
    if !public(repo) || !repo_id(name) || !revision(string(repo, "sha")) {
        return None;
    }
    let variants = variant_labels(repo);
    if !variant.is_empty() && !variants.iter().any(|v| v.eq_ignore_ascii_case(variant)) {
        return None;
    }
    let files = repo["siblings"].as_array()?;
    let mut formats = vec![];
    let mut quants = Vec::new();
    let mut count = 0usize;
    for f in files {
        let file = string(f, "rfilename");
        if let Some(ext) = extension(file) {
            if !formats.contains(&ext) {
                formats.push(ext);
            }
            if !filter.is_empty() && !ext.eq_ignore_ascii_case(filter) {
                continue;
            }
            count += 1;
            let q = quant(file);
            if !q.is_empty() && !quants.contains(&q) && quants.len() < 60 {
                quants.push(q)
            }
        }
    }
    if count == 0 {
        return None;
    }
    Some(
        json!({"name":name,"downloads":repo["downloads"],"likes":repo["likes"],"kind":repo["pipeline_tag"],"revision":repo["sha"],"updated":repo["lastModified"],"license":license(repo),"tags":tags(repo).into_iter().take(80).collect::<Vec<_>>(),"formats":formats,"variants":variants,"quants":quants,"count":count}),
    )
}
fn build_files(repo: &Value) -> Result<Vec<Value>> {
    ensure!(
        public(repo) && repo_id(string(repo, "id")) && revision(string(repo, "sha")),
        "Sorgente privata, limitata o non verificabile"
    );
    let license = license(repo);
    let status = &repo["securityRepoStatus"];
    let flagged = status["filesWithIssues"]
        .as_array()
        .is_some_and(|x| !x.is_empty());
    let mut candidates = Vec::new();
    let repo_context = repo["gguf"]["context_length"]
        .as_u64()
        .or_else(|| repo["config"]["max_position_embeddings"].as_u64())
        .filter(|v| (1..=u64::from(u32::MAX)).contains(v));
    for row in repo["siblings"]
        .as_array()
        .context("Elenco dei file assente")?
    {
        let file = string(row, "rfilename");
        let Some(ext) = extension(file) else { continue };
        let sha = string(&row["lfs"], "sha256").to_ascii_lowercase();
        let size = row["size"].as_u64().unwrap_or_default();
        let blocked = if flagged {
            "Repository con segnalazioni di sicurezza"
        } else if !safe_name(file) {
            "Nome non valido su Windows"
        } else if license.is_empty() {
            "Licenza non indicata alla fonte"
        } else if digest_id(&sha).is_err() {
            "Manca il digest SHA-256 del file"
        } else if size == 0 || size > 2_000_000_000_000 || row["lfs"]["size"] != size {
            "Dimensioni non verificabili"
        } else {
            ""
        };
        let native = standalone_gguf(file);
        let context = if native { repo_context } else { None };
        let q = quant(file);
        let label = cut(
            file.rsplit('/')
                .next()
                .unwrap_or(file)
                .rsplit_once('.')
                .map(|x| x.0)
                .unwrap_or(file),
            110,
        );
        let memory = if native {
            format!(
                "Circa {:.1}–{:.1} GiB a 4K, stima indicativa",
                size as f64 / 1073741824. + 0.5,
                size as f64 / 1073741824. * 1.25 + 1.5
            )
        } else {
            "Dipende dal motore esterno".into()
        };
        let mut item = json!({"id":sha,"name":label,"repo":repo["id"],"revision":repo["sha"],"file":file,"license":license,"bytes":size,"format":if q.is_empty(){ext}else{&q},"container":ext,"quant":q,"context":context,"ram":memory,"external":!native,"blocked":blocked,"verified":false,"origin":"hf","scanned":status["scansDone"]==true});
        if blocked.is_empty() {
            item["ticket"] = json!(new_id());
        }
        candidates.push(item);
        ensure!(
            candidates.len() <= 4000,
            "Repository troppo esteso per il catalogo locale"
        );
    }
    Ok(candidates)
}
pub fn validate_item(v: &Value) -> Result<()> {
    let file = string(v, "file");
    let name = string(v, "repo");
    ensure!(
        v["origin"] == "hf"
            && repo_id(name)
            && revision(string(v, "revision"))
            && safe_name(file)
            && extension(file).is_some_and(|x| v["container"] == x)
            && v["component"].is_null(),
        "Metadati del file non validi"
    );
    digest_id(string(v, "id"))?;
    ensure!(
        !string(v, "license").is_empty()
            && v["blocked"] == ""
            && v["external"] == !standalone_gguf(file)
            && v["bytes"]
                .as_u64()
                .is_some_and(|n| (1..=2_000_000_000_000).contains(&n)),
        "File non idoneo. Ripeti la ricerca"
    );
    Ok(())
}
pub fn file_url(item: &Value) -> Result<String> {
    let mut url = Url::parse("https://huggingface.co/")?;
    let mut path = url
        .path_segments_mut()
        .map_err(|_| anyhow::anyhow!("Origine non valida"))?;
    path.pop_if_empty();
    path.extend(string(item, "repo").split('/'))
        .push("resolve")
        .push(string(item, "revision"))
        .extend(string(item, "file").split('/'));
    drop(path);
    Ok(url.to_string())
}
impl Service {
    pub fn hub(&self, method: &str, a: &Value) -> Result<Value> {
        ensure!(
            a["consent"] == true && !self.offline.load(SeqCst) && !self.emergency.load(SeqCst),
            "La ricerca online è sospesa. Controlla Solo locale e l’arresto globale"
        );
        let c = client(false)?;
        if method == "hub.search" {
            let query = string(a, "query").trim();
            let author = string(a, "author").trim();
            let variant = string(a, "variant");
            let language = string(a, "language");
            ensure!(
                language.is_empty()
                    || ((2..=3).contains(&language.len())
                        && language.bytes().all(|c| c.is_ascii_lowercase())),
                "Codice lingua non valido"
            );
            let format = string(a, "format");
            let cursor = string(a, "cursor");
            let sort = match string(a, "sort") {
                "recent" => "lastModified",
                "likes" => "likes",
                _ => "downloads",
            };
            ensure!(
                query.len() <= 160
                    && author.len() <= 100
                    && cursor.len() <= 4096
                    && !query.chars().any(char::is_control),
                "Ricerca troppo lunga o non valida"
            );
            ensure!(
                matches!(
                    format,
                    "" | "gguf" | "basalt" | "strata" | "safetensors" | "onnx" | "tflite"
                ) && matches!(
                    variant,
                    "" | "abliterated" | "uncensored" | "unrestricted" | "unfiltered" | "unbound"
                ),
                "Filtro non valido"
            );
            let term = if variant.is_empty() || query.to_ascii_lowercase().contains(variant) {
                query.to_owned()
            } else {
                format!("{query} {variant}").trim().to_string()
            };
            let filter = [format, language]
                .into_iter()
                .filter(|x| !x.is_empty())
                .collect::<Vec<_>>()
                .join(",");
            let mut params = vec![
                ("limit", "40"),
                ("full", "true"),
                ("gated", "false"),
                ("sort", sort),
                ("direction", "-1"),
            ];
            for (key, value) in [
                ("search", term.as_str()),
                ("author", author),
                ("filter", filter.as_str()),
                ("cursor", cursor),
            ] {
                if !value.is_empty() {
                    params.push((key, value))
                }
            }
            let (page, next) = metadata(c.get("https://huggingface.co/api/models").query(&params))?;
            ensure!(
                !self.offline.load(SeqCst) && !self.emergency.load(SeqCst),
                "Ricerca interrotta"
            );
            let items = page
                .as_array()
                .context("Risposta catalogo non valida")?
                .iter()
                .filter(|m| language.is_empty() || tags(m).contains(&language))
                .filter_map(|m| describe(m, format, variant))
                .collect::<Vec<_>>();
            return Ok(json!({"items":items,"cursor":next}));
        }
        let name = required(a, "repo", 191)?;
        let rev = required(a, "revision", 64)?;
        ensure!(
            repo_id(name) && revision(rev),
            "Identificatore di catalogo non valido"
        );
        let (repo, _) = metadata(
            c.get(format!("https://huggingface.co/api/models/{name}"))
                .query(&[("blobs", "true"), ("securityStatus", "true")]),
        )?;
        ensure!(
            repo["sha"] == rev && repo["id"] == name,
            "Il repository è stato aggiornato. Ripeti la ricerca"
        );
        let files = build_files(&repo)?;
        ensure!(
            !self.offline.load(SeqCst) && !self.emergency.load(SeqCst),
            "Ricerca interrotta"
        );
        let mut cache = self.hub_files.lock().unwrap();
        for item in &files {
            if item["ticket"].is_string() {
                cache.push_back(item.clone());
            }
        }
        while cache.len() > 5000 {
            cache.pop_front();
        }
        Ok(json!(files))
    }
    pub fn resolve_ticket(&self, id: &str, ticket: &str) -> Result<Value> {
        let mut item = self
            .hub_files
            .lock()
            .unwrap()
            .iter()
            .find(|x| x["ticket"] == ticket && x["id"] == id)
            .cloned()
            .context("Elenco scaduto. Riavvia la ricerca e scegli il file")?;
        validate_item(&item)?;
        item.as_object_mut().unwrap().remove("ticket");
        Ok(item)
    }
    pub fn saved_download(&self, mid: &str) -> Result<Value> {
        digest_id(mid)?;
        let raw: String = self
            .conn()?
            .query_row("SELECT meta FROM transfers WHERE id=?", [mid], |r| r.get(0))
            .optional()?
            .context("Download assente")?;
        let item = parse(&raw);
        ensure!(item["id"] == mid, "Download non coerente");
        if crate::generation::comfypack::reserved(mid) || item["component"] == "comfypack" {
            return crate::generation::comfypack::saved(&item);
        }
        if item["origin"] == "hf" {
            validate_item(&item)?;
            return Ok(item);
        }
        super::models::catalog_item(mid)
    }
    pub fn external_file(&self, item: &Value) -> Result<PathBuf> {
        validate_item(item)?;
        ensure!(
            item["external"] == true,
            "Richiesto file per motore esterno"
        );
        let key = hash(format!("{}@{}", string(item, "repo"), string(item, "revision")).as_bytes());
        let target = directory(&self.root, format!("Modelli/Pacchetti/{}", &key[..20]))?;
        let file = std::path::Path::new(string(item, "file"));
        let dir = if let Some(part) = file.parent().filter(|x| !x.as_os_str().is_empty()) {
            directory(&target, part)?
        } else {
            target
        };
        Ok(dir.join(file.file_name().context("Nome file mancante")?))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn repo() -> Value {
        json!({"id":"Author/Test-abliterated-Strata","private":false,"gated":false,"disabled":false,"tags":["gguf","strata","license:apache-2.0"],"sha":"1".repeat(40),
        "siblings":[{"rfilename":"sub/test-v3.strata","size":12,"lfs":{"sha256":"a".repeat(64),"size":12}},{"rfilename":"test.py","size":19}]})
    }
    #[test]
    fn hub_variant_filter_requires_evidence_on_the_returned_page() {
        let mut record = repo();
        assert!(describe(&record, "strata", "abliterated").is_some());
        assert!(describe(&record, "strata", "unrestricted").is_none());
        record["id"] = json!("Unrestricted/Unbounded-Not-Abliterated");
        record["tags"] = json!(["base_model:example/uncensored", "parent/unfiltered"]);
        assert!(variant_labels(&record).is_empty());
        assert!(describe(&record, "", "").is_some());
        assert!(describe(&record, "", "unrestricted").is_none());

        record["id"] = json!("Author/Test_UNFILTERED.v2-Unbound");
        record["tags"] = json!(["Abliterated", "UNCENSORED", "uncensored", "Unrestricted"]);
        let variants = [
            "Abliterated",
            "Uncensored",
            "Unrestricted",
            "Unfiltered",
            "Unbound",
        ];
        for v in variants {
            let item = describe(&record, "strata", &v.to_ascii_lowercase()).unwrap();
            assert_eq!(item["variants"], json!(variants));
            assert!(describe(&record, "gguf", &v.to_ascii_lowercase()).is_none());
        }
        record["gated"] = json!(true);
        assert!(describe(&record, "strata", "unbound").is_none());
    }

    #[test]
    fn hub_context_is_not_inherited_by_external_packages_or_auxiliary_files() -> Result<()> {
        let mut record = repo();
        record["gguf"] = json!({"context_length": 32768});
        record["config"] = json!({"max_position_embeddings": 4096});
        let names = [
            "test.Q4_K_M.gguf",
            "model.strata",
            "model.basalt",
            "mmproj.gguf",
            "part-00001-of-00002.gguf",
            "model.safetensors",
            "graph.onnx",
        ];
        record["siblings"] = json!(
            names
                .iter()
                .map(|name| json!({
                    "rfilename":name, "size":12, "lfs":{"sha256":"a".repeat(64),"size":12}
                }))
                .collect::<Vec<_>>()
        );
        let files = build_files(&record)?;
        assert_eq!(files.len(), names.len());
        assert_eq!(files[0]["context"], 32768);
        assert_eq!(files[0]["external"], false);
        for f in &files[1..] {
            assert_eq!(f["external"], true);
            assert!(f["context"].is_null());
            validate_item(f)?;
        }
        record["gguf"] = Value::Null;
        let fallback = build_files(&record)?;
        assert_eq!(fallback[0]["context"], 4096);
        assert!(fallback[1..].iter().all(|f| f["context"].is_null()));
        Ok(())
    }

    #[test]
    fn hub_accepts_only_data_and_checks_provenance() -> Result<()> {
        let r = repo();
        let data = describe(&r, "strata", "").unwrap();
        assert_eq!(data["variants"][0], "Abliterated");
        assert_eq!(
            variant_labels(
                &json!({"id":"example/demo","tags":["unbound","unfiltered","unrestricted"]})
            ),
            vec!["Unrestricted", "Unfiltered", "Unbound"]
        );
        assert_eq!(data["formats"], json!(["Strata"]));
        assert!(describe(&r, "gguf", "").is_none());
        let files = build_files(&r)?;
        assert_eq!(files.len(), 1);
        assert!(files[0]["external"] == true);
        validate_item(&files[0])?;
        assert_eq!(quant("one-7b-q4_k_m.gguf"), "Q4_K_M");
        assert!(standalone_gguf("one-7b-q4_k_m.gguf"));
        assert!(!standalone_gguf("test-00001-of-00002.gguf"));
        assert!(!standalone_gguf("mmproj.gguf"));
        for f in [
            "../bad.gguf",
            "safe/path.cmd",
            "a\\b.gguf",
            "CON.gguf",
            "x.gguf:ads",
            "bad/../../x.gguf",
            "A./x.gguf",
            "a.js",
            "c:/a.strata",
            "https://invalid/test.gguf",
        ] {
            let mut item = files[0].clone();
            item["file"] = json!(f);
            assert!(validate_item(&item).is_err());
        }
        let mut bad = r.clone();
        bad["gated"] = json!("auto");
        assert!(build_files(&bad).is_err());
        bad = r.clone();
        bad["tags"] = json!(["not-for-all-audiences"]);
        assert!(build_files(&bad).is_err());
        bad = r.clone();
        bad["securityRepoStatus"] = json!({"filesWithIssues":["test.py"]});
        assert!(build_files(&bad)?[0]["ticket"].is_null());
        bad = r;
        bad["siblings"][0]["lfs"] = Value::Null;
        assert!(build_files(&bad)?[0]["ticket"].is_null());
        Ok(())
    }
}
