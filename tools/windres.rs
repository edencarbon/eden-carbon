// GNU windres forwards -I to a preprocessor without quoting spaces.
// Run the preprocessor in the resource directory with a relative input name.
use std::{env,ffi::OsString,path::PathBuf,process::{Command,exit}};
fn main() {
    let mut args: Vec<OsString> = env::args_os().skip(1).collect();
    let compiler=env::current_exe().unwrap().parent().unwrap().join("../w64devkit/bin/windres.exe");
    let mut cmd=Command::new(compiler);
    if let Some(i)=args.iter().position(|v|v=="--include-dir") {
        let dir=PathBuf::from(&args[i+1]);
        if dir.is_absolute() {
            cmd.current_dir(&dir);
            args[i+1]=".".into();
            if let Some(j)=args.iter().position(|v|v=="--input"){
                if let Ok(rel)=PathBuf::from(&args[j+1]).strip_prefix(&dir){args[j+1]=rel.as_os_str().into();}
            }
        }
    }
    exit(cmd.args(args).status().expect("windres.exe").code().unwrap_or(1));
}
