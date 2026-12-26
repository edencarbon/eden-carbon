//! Windows server credential shared by the picker and the opt-in loopback QA.
//! KEY_CONTEXT represents the in-memory key attached by PFXImportCertStore.
//! Never select a named provider or retry a failed import with weaker flags.
use rustls::{
    ServerConfig, ServerConnection, Stream,
    pki_types::CertificateDer,
    sign::{CertifiedKey, SingleCertAndKey},
};
use rustls_cng::{key::NCryptKey, signer::CngSigningKey};
use schannel::{
    RawPointer,
    cert_context::{CertContext, ValidUses},
    cert_store::CertStore,
};
use std::io::{Read, Write};
use std::sync::Arc;
use windows_sys::Win32::Foundation::CRYPT_E_NOT_FOUND;
use windows_sys::Win32::Security::Cryptography::{
    CERT_CONTEXT, CERT_KEY_CONTEXT, CERT_KEY_CONTEXT_PROP_ID, CERT_KEY_PROV_INFO_PROP_ID,
    CERT_NCRYPT_KEY_SPEC, CRYPT_INTEGER_BLOB, CertCompareCertificateName,
    CertGetCertificateContextProperty, PFXImportCertStore, PKCS12_ALWAYS_CNG_KSP,
    PKCS12_NO_PERSIST_KEY, X509_ASN_ENCODING,
};
use zeroize::Zeroizing;

// No certificate details, OS diagnostics or names in errors.
#[derive(Debug, Copy, Clone, PartialEq, Eq)]
pub(in crate::remote) enum Failure {
    Input,
    Archive,
    Key,
    Validity,
    Credentials,
}

pub(in crate::remote) struct TlsAcceptor {
    // Drop the credential before releasing its certificate and ephemeral store.
    config: Arc<ServerConfig>,
    leaf: CertContext,
    _store: CertStore,
}

fn has(cert: &CertContext, property: u32) -> Result<bool, Failure> {
    let mut size = 0;
    // SAFETY: the live context is only borrowed for the synchronous query.
    // The null output requests the size. No key handle is acquired or freed.
    let ok = unsafe {
        CertGetCertificateContextProperty(
            cert.as_ptr().cast(),
            property,
            std::ptr::null_mut(),
            &mut size,
        )
    };
    if ok != 0 && size != 0 {
        Ok(true)
    } else if ok == 0 && std::io::Error::last_os_error().raw_os_error() == Some(CRYPT_E_NOT_FOUND) {
        Ok(false)
    } else {
        Err(Failure::Key)
    }
}

// PFXImportCertStore owns the ephemeral key through the leaf context. Borrow
// the handle for the CNG adapter instead of opening any named key container.
fn signing_key(leaf: &CertContext) -> Result<CngSigningKey, Failure> {
    let mut attached = CERT_KEY_CONTEXT::default();
    let mut size = std::mem::size_of::<CERT_KEY_CONTEXT>() as u32;
    // SAFETY: the live leaf has already passed the KEY_CONTEXT check. The
    // destination is an aligned, initialized structure of exactly this size.
    let ok = unsafe {
        CertGetCertificateContextProperty(
            leaf.as_ptr().cast(),
            CERT_KEY_CONTEXT_PROP_ID,
            std::ptr::from_mut(&mut attached).cast(),
            &mut size,
        )
    };
    if ok == 0
        || size as usize != std::mem::size_of::<CERT_KEY_CONTEXT>()
        || attached.cbSize != size
        || attached.dwKeySpec != CERT_NCRYPT_KEY_SPEC
    {
        return Err(Failure::Key);
    }
    // SAFETY: dwKeySpec above selects this union member. The leaf outlives
    // the config and all uses of it in the synchronous exchange below.
    let handle = unsafe { attached.Anonymous.hNCryptKey };
    if handle == 0 {
        return Err(Failure::Key);
    }
    CngSigningKey::new(NCryptKey::new_borrowed(handle)).map_err(|_| Failure::Credentials)
}

fn issuer_name_matches(cert: &CertContext, candidate: &CertContext) -> bool {
    // SAFETY: both CertContexts are held until after the comparison. The
    // Windows API borrows their parsed issuer and subject without retaining them.
    unsafe {
        let Some(a) = cert
            .as_ptr()
            .cast::<CERT_CONTEXT>()
            .as_ref()
            .and_then(|c| c.pCertInfo.as_ref())
        else {
            return false;
        };
        let Some(b) = candidate
            .as_ptr()
            .cast::<CERT_CONTEXT>()
            .as_ref()
            .and_then(|c| c.pCertInfo.as_ref())
        else {
            return false;
        };
        CertCompareCertificateName(X509_ASN_ENCODING, &a.Issuer, &b.Subject) != 0
    }
}

