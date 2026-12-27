//! All child windows inherit the process's explicit display and GPU limits.
//! Keep the ordinary CLI profile/restore prefix intact for existing shortcuts.
use anyhow::{Result, ensure};
use std::ffi::{OsStr, OsString};

const STANDARD: [&str; 3] = ["--open-standard", "--require-secondary", "--manual-start"];

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct Launch {
    pub(crate) secondary: bool,
    pub(crate) manual: bool,
    pub(crate) suspend_gpu: bool,
    pub(crate) standard: bool,
}

impl Launch {
    pub(crate) fn current() -> Result<Self> {
        Self::parse(&std::env::args_os().skip(1).collect::<Vec<_>>())
    }

    fn parse(args: &[OsString]) -> Result<Self> {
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
        })
    }

    pub(crate) fn accepts(self, isolated: bool) -> bool {
        if self.standard {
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
            return Ok(STANDARD.into_iter().map(String::from).collect());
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
