//! Test-only identity. All inputs are synthetic. No file, store location,
//! persistent key name or caller-supplied certificate enters this module.
use super::{Result, TlsAcceptor, Zeroizing, ensure, new_id};
use chrono::{DateTime, Datelike, TimeDelta, Timelike, Utc};
use schannel::{
    RawPointer,
    cert_context::CertContext,
    cert_store::{CertAdd, CertStore, Memory},
};
use std::ptr::{from_ref, null, null_mut};
use windows_sys::{
    Win32::{Foundation::SYSTEMTIME, Security::Cryptography as w},
    core::w as wide,
};

struct Cng(usize);

impl Drop for Cng {
    fn drop(&mut self) {
        if self.0 != 0 {
            // SAFETY: this wrapper owns one provider or unnamed key handle.
            unsafe { w::NCryptFreeObject(self.0) };
        }
    }
}

fn generate(provider: &Cng) -> Result<Cng> {
    let mut raw = 0;
    // SAFETY: the provider is alive, the output points to a single handle.
    // The *null key name* requests an ephemeral key from the Microsoft
    // software provider. Never supply even a temporary container name here.
    let status = unsafe {
        w::NCryptCreatePersistedKey(provider.0, &mut raw, w::NCRYPT_RSA_ALGORITHM, null(), 0, 0)
    };
    ensure!(status == 0 && raw != 0, "Ephemeral test key unavailable");
    let key = Cng(raw);
    for (property, value) in [
        (w::NCRYPT_LENGTH_PROPERTY, 2048u32),
        (
            w::NCRYPT_EXPORT_POLICY_PROPERTY,
            w::NCRYPT_ALLOW_EXPORT_FLAG,
        ),
    ] {
        let bytes = value.to_le_bytes();
        // SAFETY: the constant name and the DWORD buffer outlive the call.
        let status =
            unsafe { w::NCryptSetProperty(key.0, property, bytes.as_ptr(), bytes.len() as u32, 0) };
        ensure!(status == 0, "Cannot configure the test key");
    }
    // SAFETY: the live, unnamed key is finalized once, without any UI.
    let status = unsafe { w::NCryptFinalizeKey(key.0, w::NCRYPT_SILENT_FLAG) };
    ensure!(status == 0, "Cannot finalize the test key");
    Ok(key)
}

fn stamp(time: DateTime<Utc>) -> SYSTEMTIME {
    SYSTEMTIME {
        wYear: time.year() as u16,
        wMonth: time.month() as u16,
        wDayOfWeek: time.weekday().num_days_from_sunday() as u16,
        wDay: time.day() as u16,
        wHour: time.hour() as u16,
        wMinute: time.minute() as u16,
        wSecond: time.second() as u16,
        wMilliseconds: 0,
    }
}

fn public(key: &Cng) -> Result<CertContext> {
    let mut name = [0u8; 256];
    let mut size = name.len() as u32;
    // SAFETY: constant, NUL-terminated X.500 subject and bounded output.
    let ok = unsafe {
        w::CertStrToNameW(
            w::X509_ASN_ENCODING,
            wide!("CN=EDEN loopback QA"),
            w::CERT_X500_NAME_STR,
            null(),
            name.as_mut_ptr(),
            &mut size,
            null_mut(),
        )
    };
    ensure!(
        ok != 0 && size > 0 && size <= name.len() as u32,
        "Test subject"
    );
    let subject = w::CRYPT_INTEGER_BLOB {
        cbData: size,
        pbData: name.as_mut_ptr(),
    };
    let signature = w::CRYPT_ALGORITHM_IDENTIFIER {
        pszObjId: w::szOID_RSA_SHA256RSA.cast_mut(),
        ..Default::default()
    };
    // Fixed DER extension values. Only IPv4 SAN 127.0.0.1, basicConstraints
    // CA=false and EKU id-kp-serverAuth. No DNS, AIA or revocation URI.
    let mut ip = [0x30u8, 6, 0x87, 4, 127, 0, 0, 1];
    let mut leaf = [0x30u8, 0];
    let mut server = [0x30u8, 10, 6, 8, 0x2b, 6, 1, 5, 5, 7, 3, 1];
    let ext = |oid: *const u8, critical: i32, der: &mut [u8]| w::CERT_EXTENSION {
        pszObjId: oid.cast_mut(),
        fCritical: critical,
        Value: w::CRYPT_INTEGER_BLOB {
            cbData: der.len() as u32,
            pbData: der.as_mut_ptr(),
        },
    };
    let mut fields = [
        ext(w::szOID_SUBJECT_ALT_NAME2, 0, &mut ip),
        ext(w::szOID_BASIC_CONSTRAINTS2, 1, &mut leaf),
        ext(w::szOID_ENHANCED_KEY_USAGE, 0, &mut server),
    ];
    let extensions = w::CERT_EXTENSIONS {
        cExtension: fields.len() as u32,
        rgExtension: fields.as_mut_ptr(),
    };
    let now = Utc::now();
    let start = stamp(now - TimeDelta::minutes(1));
    let end = stamp(now + TimeDelta::minutes(2));
    ensure!(key.0 != 0, "A live signing key is mandatory");
    // SAFETY: all input and extension buffers live across the call.
    // A non-null key is mandatory. Do not let Crypt32 create a container.
    let raw = unsafe {
        w::CertCreateSelfSignCertificate(
            key.0,
            &subject,
            w::CERT_CREATE_SELFSIGN_NO_KEY_INFO,
            null(),
            &signature,
            &start,
            &end,
            &extensions,
        )
    };
    ensure!(!raw.is_null(), "Test certificate unavailable");
    // SAFETY: transfer ownership of this newly created context exactly once.
    Ok(unsafe { CertContext::from_ptr(raw.cast()) })
}