// Only intermediates supplied by the user. No system root lookup, network
// fetch, or automatic trust of an imported certificate. Clients verify trust.
fn chain(
    leaf: &CertContext,
    mut extra: Vec<CertContext>,
) -> Result<Vec<CertificateDer<'static>>, Failure> {
    let mut out = vec![CertificateDer::from(leaf.to_der().to_vec())];
    let mut current = leaf.clone();
    while !issuer_name_matches(&current, &current) {
        let mut issuers = extra
            .iter()
            .enumerate()
            .filter(|(_, c)| issuer_name_matches(&current, c));
        let Some((idx, _)) = issuers.next() else {
            break;
        };
        if issuers.next().is_some() || out.len() >= 8 {
            return Err(Failure::Archive);
        }
        current = extra.swap_remove(idx);
        if issuer_name_matches(&current, &current) {
            break;
        }
        out.push(CertificateDer::from(current.to_der().to_vec()));
    }
    Ok(out)
}

impl TlsAcceptor {
    pub(in crate::remote) const MAX_BYTES: usize = 1024 * 1024;

    pub(in crate::remote) fn from_pkcs12(
        bytes: &mut [u8],
        password: &str,
    ) -> Result<Self, Failure> {
        if !(1..=Self::MAX_BYTES).contains(&bytes.len())
            || !(1..=1024).contains(&password.len())
            || password.contains('\0')
        {
            return Err(Failure::Input);
        }
        let blob = CRYPT_INTEGER_BLOB {
            pbData: bytes.as_mut_ptr(),
            cbData: bytes.len() as u32,
        };
        let mut pass = Zeroizing::new(Vec::with_capacity(password.len() + 1));
        pass.extend(password.encode_utf16());
        pass.push(0);
        // SAFETY: both buffers are live and bounded until the import returns.
        // This call creates a temporary memory store. No exportable keys,
        // extended properties, user store or machine store are requested.
        let raw = unsafe {
            PFXImportCertStore(
                &blob,
                pass.as_ptr(),
                PKCS12_NO_PERSIST_KEY | PKCS12_ALWAYS_CNG_KSP,
            )
        };
        drop(pass);
        if raw.is_null() {
            return Err(Failure::Archive);
        }
        // SAFETY: a successful import transfers one HCERTSTORE to the caller.
        // CertStore owns it from here and closes it exactly once on drop.
        let store = unsafe { CertStore::from_ptr(raw) };
        let mut identity = None;
        let mut extra = Vec::new();
        for cert in store.certs() {
            if !has(&cert, CERT_KEY_CONTEXT_PROP_ID)? {
                if extra.len() >= 16 {
                    return Err(Failure::Archive);
                }
                extra.push(cert);
                continue;
            }
            if identity.is_some() || has(&cert, CERT_KEY_PROV_INFO_PROP_ID)? {
                return Err(Failure::Key);
            }
            identity = Some(cert);
        }
        let leaf = identity.ok_or(Failure::Key)?;
        if !leaf.is_time_valid().unwrap_or(false) {
            return Err(Failure::Validity);
        }
        if let ValidUses::Oids(uses) = leaf.valid_uses().map_err(|_| Failure::Validity)?
            && !uses.iter().any(|oid| oid == "1.3.6.1.5.5.7.3.1")
        {
            return Err(Failure::Validity);
        }
        let credential = CertifiedKey::new(chain(&leaf, extra)?, Arc::new(signing_key(&leaf)?));
        credential.keys_match().map_err(|_| Failure::Credentials)?;
        let provider = rustls::crypto::aws_lc_rs::default_provider();
        let mut settings = ServerConfig::builder_with_provider(Arc::new(provider))
            .with_safe_default_protocol_versions()
            .map_err(|_| Failure::Credentials)?
            .with_no_client_auth()
            .with_cert_resolver(Arc::new(SingleCertAndKey::from(credential)));
        settings.session_storage = Arc::new(rustls::server::NoServerSessionStorage {});
        settings.send_tls13_tickets = 0;
        settings.alpn_protocols = vec![b"http/1.1".to_vec()];
        Ok(Self {
            config: Arc::new(settings),
            leaf,
            _store: store,
        })
    }

    pub(super) fn exchange<S: Read + Write>(
        &self,
        mut stream: S,
        serve: impl FnOnce(&mut Stream<'_, ServerConnection, S>),
    ) -> Result<(), Failure> {
        if !self.leaf.is_time_valid().unwrap_or(false) {
            return Err(Failure::Validity);
        }
        let mut conn =
            ServerConnection::new(self.config.clone()).map_err(|_| Failure::Credentials)?;
        conn.set_buffer_limit(Some(128 * 1024));
        conn.complete_io(&mut stream)
            .map_err(|_| Failure::Credentials)?;
        if conn.is_handshaking() {
            return Err(Failure::Credentials);
        }
        let mut tls = Stream::new(&mut conn, &mut stream);
        serve(&mut tls);
        tls.conn.send_close_notify();
        let _ = tls.flush();
        Ok(())
    }
}
