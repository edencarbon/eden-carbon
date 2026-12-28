# Third-party notices

The [MIT license](LICENSE) covers original EDEN Carbon code. The repository refers to separately licensed libraries, components, services and models. Their names identify compatibility and sources. No vendor affiliation is claimed.

## Local test package

Each package build produces **inventory.json** with versions, sources, integrity data where available and notice references. **licenses.txt** contains the corresponding texts. Both files are installed beside the application. This inventory includes some build helpers. It excludes user content and software that is acquired independently.

- [llama.cpp b13665](https://github.com/ggml-org/llama.cpp/releases/tag/b13665) supplies the CPU engine and the Vulkan backend. Retain the MIT license, the JSON library notice and the LLVM OpenMP license in the engine directory.
- The Windows application uses [Tauri](https://github.com/tauri-apps/tauri), Rust, [SQLite](https://www.sqlite.org/copyright.html), MinGW-w64 runtime components and the Microsoft [WebView2 SDK](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3800.47) loader. Its SDK license and notices are included in the generated collection. The separately installed [WebView2 Runtime](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution) and Visual C++ Redistributable use Microsoft's own terms.
- The UI includes React, CodeMirror, React Flow, Graphology, Three.js, Fabric.js, Lucide icons, Inter variable fonts under the SIL Open Font License and other packages from the lockfile. Refer to the inventory and the original notices for attribution.
- The Windows test installer uses [NSIS](https://nsis.sourceforge.io/License) with zlib compression. Its COPYING file is included in the generated notices.
- The optional HTTPS listener uses [rustls](https://github.com/rustls/rustls), [rustls-cng](https://github.com/rustls/rustls-cng) under the [Apache 2.0 option](https://www.apache.org/licenses/LICENSE-2.0) and [AWS-LC](https://github.com/aws/aws-lc). The inventory includes separate notices for the Rust bindings, the upstream C library and its Fiat code.

## MPL source availability

The following unmodified packages are available as source under [Mozilla Public License 2.0](https://www.mozilla.org/en-US/MPL/2.0/). The links point to the exact source archives for the current lockfile. Their checksums are recorded in [Cargo.lock](src-tauri/Cargo.lock) and the generated inventory.

- [cssparser 0.38.0](https://static.crates.io/crates/cssparser/cssparser-0.38.0.crate)
- [cssparser-macros 0.7.1](https://static.crates.io/crates/cssparser-macros/cssparser-macros-0.7.1.crate)
- [dtoa-short 0.3.5](https://static.crates.io/crates/dtoa-short/dtoa-short-0.3.5.crate)
- [option-ext 0.2.0](https://static.crates.io/crates/option-ext/option-ext-0.2.0.crate)
- [selectors 0.41.0](https://static.crates.io/crates/selectors/selectors-0.41.0.crate)

Refer to the [Mozilla distribution FAQ](https://www.mozilla.org/en-US/MPL/2.0/FAQ/) when reviewing changes to these packages. Preserve applicable notices and check that source links and checksums still match before distributing a new version.

## Optional components

No model weights, Whisper binaries, CUDA package, GPU driver, Python environment, PyTorch wheel, FFmpeg binary, NOCA executable, Ubuntu installation, Docker image or paid service entitlement is distributed in this source repository. Their publishers have separate terms. Check the precise file and version in [components.json](src-tauri/components.json), [cuda.json](src-tauri/cuda.json) or the model card. A catalog label is a publisher description, not a grant of rights or a compatibility guarantee. Observe restrictions on use, access and redistribution.

[Local voice](docs/VOICE-AND-VISION.md) offers the optional [whisper.cpp](https://github.com/ggml-org/whisper.cpp) Windows CLI, [Whisper weights](https://huggingface.co/ggerganov/whisper.cpp), the [Kokoro ONNX conversion and voice data](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX), and a CPU environment including Python, ONNX Runtime and eSpeak NG. EDEN lists each file, source, digest and declared license in the component review. These downloads are separate from the Windows installer. Windows voices depend on the language packs installed on the user's PC.

Optional semantic search uses [Multilingual E5 Small](https://huggingface.co/intfloat/multilingual-e5-small). The [Q8_0 conversion by cstr](https://huggingface.co/cstr/multilingual-e5-small-GGUF/tree/178420da727e544c2689e89b6648b205ad176eda) is listed as MIT in the component manifest. The model is a separate download. See the [local assistant guide](docs/local-assistant.md) for import and removal of the local index.

Creative generation is optional. The preview does not include ComfyUI or the Stable Diffusion and Wan model files. The [generation guide](docs/GENERATION.md) identifies the external components, the supported recipes and their publishers. Review each selected archive, model card and applicable license before downloading, using or sharing it. A model license does not apply to every other package in its workflow.

This inventory supports review. It does not certify third-party compliance, privacy compliance, trademark clearance or readiness to publish an executable.
