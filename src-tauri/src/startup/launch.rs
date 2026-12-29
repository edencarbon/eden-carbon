//! All child windows inherit the process's explicit display and GPU limits.
//! Keep the ordinary CLI profile/restore prefix intact for existing shortcuts.
use anyhow::{Context, Result, ensure};
use std::ffi::{OsStr, OsString};

const STANDARD: [&str; 3] = ["--open-standard", "--require-secondary", "--manual-start"];
const INHERIT_LIGHT: &str = "--inherit-light";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct Launch {
    pub(crate) secondary: bool,
    pub(crate) manual: bool,
    pub(crate) suspend_gpu: bool,
    pub(crate) standard: bool,
    pub(crate) light: bool,
    pub(crate) inherited_light: bool,
}

impl Launch {
    pub(crate) fn current() -> Result<Self> {
        Self::parse(&std::env::args_os().skip(1).collect::<Vec<_>>())
    }

    fn parse(args: &[OsString]) -> Result<Self> {
        let starts = |flag: &[u8]| {
            args.iter().any(|arg| {
                arg.as_encoded_bytes()
                    .get(..flag.len())
                    .is_some_and(|prefix| prefix.eq_ignore_ascii_case(flag))
            })
        };
        // A light launch is a complete command, never an option attached to
        // an arbitrary profile, restore, display or path argument.
        if starts(b"--light") {
            let secondary = match args {
                [mode] if mode == "--light" => false,
                [mode, screen] if mode == "--light" && screen == "--require-secondary" => true,
                _ => anyhow::bail!("Invalid light launch request"),
            };
            return Ok(Self {
                light: true,
                inherited_light: false,
                secondary,
                manual: true,
                suspend_gpu: true,
                standard: false,
            });
        }
        if starts(INHERIT_LIGHT.as_bytes()) {
            return Self::parse_light_child(args);
        }
        // A fresh isolated workspace is a separate command. A shortcut to
        // an existing profile must never double as a request to create it.
        if starts(b"--new-isolated-profile") {
            let valid = args.first().is_some_and(|s| s == "--new-isolated-profile")
                && args.get(1).and_then(|s| s.to_str()).is_some_and(|id| {
                    uuid::Uuid::parse_str(id).is_ok_and(|v| v.simple().to_string() == id)
                })
                && args.iter().skip(2).all(|s| {
                    matches!(s.to_str(), Some("--manual-start" | "--no-gpu-monitor" | "--require-secondary"))
                });
            ensure!(valid, "Invalid new isolated profile request");
        }
        let has = |flag: &str| args.iter().any(|arg| arg.as_os_str() == OsStr::new(flag));
        let standard = args
            .iter()
            .any(|arg| arg.as_encoded_bytes().starts_with(b"--open-standard"));
        // Never reinterpret a malformed standard-profile request as a normal
        // launch. In particular it cannot take a profile, restore ID or path.
        ensure!(
            !standard
                || (args.len() == STANDARD.len()
                    && args
                        .iter()
                        .zip(STANDARD)
                        .all(|(arg, flag)| arg.as_os_str() == OsStr::new(flag))),
            "Invalid standard profile request"
        );
        let secondary = has("--require-secondary");
        Ok(Self {
            secondary,
            manual: secondary || has("--manual-start"),
            suspend_gpu: secondary || has("--no-gpu-monitor"),
            standard,
            light: false,
            inherited_light: false,
        })
    }

    // The marker propagates restrictions only. Accept exactly the arguments
    // the parent would generate, then recheck the selected store at open.
    fn parse_light_child(args: &[OsString]) -> Result<Self> {
        const INVALID: &str = "Invalid inherited light request";
        ensure!(args.len() <= 8, INVALID);
        let words = args
            .iter()
            .map(|arg| arg.to_str())
            .collect::<Option<Vec<_>>>()
            .context(INVALID)?;
        let value = |index: usize, flag: &str| {
            words
                .get(index)
                .filter(|&&key| key == flag)
                .and_then(|_| words.get(index + 1))
                .copied()
        };
        let profile = value(0, "--profile-id");
        let restore = value(if profile.is_some() { 2 } else { 0 }, "--restore-id");
        if let Some(id) = profile {
            ensure!(
                uuid::Uuid::parse_str(id)?.simple().to_string() == id,
                INVALID
            );
        }
        if let Some(id) = restore {
            // The archive verifier accepts both cases and compares the
            // original ID with the one in the restored copy's manifest.
            ensure!(
                id.len() == 32 && id.bytes().all(|c| c.is_ascii_hexdigit()),
                INVALID
            );
        }
        let preferred = words.iter().find_map(|arg| super::requested_position(arg));
        let secondary = words.contains(&"--require-secondary");
        let launch = Self {
            light: true,
            inherited_light: true,
            secondary,
            manual: true,
            suspend_gpu: true,
            standard: secondary && profile.is_none(),
        };
        let expected = launch.child_args(profile, restore, preferred)?;
        ensure!(expected.iter().map(String::as_str).eq(words), INVALID);
        Ok(launch)
    }

