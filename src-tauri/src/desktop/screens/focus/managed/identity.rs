//! Windows-authenticated identity for ordinary top-level app windows.
//! The process path is used transiently for local verification only.
use super::super::{Target, app_name, info, logon};
use crate::{hardware, media::locked_local_input, storage::relocate::pin_directories, util::hash};
use std::fs::File;
use std::os::windows::{
    fs::MetadataExt,
    io::{AsRawHandle, FromRawHandle, OwnedHandle},
};
use std::path::Path;
use std::ptr::from_mut;
use windows_sys::Win32::{
    Foundation::{
        APPMODEL_ERROR_NO_PACKAGE, FILETIME, HANDLE, HWND, INVALID_HANDLE_VALUE, STILL_ACTIVE,
    },
    Security::WinTrust::*,
    Storage::Packaging::Appx::{
        GetPackageFullName, GetPackagePathByFullName, GetStagedPackageOrigin, PackageOrigin_Inbox,
        PackageOrigin_Store, PackageOrigin_Unknown,
    },
    System::Threading::*,
    UI::WindowsAndMessaging::{GetSystemMetrics, SM_REMOTESESSION},
};

// All switcher exclusions still apply. In addition, avoid programs likely
// to surface private sessions, credentials, administrative or remote UI.
// Restrict the label alphabet to avoid homographs and dialog formatting.
pub(super) fn ordinary(name: &str) -> bool {
    if name.is_empty()
        || name.len() > 80
        || name.trim() != name
        || !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b" ._-()".contains(&b))
    {
        return false;
    }
    let key = name
        .bytes()
        .filter(u8::is_ascii_alphanumeric)
        .map(|b| char::from(b.to_ascii_lowercase()))
        .collect::<String>();
    !key.is_empty()
        && ![
            "auth",
            "password",
            "passkey",
            "credential",
            "vault",
            "keepass",
            "wallet",
            "bitwarden",
            "dashlane",
            "1password",
            "lastpass",
            "nordpass",
            "protonpass",
            "enpass",
            "keeper",
            "bank",
            "payment",
            "secure",
            "security",
            "login",
            "logon",
            "consent",
            "token",
            "crypto",
            "signer",
            "certmgr",
            "explorer",
            "taskmgr",
            "controlpanel",
            "settings",
            "powershell",
            "terminal",
            "console",
            "conhost",
            "cmd",
            "bash",
            "pwsh",
            "wsl",
            "shell",
            "sudo",
            "admin",
            "setup",
            "install",
            "regedit",
            "service",
            "remote",
            "mstsc",
            "msrdc",
            "teamviewer",
            "quickassist",
            "anydesk",
            "rustdesk",
            "vmware",
            "virtualbox",
            "vnc",
            "ssh",
            "vpn",
            "putty",
            "parsec",
            "rdclient",
            "citrix",
            "browser",
            "chrome",
            "edge",
            "firefox",
            "opera",
            "brave",
            "vivaldi",
            "webview",
            "chromium",
            "waterfox",
            "mail",
            "outlook",
            "teams",
            "whatsapp",
            "telegram",
            "signal",
            "discord",
            "slack",
            "messenger",
            "thunderbird",
            "zoom",
            "overlay",
            "eden",
        ]
        .iter()
        .any(|blocked| key.contains(*blocked))
}

fn trusted_signature(path: &[u16], file: &File) -> bool {
    let mut image = WINTRUST_FILE_INFO {
        cbStruct: size_of::<WINTRUST_FILE_INFO>() as u32,
        pcwszFilePath: path.as_ptr(),
        hFile: file.as_raw_handle(),
        ..Default::default()
    };
    let mut data = WINTRUST_DATA {
        cbStruct: size_of::<WINTRUST_DATA>() as u32,
        dwUIChoice: WTD_UI_NONE,
        fdwRevocationChecks: WTD_REVOKE_NONE,
        dwUnionChoice: WTD_CHOICE_FILE,
        Anonymous: WINTRUST_DATA_0 { pFile: &mut image },
        dwStateAction: WTD_STATEACTION_IGNORE,
        dwProvFlags: WTD_CACHE_ONLY_URL_RETRIEVAL | WTD_REVOCATION_CHECK_NONE,
        ..Default::default()
    };
    let mut policy = WINTRUST_ACTION_GENERIC_VERIFY_V2;
    // SAFETY: path is terminated, the input file is pinned and all structs
    // are live throughout this synchronous, cache-only, noninteractive check.
    unsafe {
        WinVerifyTrust(
            INVALID_HANDLE_VALUE,
            &mut policy,
            from_mut(&mut data).cast(),
        ) == 0
    }
}

