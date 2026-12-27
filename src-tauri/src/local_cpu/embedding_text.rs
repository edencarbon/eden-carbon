//! The pinned SentencePiece vocabulary has no byte fallback. Some line
//! separators and symbols cause llama-server to reject the whole batch.
//! Transform only the temporary model input. Citations, SQLite offsets and
//! the original Markdown must always refer to the unmodified source.
use super::{MISSING, Result, ensure};
use std::io::{BufReader, Read, Seek, SeekFrom};

// The table is from the exact digest in components.json, authenticated and
// held open by the caller. Reject a layout change instead of interpreting
// sizes or offsets supplied by an arbitrary model.
const OFFSET: u64 = 406;
const BYTES: u64 = 4_582_479 - OFFSET;
const TOKENS: u64 = 250_037;
pub(super) struct Alphabet(Vec<bool>);

impl Alphabet {
    pub(super) fn read(mut model: &std::fs::File) -> Result<Self> {
        model.seek(SeekFrom::Start(OFFSET))?;
        let mut r = BufReader::new(model.take(BYTES));
        let mut n = [0; 8];
        let mut kind = [0; 4];
        r.read_exact(&mut kind)?;
        r.read_exact(&mut n)?;
        ensure!(
            u32::from_le_bytes(kind) == 8 && u64::from_le_bytes(n) == TOKENS,
            MISSING
        );
        let mut allowed = vec![false; char::MAX as usize + 1];
        let mut buf = [0; 48];
        for _ in 0..TOKENS {
            r.read_exact(&mut n)?;
            let len = u64::from_le_bytes(n);
            ensure!(len <= buf.len() as u64, MISSING);
            let token = &mut buf[..len as usize];
            r.read_exact(token)?;
            if len <= 4 {
                let mut chars = std::str::from_utf8(token)?.chars();
                if let Some(c) = chars.next()
                    && chars.next().is_none()
                {
                    allowed[c as usize] = true
                }
            }
        }
        ensure!(
            r.buffer().is_empty()
                && r.get_ref().limit() == 0
                && allowed.iter().filter(|v| **v).count() == 13_828,
            MISSING
        );
        Ok(Self(allowed))
    }
    pub(super) fn clean(&self, text: &str) -> String {
        let mut pending = false;
        let mut out = String::with_capacity(text.len());
        for c in text.chars() {
            if c.is_whitespace() || c.is_control() || !self.0[c as usize] {
                pending = !out.is_empty();
            } else {
                if pending {
                    out.push(' ')
                }
                pending = false;
                out.push(c)
            }
        }
        out
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn normalize_only_unsupported_characters_and_separators() {
        let mut alphabet = Alphabet(vec![false; char::MAX as usize + 1]);
        for c in "èaΩ字🐳".chars() {
            alphabet.0[c as usize] = true
        }
        assert_eq!(alphabet.clean("  è\na\tΩ字\u{1d49c}🐳\r\n"), "è a Ω字 🐳");
        assert_eq!(alphabet.clean("\t \n"), "");
    }
}
