//! Validate the running server's core node contracts and the exact installed
//! model files. Paths reported by ComfyUI are only compared as strings. All
//! disk access starts at a folder granted explicitly by the native picker.
use super::*;
use recipes::Weight;
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::Read;
use std::os::windows::{fs::MetadataExt, io::AsRawHandle};
use std::path::{Path, PathBuf};

pub(super) const VERSION: &str = "0.50.0";
pub(super) const REQUIRED_FLAGS: [&str; 3] = [
    "--disable-all-custom-nodes",
    "--offline",
    "--disable-metadata",
];
const FLAGS: &str = "Avvia un’istanza locale dedicata con le opzioni indicate";
const NODES: &str = "Nodi ComfyUI incompatibili. Controlla la versione e le opzioni di avvio";
const WEIGHTS: &str = "Controlla la cartella models, i nomi, le dimensioni e le copie duplicate";
const HASH: &str = "File safetensors diverso dalla revisione richiesta";
const CHANGED: &str = "La configurazione è cambiata. Ripeti la verifica";

fn flags(stats: &Value, port: u16) -> Result<()> {
    ensure!(
        stats["system"]["comfyui_version"] == VERSION,
        "È richiesta la versione di ComfyUI indicata"
    );
    let argv = stats["system"]["argv"].as_array().context(FLAGS)?;
    ensure!((4..=36).contains(&argv.len()) && argv[0].is_string(), FLAGS);
    for mandatory in REQUIRED_FLAGS {
        ensure!(argv.iter().skip(1).any(|a| a == mandatory), FLAGS);
    }
    let mut args = argv.iter().skip(1);
    let mut bound = None;
    while let Some(arg) = args.next() {
        match arg.as_str().context(FLAGS)? {
            "--disable-all-custom-nodes"
            | "--offline"
            | "--disable-metadata"
            | "--disable-auto-launch"
            | "--windows-standalone-build"
            | "--disable-assets"
            | "--cpu"
            | "--lowvram"
            | "--highvram"
            | "--disable-mmap"
            | "--disable-smart-memory" => (),
            "--listen" => ensure!(args.next().is_some_and(|x| x == "127.0.0.1"), FLAGS),
            "--port" => {
                ensure!(bound.is_none(), FLAGS);
                bound = Some(
                    args.next()
                        .and_then(Value::as_str)
                        .and_then(|s| s.parse::<u16>().ok())
                        .context(FLAGS)?,
                );
            }
            _ => bail!(FLAGS),
        }
    }
    ensure!(bound.unwrap_or(8188) == port, FLAGS);
    Ok(())
}

pub(super) struct Installation {
    root: PathBuf,
    // These are read-only with FILE_SHARE_READ. The verified files cannot be
    // replaced or opened for writing during the subsequent queue operation.
    files: Vec<File>,
    pub summary: Value,
}

fn file_id(file: &File) -> Result<(u32, u32, u32)> {
    use windows_sys::Win32::Storage::FileSystem::{
        BY_HANDLE_FILE_INFORMATION, GetFileInformationByHandle,
    };
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: the File owns the live handle for the duration of this call
    // and the system writes to a fully initialized output struct.
    ensure!(
        unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } != 0,
        CHANGED
    );
    Ok((
        info.dwVolumeSerialNumber,
        info.nFileIndexHigh,
        info.nFileIndexLow,
    ))
}

fn weigh(root: &Path, weight: &Weight, count: impl FnMut(u64) -> Result<()>) -> Result<File> {
    ensure!(
        weight.name.ends_with(".safetensors") && !weight.name.contains(['/', '\\', ':']),
        WEIGHTS
    );
    let path = root.join(weight.folder).join(weight.name);
    let mut f =
        crate::media::generated::locked_model(&path).map_err(|_| anyhow::anyhow!(WEIGHTS))?;
    let size = f.metadata().context(WEIGHTS)?.len();
    ensure!(size == weight.bytes && size > 10, WEIGHTS);
    verify(&mut f, size, weight.sha256, count)?;
    Ok(f)
}

fn verify(
    input: &mut impl Read,
    size: u64,
    digest: &str,
    mut count: impl FnMut(u64) -> Result<()>,
) -> Result<()> {
    ensure!(size > 10, WEIGHTS);
    let mut sha = Sha256::new();
    let mut buf = vec![0u8; 1024 * 1024];
    let mut read = 0u64;
    while read < size {
        let n = (size - read).min(buf.len() as u64) as usize;
        input.read_exact(&mut buf[..n]).context(WEIGHTS)?;
        if read == 0 {
            let header = u64::from_le_bytes(buf[..8].try_into().context(HASH)?);
            ensure!(
                (2..=16_777_216).contains(&header) && header + 8 <= size && buf[8] == b'{',
                HASH
            );
        }
        sha.update(&buf[..n]);
        read += n as u64;
        count(read)?;
    }
    // A name, header, size or architecture guess is never sufficient.
    ensure!(format!("{:x}", sha.finalize()) == digest, HASH);
    Ok(())
}