// Packaged apps may use a signed package rather than a signed executable.
// Neither developer mode nor simply using a Store app's file name suffices.
fn trusted(process: HANDLE, image: &str, file: &File) -> bool {
    let mut name = [0u16; 256];
    let mut len = name.len() as u32;
    // SAFETY: the live query handle belongs to the reviewed process.
    match unsafe { GetPackageFullName(process, &mut len, name.as_mut_ptr()) } {
        APPMODEL_ERROR_NO_PACKAGE => {
            let path: Vec<u16> = image.encode_utf16().chain([0]).collect();
            trusted_signature(&path, file)
        }
        0 if (2..=name.len() as u32).contains(&len) && name[len as usize - 1] == 0 => {
            let mut origin = PackageOrigin_Unknown;
            let mut root = vec![0u16; 32768];
            let mut count = root.len() as u32;
            // SAFETY: package identity is terminated, all output sizes describe
            // the actual buffers. Only a system or Store package is allowed.
            if unsafe {
                GetStagedPackageOrigin(name.as_ptr(), &mut origin) != 0
                    || GetPackagePathByFullName(name.as_ptr(), &mut count, root.as_mut_ptr()) != 0
            } || (origin != PackageOrigin_Store && origin != PackageOrigin_Inbox)
                || !(2..=root.len() as u32).contains(&count)
                || root[count as usize - 1] != 0
            {
                return false;
            }
            String::from_utf16(&root[..count as usize - 1]).is_ok_and(|folder| {
                image
                    .get(..folder.len())
                    .is_some_and(|p| p.eq_ignore_ascii_case(&folder))
                    && image.as_bytes().get(folder.len()) == Some(&b'\\')
            })
        }
        _ => false,
    }
}

pub(super) struct Identity {
    pub(super) digest: String,
    process: OwnedHandle,
    _image: File,
    _pins: Vec<File>,
}

impl Identity {
    pub(super) fn still_owns(&self, target: &Target) -> bool {
        let expected = &target.identity;
        let mut code = 0;
        // SAFETY: the original process object is held open, including after
        // a possible exit. The window identity must also match independently.
        unsafe {
            GetProcessId(self.process.as_raw_handle()) == expected.pid
                && GetExitCodeProcess(self.process.as_raw_handle(), &mut code) != 0
                && code == STILL_ACTIVE as u32
                && info(target.window as HWND, target.bounds)
                    == Some((expected.pid, expected.thread, expected.class))
        }
    }
}

pub(super) fn checked(target: &Target) -> Option<Identity> {
    let expected = &target.identity;
    // SAFETY: only query-limited access, owned once and released on every path.
    let handle = unsafe {
        if GetSystemMetrics(SM_REMOTESESSION) != 0 {
            return None;
        }
        let raw = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, expected.pid);
        if raw.is_null() {
            return None;
        }
        OwnedHandle::from_raw_handle(raw)
    };
    let process = handle.as_raw_handle();
    let mut protection = PROCESS_PROTECTION_LEVEL_INFORMATION::default();
    let mut critical = 0;
    let [mut start, mut end, mut kernel, mut user] = [FILETIME::default(); 4];
    let mut path = vec![0u16; 32768];
    let mut len = path.len() as u32;
    // SAFETY: all buffers are correctly sized. The process pseudo-handle is
    // borrowed only. Also reject an elevated/UIAccess instance of Carbon.
    if unsafe {
        logon(GetCurrentProcess(), true)? != logon(process, true)?
            || GetProcessInformation(
                process,
                ProcessProtectionLevelInfo,
                from_mut(&mut protection).cast(),
                size_of::<PROCESS_PROTECTION_LEVEL_INFORMATION>() as u32,
            ) == 0
            || protection.ProtectionLevel != PROTECTION_LEVEL_NONE
            || IsProcessCritical(process, &mut critical) == 0
            || critical != 0
            || GetProcessTimes(process, &mut start, &mut end, &mut kernel, &mut user) == 0
            || QueryFullProcessImageNameW(process, 0, path.as_mut_ptr(), &mut len) == 0
    } {
        return None;
    }
    let created = u64::from(start.dwHighDateTime) << 32 | u64::from(start.dwLowDateTime);
    if created != expected.created || len as usize >= path.len() {
        return None;
    }
    let text = String::from_utf16(&path[..len as usize]).ok()?;
    let image = text.strip_prefix(r"\\?\").unwrap_or(&text);
    if app_name(image, hardware::system_dir()?.parent()?.to_str()?)? != target.name {
        return None;
    }
    let path = Path::new(image);
    let pins = pin_directories(path.parent()?).ok()?;
    let meta = path.symlink_metadata().ok()?;
    if !meta.is_file() || meta.file_attributes() & 0x441400 != 0 {
        return None;
    }
    let file = locked_local_input(path).ok()?;
    if !trusted(process, image, &file) {
        return None;
    }
    let owner = Identity {
        digest: hash(image.as_bytes()),
        process: handle,
        _image: file,
        _pins: pins,
    };
    owner.still_owns(target).then_some(owner)
}
