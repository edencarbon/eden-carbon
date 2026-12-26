use super::*;
use std::collections::BTreeSet;

fn board_id<'a>(item: &'a Value, field: &str) -> Result<&'a str> {
    let s = required(item, field, 128)?;
    ensure!(
        s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"._:-".contains(&c))
            && !matches!(
                s,
                "prototype"
                    | "__proto__"
                    | "constructor"
                    | "toString"
                    | "valueOf"
                    | "hasOwnProperty"
                    | "toLocaleString"
                    | "propertyIsEnumerable"
                    | "isPrototypeOf"
                    | "__defineGetter__"
                    | "__defineSetter__"
                    | "__lookupGetter__"
                    | "__lookupSetter__"
            ),
        "ID Canvas"
    );
    Ok(s)
}
fn opt(a: &Value, b: &mut Value, key: &str, max: usize) -> Result<()> {
    if let Some(value) = a.get(key) {
        let v = value.as_str().context("Testo Canvas")?;
        ensure!(v.len() <= max && !v.contains('\0'), "Testo Canvas");
        b[key] = value.clone();
    }
    Ok(())
}
fn one(a: &Value, b: &mut Value, key: &str, values: &[&str]) -> Result<()> {
    if let Some(v) = a.get(key) {
        ensure!(
            values.contains(&v.as_str().context("Scelta Canvas")?),
            "Scelta Canvas"
        );
        b[key] = v.clone();
    }
    Ok(())
}
fn color(a: &Value, b: &mut Value) -> Result<()> {
    if a.get("color").is_some() {
        let c = string(a, "color");
        ensure!(
            matches!(c, "1" | "2" | "3" | "4" | "5" | "6")
                || c.len() == 7
                    && c.starts_with('#')
                    && c[1..].bytes().all(|v| v.is_ascii_hexdigit()),
            "Colore Canvas"
        );
        b["color"] = json!(c);
    }
    Ok(())
}
// Keep file paths and links inert. Only known JSON Canvas fields survive.
pub(super) fn canvas(data: &[u8], index: Option<(&Index, &str)>) -> Result<Value> {
    let obj: Value = serde_json::from_slice(data.strip_prefix(b"\xef\xbb\xbf").unwrap_or(data))?;
    let list = |field: &str| -> Result<&[Value]> {
        match obj.get(field) {
            None => Ok(&[]),
            Some(v) => Ok(v.as_array().context("Lista Canvas")?.as_slice()),
        }
    };
    let nodes = list("nodes")?;
    let edges = list("edges")?;
    ensure!(
        (obj.get("nodes").is_some() || obj.get("edges").is_some())
            && nodes.len() <= 350
            && edges.len() <= 1400,
        "Dimensione Canvas"
    );
    let mut ids = BTreeSet::new();
    let mut clean = vec![];
    for v in nodes {
        let id = board_id(v, "id")?;
        ensure!(ids.insert(id), "ID duplicato");
        let kind = string(v, "type");
        let mut n = json!({"id":id,"type":kind});
        for key in ["x", "y", "width", "height"] {
            let value = v[key].as_i64().context("Coordinate Canvas")?;
            ensure!(
                if matches!(key, "width" | "height") {
                    (1..=8000).contains(&value)
                } else {
                    (-1000000..=1000000).contains(&value)
                },
                "Coordinate Canvas"
            );
            n[key] = json!(value);
        }
        color(v, &mut n)?;
        match kind {
            "text" => {
                opt(v, &mut n, "text", 500000)?;
                ensure!(n["text"].is_string(), "Testo Canvas");
            }
            "group" => {
                opt(v, &mut n, "label", 4096)?;
                opt(v, &mut n, "background", 4096)?;
                one(v, &mut n, "backgroundStyle", &["cover", "ratio", "repeat"])?;
            }
            "link" => n["url"] = json!(required(v, "url", 8192)?),
            "file" => {
                let file = required(v, "file", 4096)?;
                let target = index
                    .and_then(|(i, origin)| i.resolve(origin, file))
                    .unwrap_or(file);
                n["file"] = json!(target);
                opt(v, &mut n, "subpath", 4096)?;
                ensure!(
                    string(v, "subpath").is_empty() || string(v, "subpath").starts_with('#'),
                    "Sezione Canvas"
                );
            }
            _ => bail!("Tipo Canvas"),
        }
        clean.push(n);
    }
    let mut links = vec![];
    let mut seen = BTreeSet::new();
    for v in edges {
        let id = board_id(v, "id")?;
        let source = board_id(v, "fromNode")?;
        let target = board_id(v, "toNode")?;
        ensure!(
            seen.insert(id) && ids.contains(source) && ids.contains(target),
            "Collegamento Canvas"
        );
        let mut e = json!({"id":id,"fromNode":source,"toNode":target});
        for k in ["fromSide", "toSide"] {
            one(v, &mut e, k, &["left", "right", "top", "bottom"])?
        }
        for k in ["fromEnd", "toEnd"] {
            one(v, &mut e, k, &["none", "arrow"])?
        }
        color(v, &mut e)?;
        opt(v, &mut e, "label", 4096)?;
        links.push(e);
    }
    let result = json!({"nodes":clean,"edges":links});
    ensure!(result.to_string().len() <= 4_000_000, "Dimensione Canvas");
    Ok(result)
}
