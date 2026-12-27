//! The pinned multilingual E5 Small encoder produces 384-dimensional
//! vectors. Use E5's asymmetric prefixes even for non-English input.
use super::INVALID;
use anyhow::{Context, Result, ensure};
use serde_json::Value;

pub(super) const DIM: usize = 384;
pub(super) struct Vector([f32; DIM]);
impl Vector {
    fn new(raw: [f32; DIM]) -> Result<Self> {
        let norm = raw.iter().map(|n| n * n).sum::<f32>().sqrt();
        ensure!(norm.is_finite() && norm > 0.00001 && norm < 1e6, INVALID);
        Ok(Self(raw.map(|n| n / norm)))
    }
    pub(super) fn similarity(&self, other: &Self) -> f32 {
        self.0
            .iter()
            .zip(other.0.iter())
            .map(|(x, y)| x * y)
            .sum::<f32>()
            .clamp(-1., 1.)
    }
    pub(super) fn bytes(&self) -> Vec<u8> {
        self.0.iter().flat_map(|x| x.to_le_bytes()).collect()
    }
    pub(super) fn load(bytes: &[u8]) -> Result<Self> {
        ensure!(bytes.len() == DIM * 4, INVALID);
        let mut raw = [0.; DIM];
        for (x, chunk) in raw.iter_mut().zip(bytes.chunks_exact(4)) {
            *x = f32::from_le_bytes(chunk.try_into()?);
        }
        let norm = raw.iter().map(|n| n * n).sum::<f32>();
        ensure!((0.999..=1.001).contains(&norm), INVALID);
        Ok(Self(raw))
    }
}
pub(super) type Encoder<'a> = dyn FnMut(&[&str]) -> Result<Value> + 'a;

pub(super) fn encode(worker: &mut Encoder<'_>, texts: &[&str], query: bool) -> Result<Vec<Vector>> {
    ensure!(
        (1..=4).contains(&texts.len()) && (!query || texts.len() == 1),
        INVALID
    );
    let prefix = if query { "query: " } else { "passage: " };
    let bodies = texts
        .iter()
        .map(|s| format!("{prefix}{s}"))
        .collect::<Vec<_>>();
    ensure!(
        bodies
            .iter()
            .all(|s| s.len() <= 496 && s.len() > prefix.len()),
        INVALID
    );
    let reply = worker(&bodies.iter().map(String::as_str).collect::<Vec<_>>())?;
    decode(&reply, texts.len())
}

fn decode(reply: &Value, count: usize) -> Result<Vec<Vector>> {
    let rows = reply["data"].as_array().context(INVALID)?;
    ensure!(
        (1..=4).contains(&count) && rows.len() == count && reply.get("error").is_none(),
        INVALID
    );
    let mut out: Vec<Option<Vector>> = (0..count).map(|_| None).collect();
    for row in rows {
        let i = row["index"]
            .as_u64()
            .filter(|n| *n < count as u64)
            .context(INVALID)? as usize;
        let values = row["embedding"]
            .as_array()
            .filter(|v| v.len() == DIM)
            .context(INVALID)?;
        ensure!(out[i].is_none(), INVALID);
        let mut raw = [0.; DIM];
        for (x, v) in raw.iter_mut().zip(values) {
            *x = v.as_f64().context(INVALID)? as f32;
        }
        out[i] = Some(Vector::new(raw)?);
    }
    out.into_iter()
        .map(|entry| entry.context(INVALID))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn ordered_indexed_finite_unit_vectors_only() -> Result<()> {
        let row = |i: usize, d: usize| {
            let mut raw = vec![0.; DIM];
            raw[d] = 3.;
            json!({"index":i,"embedding":raw})
        };
        let answer = json!({"data":[row(1,1),row(0,0)]});
        let v = decode(&answer, 2)?;
        assert_eq!(v[0].similarity(&v[1]), 0.);
        assert_eq!(v[0].0[0], 1.);
        assert_eq!(Vector::load(&v[0].bytes())?.similarity(&v[0]), 1.);
        assert!(Vector::load(&[0; DIM * 4]).is_err());
        assert!(Vector::load(&[255; DIM * 4]).is_err());
        for body in [
            json!({"data":[row(1,2),row(1,3)]}),
            json!({"data":[row(2,2),row(1,3)]}),
            json!({"data":[row(0,1)]}),
            json!({"data":[row(0,2),{"index":1,"embedding":[0.]}]}),
        ] {
            assert!(decode(&body, 2).is_err());
        }
        Ok(())
    }
}