fn export(store: &CertStore, password: &str, with_key: bool) -> Result<Zeroizing<Vec<u8>>> {
    let mut pass = Zeroizing::new(Vec::with_capacity(password.len() + 1));
    pass.extend(password.encode_utf16());
    pass.push(0);
    let flags = if with_key {
        w::EXPORT_PRIVATE_KEYS | w::REPORT_NO_PRIVATE_KEY | w::REPORT_NOT_ABLE_TO_EXPORT_PRIVATE_KEY
    } else {
        0
    };
    let mut blob = w::CRYPT_INTEGER_BLOB::default();
    // SAFETY: the first call queries the size of the memory-only export.
    // The second call receives that many bytes in a zeroized-on-drop buffer.
    let copy = |dst: &mut w::CRYPT_INTEGER_BLOB| unsafe {
        w::PFXExportCertStoreEx(store.as_ptr(), dst, pass.as_ptr(), null(), flags)
    };
    ensure!(copy(&mut blob) != 0, "Cannot size the test PFX");
    ensure!(
        (1..=TlsAcceptor::MAX_BYTES).contains(&(blob.cbData as usize)),
        "Test PFX size"
    );
    let mut bytes = Zeroizing::new(vec![0u8; blob.cbData as usize]);
    blob.pbData = bytes.as_mut_ptr();
    ensure!(copy(&mut blob) != 0, "Cannot export the test PFX");
    ensure!(
        (1..=bytes.len()).contains(&(blob.cbData as usize)),
        "Invalid test PFX length"
    );
    bytes.truncate(blob.cbData as usize);
    Ok(bytes)
}

pub(super) struct Identity {
    pub pem: String,
    pub password: Zeroizing<String>,
    pub archive: Zeroizing<Vec<u8>>,
    pub public_only: Zeroizing<Vec<u8>>,
}

pub(super) fn ephemeral() -> Result<Identity> {
    let mut raw = 0;
    // SAFETY: fixed Windows software provider and a single output handle.
    let status = unsafe { w::NCryptOpenStorageProvider(&mut raw, w::MS_KEY_STORAGE_PROVIDER, 0) };
    ensure!(status == 0 && raw != 0, "Test CNG provider unavailable");
    let provider = Cng(raw);
    let mut key = generate(&provider)?;
    let cert = public(&key)?;
    let pem = cert
        .to_pem()
        .map_err(|_| anyhow::anyhow!("Test certificate encoding"))?;
    let password = Zeroizing::new(new_id());
    let mut store = Memory::new()?.into_store();
    let in_store = store.add_cert(&cert, CertAdd::New)?;
    let public_only = export(&store, &password, false)?;
    let context = w::CERT_KEY_CONTEXT {
        cbSize: std::mem::size_of::<w::CERT_KEY_CONTEXT>() as u32,
        Anonymous: w::CERT_KEY_CONTEXT_0 { hNCryptKey: key.0 },
        dwKeySpec: w::CERT_NCRYPT_KEY_SPEC,
    };
    // SAFETY: this is the only certificate in our private memory store.
    // On success the context owns the CNG key. It is released with the store.
    let attached = unsafe {
        w::CertSetCertificateContextProperty(
            in_store.as_ptr().cast(),
            w::CERT_KEY_CONTEXT_PROP_ID,
            w::CERT_SET_PROPERTY_INHIBIT_PERSIST_FLAG,
            from_ref(&context).cast(),
        )
    };
    ensure!(attached != 0, "Cannot bind the in-memory test identity");
    key.0 = 0;
    let archive = export(&store, &password, true)?;
    Ok(Identity {
        pem,
        password,
        archive,
        public_only,
    })
}
