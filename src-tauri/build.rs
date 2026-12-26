fn main() {
    println!("cargo:rerun-if-changed=../dist");
    println!("cargo:rerun-if-changed=resources/engine");
    // The pinned x64 GNU toolchain uses a self-contained Rust CRT. Its
    // winpthreads exposes time64 nanosleep under the original POSIX name;
    // w64devkit's newer headers inline calls to nanosleep64 in AWS-LC.
    // Both have i64 seconds and i32 nanoseconds at offset 8 on this ABI.
    // Use one CRT. Do not mix in w64devkit's separate UCRT pthread library.
    println!("cargo:rerun-if-env-changed=EDEN_GNU_TIME64_ALIAS");
    if std::env::var("TARGET").as_deref() == Ok("x86_64-pc-windows-gnu")
        && std::env::var("EDEN_GNU_TIME64_ALIAS").as_deref() == Ok("1")
    {
        println!("cargo:rustc-link-arg=-Wl,-u,nanosleep,--defsym,nanosleep64=nanosleep");
    }
    tauri_build::build()
}