fn same_path(reported: &Value, expected: &Path) -> bool {
    let (Some(a), Some(b)) = (reported.as_str(), expected.to_str()) else {
        return false;
    };
    let strip = |s: &str| {
        s.replace('/', "\\")
            .trim_end_matches('\\')
            .trim_start_matches(r"\\?\")
            .to_string()
    };
    strip(a).eq_ignore_ascii_case(&strip(b))
}

fn inventory(root: &Path, weight: &Weight, folders: &Value, entries: &Value) -> Result<()> {
    let kind = folders
        .as_array()
        .context(WEIGHTS)?
        .iter()
        .find(|f| f["name"] == weight.folder)
        .context(WEIGHTS)?;
    let mut matches = entries
        .as_array()
        .context(WEIGHTS)?
        .iter()
        .filter(|e| string(e, "name").eq_ignore_ascii_case(weight.name));
    let entry = matches.next().context(WEIGHTS)?;
    ensure!(
        matches.next().is_none() && entry["name"] == weight.name && entry["size"] == weight.bytes,
        WEIGHTS
    );
    let index = entry["pathIndex"].as_u64().context(WEIGHTS)? as usize;
    let paths = kind["folders"].as_array().context(WEIGHTS)?;
    ensure!(
        paths
            .get(index)
            .is_some_and(|p| same_path(p, &root.join(weight.folder))),
        WEIGHTS
    );
    if index == 0 {
        return Ok(());
    }
    // The standard installation searches models/unet before diffusion_models.
    // Reject shadowing, extra paths and reparse points, even if a cached model
    // inventory omits a same-named file in this older location.
    let first = root.join("unet");
    ensure!(
        index == 1 && weight.folder == "diffusion_models" && same_path(&paths[0], &first),
        WEIGHTS
    );
    match first.symlink_metadata() {
        Ok(meta) => {
            ensure!(
                meta.is_dir() && meta.file_attributes() & 0x400 == 0,
                WEIGHTS
            );
            ensure!(
                !first.join(weight.name).try_exists().context(WEIGHTS)?,
                WEIGHTS
            );
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
        _ => bail!(WEIGHTS),
    }
    Ok(())
}

fn outputs(name: &str) -> Result<&'static [&'static str]> {
    Ok(match name {
        "CheckpointLoaderSimple" => &["MODEL", "CLIP", "VAE"],
        "UNETLoader" | "ModelSamplingSD3" => &["MODEL"],
        "CLIPLoader" => &["CLIP"],
        "VAELoader" => &["VAE"],
        "CLIPTextEncode" => &["CONDITIONING"],
        "EmptyLatentImage" | "EmptyHunyuanLatentVideo" | "KSampler" => &["LATENT"],
        "VAEDecode" | "SaveImage" => &["IMAGE"],
        _ => bail!(NODES),
    })
}

fn validate_node(graph: &Value, node: &Value, details: &Value) -> Result<()> {
    let name = string(node, "class_type");
    let expected_module = match name {
        "ModelSamplingSD3" => "comfy_extras.nodes_model_advanced",
        "EmptyHunyuanLatentVideo" => "comfy_extras.nodes_hunyuan",
        _ => "nodes",
    };
    let schema = &details[name];
    ensure!(
        schema["name"] == name
            && schema["python_module"] == expected_module
            && schema["api_node"] != true
            && schema["deprecated"] != true
            && schema["output_node"] == (name == "SaveImage")
            && schema["output"] == json!(outputs(name)?),
        NODES
    );
    let needed = schema["input"]["required"].as_object().context(NODES)?;
    let inputs = node["inputs"].as_object().context(NODES)?;
    ensure!(inputs.len() == needed.len(), NODES);
    for (field, v) in inputs {
        let spec = needed.get(field).context(NODES)?;
        let ty = &spec[0];
        let opts = &spec[1];
        match field.as_str() {
            "text" | "filename_prefix" => ensure!(ty == "STRING" && v.is_string(), NODES),
            "ckpt_name" | "unet_name" | "weight_dtype" | "clip_name" | "type" | "vae_name"
            | "scheduler" | "sampler_name" => {
                let choices = if ty == "COMBO" { &opts["options"] } else { ty };
                ensure!(
                    v.is_string() && choices.as_array().is_some_and(|list| list.contains(v)),
                    NODES
                );
            }
            "width" | "height" | "batch_size" | "length" | "seed" | "steps" | "cfg" | "denoise"
            | "shift" => {
                let is_int = !matches!(field.as_str(), "cfg" | "denoise" | "shift");
                let n = v.as_f64().context(NODES)?;
                let low = opts["min"].as_f64().context(NODES)?;
                let high = opts["max"].as_f64().context(NODES)?;
                ensure!(
                    ty == if is_int { "INT" } else { "FLOAT" } && low <= n && n <= high,
                    NODES
                );
                if is_int && let Some(step) = opts["step"].as_f64() {
                    ensure!(step > 0.0 && (n - low) % step == 0.0, NODES);
                }
            }
            _ => {
                let source = string(&graph[v[0].as_str().context(NODES)?], "class_type");
                let output = outputs(source)?
                    .get(v[1].as_u64().context(NODES)? as usize)
                    .context(NODES)?;
                ensure!(ty == *output, NODES);
            }
        }
    }
    Ok(())
}

fn check_api(api: &Http, job: &Job, recipe: Recipe, opt: &Options, root: &Path) -> Result<Value> {
    let stats = api.get(job, "/system_stats")?;
    flags(&stats, api.port)?;
    let graph = recipe.graph(opt, &job.id);
    let mut seen = std::collections::BTreeSet::new();
    for node in graph.as_object().context(NODES)?.values() {
        let name = string(node, "class_type");
        if !seen.insert(name) {
            continue;
        }
        let schema = api.get(job, &format!("/object_info/{name}"))?;
        validate_node(&graph, node, &schema)?;
    }
    let folders = api.get(job, "/experiment/models")?;
    for weight in recipe.weights() {
        let entries = api.get(job, &format!("/experiment/models/{}", weight.folder))?;
        inventory(root, weight, &folders, &entries)?;
    }
    let device = stats["devices"]
        .as_array()
        .and_then(|a| a.first())
        .context(NODES)?;
    let device_type = device["type"]
        .as_str()
        .filter(|kind| !kind.trim().is_empty())
        .context(NODES)?;
    Ok(
        json!({"version":VERSION,"nodes":seen.len(),"free":device["vram_free"].as_u64(),
        "total":device["vram_total"].as_u64(),"ram":stats["system"]["ram_free"].as_u64(),
        "cpu":device_type.eq_ignore_ascii_case("cpu")}),
    )
}

// Bind the second approval to the CPU/GPU mode shown in the review. Free
// memory is a snapshot and can change between inspection and submission.
fn same_configuration(reviewed: &Value, current: &Value) -> bool {
    reviewed["version"] == VERSION
        && current["version"] == reviewed["version"]
        && reviewed["nodes"].is_u64()
        && current["nodes"] == reviewed["nodes"]
        && reviewed["cpu"].is_boolean()
        && current["cpu"] == reviewed["cpu"]
}

impl Installation {
    #[cfg(test)]
    pub(super) fn fixture() -> Self {
        Self {
            root: PathBuf::new(),
            files: Vec::new(),
            summary: json!({"version":VERSION}),
        }
    }

    #[cfg(test)]
    pub(super) fn locked_fixture(path: &Path) -> Result<Self> {
        let mut fixture = Self::fixture();
        fixture
            .files
            .push(crate::media::generated::locked_model(path)?);
        Ok(fixture)
    }

    pub(super) fn inspect(api: &Http, job: &Job, recipe: Recipe, root: PathBuf) -> Result<Self> {
        // Avoid hashing several GiB when the service is absent or incompatible.
        // No prompt, path or model data is included in this initial GET.
        job.progress("inspect", 0, 0);
        flags(&api.get(job, "/system_stats")?, api.port)?;
        let weights = recipe.weights();
        let total = weights.iter().map(|w| w.bytes).sum::<u64>();
        let mut files = Vec::new();
        let mut done = 0;
        for w in weights {
            job.alive()?;
            if let Some(owner) = &api.owner {
                owner.not_revoked()?;
            }
            job.progress("hash", done, total);
            let f = weigh(&root, w, |n| {
                job.alive()?;
                if let Some(owner) = &api.owner {
                    owner.not_revoked()?;
                }
                job.progress("hash", done + n, total);
                Ok(())
            })?;
            files.push(f);
            done += w.bytes;
        }
        job.progress("inspect", 0, 0);
        let summary = check_api(api, job, recipe, &recipe.sample(), &root)?;
        Ok(Self {
            root,
            files,
            summary,
        })
    }
    pub(super) fn ready(&self, api: &Http, job: &Job, recipe: Recipe, opt: &Options) -> Result<()> {
        job.progress("inspect", 0, 0);
        let updated = check_api(api, job, recipe, opt, &self.root)?;
        ensure!(same_configuration(&self.summary, &updated), CHANGED);
        let queue = api.get(job, "/prompt")?;
        ensure!(
            queue["exec_info"]["queue_remaining"] == 0,
            "Coda ComfyUI occupata. Attendi e riprova"
        );
        // Verify that each path still names its original locked file. The
        // native path helper also rechecks every parent for reparse points.
        ensure!(self.files.len() == recipe.weights().len(), CHANGED);
        for (verified, weight) in self.files.iter().zip(recipe.weights()) {
            job.alive()?;
            let path = self.root.join(weight.folder).join(weight.name);
            let current = crate::media::generated::locked_model(&path).context(CHANGED)?;
            ensure!(file_id(&current)? == file_id(verified)?, CHANGED);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_change_of_compute_mode_requires_another_review() {
        let before = json!({"version": VERSION, "nodes": 7, "cpu": true, "ram": 1234});
        let mut after = before.clone();
        after["ram"] = json!(1230);
        assert!(same_configuration(&before, &after));
        for (field, value) in [
            ("cpu", json!(false)),
            ("cpu", Value::Null),
            ("nodes", json!(8)),
            ("version", json!("other")),
        ] {
            let mut changed = after.clone();
            changed[field] = value;
            assert!(!same_configuration(&before, &changed));
            assert!(!same_configuration(&changed, &before));
        }
    }

    #[test]
    fn safe_flags_and_port_must_describe_the_same_service() {
        let valid = json!({"system":{"comfyui_version":VERSION,
            "argv":["main.py","--disable-all-custom-nodes","--offline","--disable-metadata",
                "--listen","127.0.0.1","--port","8189"]}});
        assert!(flags(&valid, 8189).is_ok());
        assert!(flags(&valid, 8188).is_err());
        for (index, bad) in [
            (1usize, "--cpu"),
            (2, "--cpu"),
            (3, "--cpu"),
            (5, "0.0.0.0"),
            (5, "localhost"),
        ] {
            let mut stats = valid.clone();
            stats["system"]["argv"][index] = json!(bad);
            assert!(flags(&stats, 8189).is_err());
        }
        let mut stats = valid;
        stats["system"]["argv"]
            .as_array_mut()
            .unwrap()
            .push(json!("--whitelist-custom-nodes"));
        assert!(flags(&stats, 8189).is_err());
    }

    #[test]
    fn node_contract_requires_core_module_and_real_input_types() {
        let graph = Recipe::Image.graph(&Recipe::Image.sample(), "test");
        let node = &graph["9"];
        let valid = json!({"SaveImage":{
            "name":"SaveImage", "python_module":"nodes", "output_node":true,
            "output":["IMAGE"], "input":{"required":{
                "filename_prefix":["STRING",{}], "images":["IMAGE"]
            }}
        }});
        assert!(validate_node(&graph, node, &valid).is_ok());
        for (field, bad) in [
            ("python_module", json!("custom_nodes.test")),
            ("api_node", json!(true)),
            ("output_node", json!(false)),
            ("output", json!(["VIDEO"])),
        ] {
            let mut schema = valid.clone();
            schema["SaveImage"][field] = bad;
            assert!(validate_node(&graph, node, &schema).is_err());
        }
        let mut schema = valid;
        schema["SaveImage"]["input"]["required"]["images"] = json!(["LATENT"]);
        assert!(validate_node(&graph, node, &schema).is_err());
    }

    #[test]
    fn hash_cannot_be_substituted_by_a_matching_header_and_size() {
        let mut bytes = 2u64.to_le_bytes().to_vec();
        bytes.extend_from_slice(b"{}a");
        // Compute one fixture digest entirely in memory. The model allowlist
        // itself is static, and no user-controlled digest enters production.
        let digest = format!("{:x}", Sha256::digest(&bytes));
        let size = bytes.len() as u64;
        assert!(verify(&mut bytes.as_slice(), size, &digest, |_| Ok(())).is_ok());
        assert!(verify(&mut bytes.as_slice(), size, &digest, |_| bail!("cancel")).is_err());
        bytes[10] ^= 1;
        assert!(verify(&mut bytes.as_slice(), size, &digest, |_| Ok(())).is_err());
    }

    #[test]
    fn ambiguous_inventory_and_alternate_roots_are_refused() {
        let root = Path::new("C:/models");
        let weight = &Recipe::Image.weights()[0];
        let folders = json!([{"name":"checkpoints","folders":["C:/models/checkpoints"]}]);
        let item = json!({"name":weight.name,"size":weight.bytes,"pathIndex":0});
        assert!(inventory(root, weight, &folders, &json!([item])).is_ok());
        assert!(inventory(root, weight, &folders, &json!([item, item])).is_err());
        assert!(inventory(Path::new("C:/other"), weight, &folders, &json!([item])).is_err());
        assert!(inventory(root, weight, &folders, &json!([])).is_err());
    }
}
