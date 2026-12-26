//! Windows Credential Manager adapter. Test dispatch still uses the dummy
//! store. Only the opt-in round trip below instantiates the session adapter.
#[cfg(not(test))]
use super::Windows;
use super::{MAX, MISSING, Store, UNAVAILABLE, validate};
#[cfg(test)]
struct Windows;
use anyhow::{Context, Result, bail, ensure};
use std::ptr::{NonNull, null_mut};
use windows_sys::Win32::{
    Foundation::{ERROR_NOT_FOUND, GetLastError},
    Security::Credentials::{
        CRED_TYPE_GENERIC, CREDENTIALW, CredDeleteW, CredFree, CredReadW, CredWriteW,
    },
};
use zeroize::{Zeroize, Zeroizing};

#[cfg(not(test))]
use windows_sys::Win32::Security::Credentials::CRED_PERSIST_LOCAL_MACHINE as PERSIST;
#[cfg(test)]
use windows_sys::Win32::Security::Credentials::CRED_PERSIST_SESSION as PERSIST;

#[cfg(test)]
static TARGET: std::sync::OnceLock<String> = std::sync::OnceLock::new();
#[cfg(test)]
fn test_target(value: &str) -> bool {
    TARGET.get().is_some_and(|expected| value == expected)
}

#[cfg(test)]
#[test]
#[ignore = "Requires explicit opt-in for one random, short-lived, synthetic WinCred session entry"]
fn synthetic_session_only() -> Result<()> {
    ensure!(
        std::env::var("EDEN_TEST_WINCRED").as_deref() == Ok("1")
            && std::env::args_os().any(|a| a == "--exact")
            && std::env::args_os().any(|a| a == "--test-threads=1"),
        "Run the individual test explicitly"
    );
    let name = TARGET.get_or_init(|| {
        format!(
            "EDEN.Carbon.SyntheticSession.{}",
            uuid::Uuid::new_v4().simple()
        )
    });
    let adapter = Windows;
    ensure!(
        !adapter.present(name)?,
        "Unexpected collision with a previous test"
    );
    ensure!(
        adapter.present("unrelated").is_err(),
        "Missing target fence"
    );
    struct Cleanup(&'static str);
    impl Drop for Cleanup {
        fn drop(&mut self) {
            let _ = Windows.forget(self.0);
        }
    }
    let initial = b"sample-one-session";
    let replacement = b"sample-two-session";
    adapter.write(name, initial)?;
    let guard = Cleanup(name);
    ensure!(
        adapter.present(name)? && adapter.read(name)?.as_slice() == initial,
        "Session write/read failed"
    );
    adapter.write(name, replacement)?;
    ensure!(
        adapter.read(name)?.as_slice() == replacement,
        "Session replacement failed"
    );
    ensure!(
        adapter.write(name, b"short").is_err(),
        "Invalid entry accepted"
    );
    ensure!(
        adapter.read(name)?.as_slice() == replacement,
        "Invalid attempt modified the entry"
    );
    drop(guard);
    ensure!(
        !adapter.present(name)? && adapter.read(name).is_err(),
        "Session cleanup failed"
    );
    adapter.forget(name)?;
    Ok(())
}

fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain([0]).collect()
}

// CredReadW returns one allocation. All interior pointers expire at CredFree.
struct Entry(NonNull<CREDENTIALW>);

impl Drop for Entry {
    fn drop(&mut self) {
        // SAFETY: this wrapper owns the single success result of CredReadW.
        // No slice survives the wrapper. Wipe only the returned copy of the
        // credential blob while it is still allocated, then release it once.
        unsafe {
            let item = self.0.as_ref();
            let len = item.CredentialBlobSize as usize;
            if !item.CredentialBlob.is_null() && (1..=MAX).contains(&len) {
                std::slice::from_raw_parts_mut(item.CredentialBlob, len).zeroize();
            }
            CredFree(self.0.as_ptr().cast());
        }
    }
}

fn lookup(target: &str) -> Result<Option<Entry>> {
    #[cfg(test)]
    ensure!(test_target(target), UNAVAILABLE);
    let name = wide(target);
    let mut entry = null_mut();
    // SAFETY: name is a live NUL-terminated UTF-16 string. The API initializes
    // the output pointer only on success. No wildcard or enumeration is used.
    if unsafe { CredReadW(name.as_ptr(), CRED_TYPE_GENERIC, 0, &mut entry) } == 0 {
        // SAFETY: immediate thread-local error for the failed call.
        if unsafe { GetLastError() } == ERROR_NOT_FOUND {
            return Ok(None);
        }
        bail!(UNAVAILABLE);
    }
    Ok(Some(Entry(NonNull::new(entry).context(UNAVAILABLE)?)))
}

impl Store for Windows {
    fn present(&self, target: &str) -> Result<bool> {
        Ok(lookup(target)?.is_some())
    }

    fn read(&self, target: &str) -> Result<Zeroizing<Vec<u8>>> {
        let entry = lookup(target)?.context(MISSING)?;
        // SAFETY: lookup owns this non-null result until entry drops below.
        let item = unsafe { entry.0.as_ref() };
        let len = item.CredentialBlobSize as usize;
        ensure!(
            item.Type == CRED_TYPE_GENERIC
                && item.Persist == PERSIST
                && (1..=MAX).contains(&len)
                && !item.CredentialBlob.is_null(),
            UNAVAILABLE
        );
        // SAFETY: CredentialBlobSize is the byte extent of the generic blob.
        // Copy once into a zeroizing owner before releasing the Windows block.
        let data = unsafe { std::slice::from_raw_parts(item.CredentialBlob, len) };
        validate(data)?;
        Ok(Zeroizing::new(data.to_vec()))
    }

    fn write(&self, target: &str, key: &[u8]) -> Result<()> {
        #[cfg(test)]
        ensure!(test_target(target), UNAVAILABLE);
        validate(key)?;
        let mut name = wide(target);
        let mut user = wide("EDEN Carbon");
        let mut data = Zeroizing::new(key.to_vec());
        let item = CREDENTIALW {
            Type: CRED_TYPE_GENERIC,
            TargetName: name.as_mut_ptr(),
            UserName: user.as_mut_ptr(),
            CredentialBlobSize: data.len() as u32,
            CredentialBlob: data.as_mut_ptr(),
            Persist: PERSIST,
            ..Default::default()
        };
        // SAFETY: the target and user are NUL-terminated UTF-16. The blob is
        // bounded raw ASCII with an explicit length. All buffers outlive this
        // synchronous call. Flags 0 also applies when replacing the whole key.
        ensure!(unsafe { CredWriteW(&item, 0) } != 0, UNAVAILABLE);
        Ok(())
    }

    fn forget(&self, target: &str) -> Result<()> {
        #[cfg(test)]
        ensure!(test_target(target), UNAVAILABLE);
        let name = wide(target);
        // SAFETY: name is NUL-terminated and valid through this synchronous
        // call. A missing credential is already in the requested final state.
        if unsafe { CredDeleteW(name.as_ptr(), CRED_TYPE_GENERIC, 0) } == 0 {
            // SAFETY: immediate thread-local error for the failed call.
            ensure!(unsafe { GetLastError() } == ERROR_NOT_FOUND, UNAVAILABLE);
        }
        Ok(())
    }
}