    pub(crate) fn uses_light_default(self) -> bool {
        self.light && !self.inherited_light
    }

    pub(crate) fn accepts(self, isolated: bool) -> bool {
        if self.uses_light_default() {
            // The profile is resolved and verified before opening its store.
            !self.standard && self.manual && self.suspend_gpu
        } else if self.standard {
            !isolated && self.secondary && self.manual && self.suspend_gpu
        } else {
            !self.secondary || isolated
        }
    }

    pub(crate) fn child_args(
        self,
        profile: Option<&str>,
        restore: Option<&str>,
        preferred: Option<(i32, i32)>,
    ) -> Result<Vec<String>> {
        if self.secondary && profile.is_none() {
            ensure!(
                restore.is_none(),
                "Apri questa copia da una finestra di EDEN avviata normalmente."
            );
            let mut args = STANDARD.into_iter().map(String::from).collect::<Vec<_>>();
            if self.light {
                args.push(INHERIT_LIGHT.to_owned());
            }
            return Ok(args);
        }
        let mut args = Vec::new();
        if let Some(id) = profile {
            args.extend(["--profile-id".to_owned(), id.to_owned()]);
        }
        if let Some(id) = restore {
            args.extend(["--restore-id".to_owned(), id.to_owned()]);
        }
        if self.secondary {
            // A preferred monitor can fall back to the primary. A strict
            // child must always use the validated, passive secondary path.
            args.push("--require-secondary".to_owned());
        } else if restore.is_none()
            && let Some((x, y)) = preferred
        {
            args.push(format!("--profile-screen={x},{y}"));
        }
        if self.suspend_gpu {
            args.push("--no-gpu-monitor".to_owned());
        }
        // A switch never consumes an opt-in automatic launch grant.
        if restore.is_none() || self.manual {
            args.push("--manual-start".to_owned());
        }
        if self.light {
            args.push(INHERIT_LIGHT.to_owned());
        }
        Ok(args)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PROFILE: &str = "11111111111111111111111111111111";
    const COPY: &str = "22222222222222222222222222222222";

    fn parse(args: &[&str]) -> Result<Launch> {
        Launch::parse(&args.iter().copied().map(OsString::from).collect::<Vec<_>>())
    }

    #[test]
    fn explicit_profile_creation_cannot_be_combined_with_an_existing_target() {
        let flag = "--new-isolated-profile";
        assert!(parse(&[flag, PROFILE]).is_ok());
        assert!(parse(&[flag, PROFILE, "--require-secondary", "--no-gpu-monitor"]).is_ok());
        for args in [
            vec![flag],
            vec![flag, "not-an-id"],
            vec![flag, PROFILE, "--restore-id", COPY],
            vec!["--profile-id", PROFILE, flag, PROFILE],
            vec![flag, PROFILE, "--profile-id", PROFILE],
            vec!["--manual-start", flag, PROFILE],
        ] {
            assert!(parse(&args).is_err());
        }
    }

    #[test]
    fn light_launch_allows_only_the_verified_default_and_an_optional_secondary() -> Result<()> {
        let primary = parse(&["--light"])?;
        assert!(primary.light && primary.manual && primary.suspend_gpu);
        assert!(primary.uses_light_default());
        assert!(primary.accepts(false) && primary.accepts(true));
        assert!(!primary.standard && !primary.secondary);
        let second = parse(&["--light", "--require-secondary"])?;
        assert_eq!(
            second,
            Launch {
                secondary: true,
                ..primary
            }
        );
        assert!(second.accepts(false) && second.accepts(true));
        for bad in [
            vec!["--light", "--light"],
            vec!["--LIGHT"],
            vec!["--light=false"],
            vec!["--light-mode"],
            vec!["--light", ""],
            vec!["--require-secondary", "--light"],
            vec!["--light", "--require-secondary", "--manual-start"],
            vec!["--light", "--require-secondary", "--require-secondary"],
            vec!["--light", "--no-gpu-monitor"],
            vec!["--light", "--open-standard"],
            vec!["--light", "--profile-screen=0,0"],
            vec!["--light", "--profile-id", PROFILE],
            vec!["--profile-id", PROFILE, "--light"],
            vec!["--restore-id", COPY, "--light"],
            vec!["--light", "--unknown"],
            vec!["--unknown", "--light"],
        ] {
            assert!(parse(&bad).is_err(), "{bad:?}");
        }
        Ok(())
    }

    #[test]
    fn light_children_keep_the_requested_profile_and_never_reread_the_default() -> Result<()> {
        let primary = parse(&["--light"])?;
        let second = parse(&["--light", "--require-secondary"])?;
        assert_eq!(
            primary.child_args(None, None, None)?,
            ["--no-gpu-monitor", "--manual-start", INHERIT_LIGHT]
        );
        assert_eq!(
            second.child_args(None, None, None)?,
            [
                "--open-standard",
                "--require-secondary",
                "--manual-start",
                INHERIT_LIGHT
            ]
        );
        assert!(second.child_args(None, Some(COPY), None).is_err());
        for launch in [primary, second] {
            for profile in [None, Some(PROFILE)] {
                for restore in [None, Some(COPY)] {
                    if launch.secondary && profile.is_none() && restore.is_some() {
                        continue;
                    }
                    let position = Some((-1920, 0));
                    let args = launch.child_args(profile, restore, position)?;
                    if profile.is_some() {
                        assert_eq!(&args[..2], ["--profile-id", PROFILE]);
                    }
                    if restore.is_some() {
                        let offset = if profile.is_some() { 2 } else { 0 };
                        assert_eq!(&args[offset..offset + 2], ["--restore-id", COPY]);
                    }
                    assert_eq!(
                        args.iter().any(|arg| arg == "--profile-screen=-1920,0"),
                        !launch.secondary && restore.is_none()
                    );
                    let child = parse(&args.iter().map(String::as_str).collect::<Vec<_>>())?;
                    assert!(child.light && child.inherited_light && !child.uses_light_default());
                    assert!(child.manual && child.suspend_gpu && child.accepts(profile.is_some()));
                    assert_eq!(child.secondary, launch.secondary);
                    assert_eq!(child.standard, launch.secondary && profile.is_none());
                    if launch.secondary {
                        assert!(!child.accepts(profile.is_none()));
                    }
                    for next in [None, Some(PROFILE)] {
                        assert_eq!(
                            child.child_args(next, None, position)?,
                            launch.child_args(next, None, position)?
                        );
                    }
                }
            }
        }
        Ok(())
    }

    #[test]
    fn inherited_light_accepts_only_canonical_child_commands() -> Result<()> {
        let manual = "--manual-start";
        let gpu = "--no-gpu-monitor";
        let strict = "--require-secondary";
        let marker = INHERIT_LIGHT;
        for bad in [
            vec![marker],
            vec![manual, marker],
            vec![gpu, marker],
            vec![manual, gpu, marker],
            vec![gpu, manual, marker, marker],
            vec![gpu, manual, "--INHERIT-LIGHT"],
            vec![gpu, manual, "--inherit-light=1"],
            vec![gpu, manual, marker, "--unknown"],
            vec!["--light", gpu, manual, marker],
            vec![strict, gpu, manual, marker],
            vec!["--open-standard", strict, gpu, manual, marker],
            vec!["--profile-id", "broken", gpu, manual, marker],
            vec!["--restore-id", "broken", gpu, manual, marker],
            vec![
                "--profile-id",
                PROFILE,
                "--profile-id",
                PROFILE,
                gpu,
                manual,
                marker,
            ],
            vec!["--restore-id", COPY, strict, gpu, manual, marker],
            vec![
                "--profile-screen=0,0",
                "--profile-screen=0,0",
                gpu,
                manual,
                marker,
            ],
            vec![
                "--profile-id",
                PROFILE,
                "--profile-screen=0,0",
                strict,
                gpu,
                manual,
                marker,
            ],
            vec![
                "--restore-id",
                COPY,
                "--profile-screen=0,0",
                gpu,
                manual,
                marker,
            ],
        ] {
            assert!(parse(&bad).is_err(), "{bad:?}");
        }
        let ordinary = parse(&[gpu, manual])?;
        assert!(!ordinary.light && !ordinary.inherited_light);
        assert_eq!(ordinary.child_args(None, None, None)?, [gpu, manual]);
        Ok(())
    }

    #[test]
    fn secondary_profile_and_restored_copy_keep_passive_flags_across_reopens() -> Result<()> {
        let launch = parse(&["--profile-id", PROFILE, "--require-secondary"])?;
        assert!(launch.accepts(true) && !launch.accepts(false));
        assert!(launch.secondary && launch.manual && launch.suspend_gpu && !launch.standard);
        for copy in [None, Some(COPY)] {
            let args = launch.child_args(Some(PROFILE), copy, Some((-1080, -473)))?;
            assert_eq!(&args[..2], ["--profile-id", PROFILE]);
            let tail = if copy.is_some() {
                assert_eq!(&args[2..4], ["--restore-id", COPY]);
                &args[4..]
            } else {
                &args[2..]
            };
            assert_eq!(
                tail,
                ["--require-secondary", "--no-gpu-monitor", "--manual-start"]
            );
            assert_eq!(
                Launch::parse(&args.into_iter().map(OsString::from).collect::<Vec<_>>())?,
                launch
            );
        }
        Ok(())
    }

    #[test]
    fn standard_profile_is_an_explicit_exact_request_only() -> Result<()> {
        let parent = parse(&["--profile-id", PROFILE, "--require-secondary"])?;
        let args = parent.child_args(None, None, Some((1920, 0)))?;
        assert_eq!(args, STANDARD);
        let child = parse(&STANDARD)?;
        assert!(child.accepts(false) && !child.accepts(true));
        assert!(child.secondary && child.manual && child.suspend_gpu && child.standard);
        assert!(child.child_args(None, Some(COPY), None).is_err());
        assert_eq!(
            child.child_args(Some(PROFILE), None, None)?,
            parent.child_args(Some(PROFILE), None, None)?
        );
        for args in [
            vec!["--open-standard"],
            vec!["--open-standard=1"],
            vec!["--open-standard", "--manual-start"],
            vec!["--open-standard", "--require-secondary"],
            vec!["--open-standard", "--manual-start", "--require-secondary"],
            vec![
                "--open-standard",
                "--require-secondary",
                "--manual-start",
                "--no-gpu-monitor",
            ],
            vec![
                "--open-standard",
                "--require-secondary",
                "--manual-start",
                "--restore-id",
                COPY,
            ],
            vec![
                "--profile-id",
                PROFILE,
                "--open-standard",
                "--require-secondary",
                "--manual-start",
            ],
        ] {
            assert!(parse(&args).is_err());
        }
        assert!(!parse(&["--require-secondary"])?.accepts(false));
        assert!(!parse(&["--require-secondary", "--manual-start"])?.accepts(false));
        Ok(())
    }

    #[test]
    fn ordinary_launches_preserve_display_preferences_and_explicit_gpu_opt_out() -> Result<()> {
        let normal = parse(&[])?;
        assert_eq!(normal, Launch::default());
        assert!(normal.accepts(false) && normal.accepts(true));
        assert_eq!(normal.child_args(None, None, None)?, ["--manual-start"]);
        assert_eq!(
            normal.child_args(Some(PROFILE), None, Some((-1080, -473)))?,
            [
                "--profile-id",
                PROFILE,
                "--profile-screen=-1080,-473",
                "--manual-start"
            ]
        );
        assert_eq!(
            normal.child_args(None, Some(COPY), None)?,
            ["--restore-id", COPY]
        );
        let manual = parse(&["--manual-start"])?;
        assert!(manual.manual && !manual.secondary && !manual.suspend_gpu);
        let no_gpu = parse(&["--no-gpu-monitor"])?;
        assert!(no_gpu.suspend_gpu && !no_gpu.manual && !no_gpu.secondary);
        assert_eq!(
            no_gpu.child_args(None, None, None)?,
            ["--no-gpu-monitor", "--manual-start"]
        );
        assert_eq!(
            no_gpu.child_args(None, Some(COPY), None)?,
            ["--restore-id", COPY, "--no-gpu-monitor"]
        );
        Ok(())
    }
}
