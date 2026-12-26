# Generate images and short clips on your PC

**Creative studio → Generate** connects to a dedicated ComfyUI instance on Windows. The integration is experimental. Use your own trusted ComfyUI installation. You start the service yourself. EDEN can verify model files you already have or download the selected files from Hugging Face with your approval.

Both recipes still require a test with the real model files in this development preview. Models need working memory beyond their size on disk. The preliminary resource check cannot limit the memory used by a separate ComfyUI process.

## What you can create

| Output | Recipe | Required files | Export |
| --- | --- | --- | --- |
| Image | Stable Diffusion 1.5 | One checkpoint, about 4.27 GB | PNG or a layer in Images |
| Silent clip | Wan 2.1 T2V 1.3B | Diffusion model, text encoder and VAE, about 9.83 GB combined | 17 or 33 frames at 16 fps, as a ZIP of PNG files or WebM with FFmpeg |

The image recipe uses [Comfy-Org’s Stable Diffusion 1.5 files](https://huggingface.co/Comfy-Org/stable-diffusion-1.5/tree/9cfd069101959ca3828bf9c04a4419870832b74f). The clip recipe uses [Comfy-Org’s Wan 2.1 files](https://huggingface.co/Comfy-Org/Wan-2.1/tree/ddc3310a3aea914622253a6ef0f14b114ef62f3d). These links point to the revisions selected by EDEN. Review the model cards and terms before downloading files.

Install FFmpeg from **Components** before starting if you want to edit a clip directly in **Video and audio**. Frame export works without FFmpeg.

## Optional Windows package

If you already run a compatible dedicated ComfyUI service, skip this section.

1. Open **Components → ComfyUI** or **Prepare ComfyUI** in the generation setup. Compare your system with the requirements for the [official portable packages](https://github.com/Comfy-Org/ComfyUI/releases/tag/v0.50.0). EDEN lists two NVIDIA variants and experimental packages for AMD and Intel. Hardware compatibility still needs to be checked on your PC.
2. Select one Windows x64 archive and review the source, exact size and SHA-256. After you confirm, you can follow the transfer in **Downloads**. The archive takes 1.40–1.98 GB, depending on the package.
3. Return to the same selection and choose **Export archive**. Select a local folder with space for a second copy, the extracted runtime and the model files. EDEN checks the archive before exporting it. It keeps its cached copy and leaves existing files alone.
4. Open the **Startup guide** for the selected package. Extract it into an empty folder with a trusted 7z utility. Start the dedicated service yourself using the proposed command for your chosen port. EDEN never runs the downloaded software. Use the same port when checking your connection.

Choosing a package does not select or download any model. Keep the two approvals separate.

If you change the port in **Generate**, the startup guide in **Components** uses that port while your preparation is active. Return to your draft to check the connection. You will need to confirm again after changing the port, model selection or transfer state. If the service switches between CPU and GPU during review, repeat verification before generating.

If Windows closes while a transfer is finishing, choose **Downloads → Check local copy** on the paused or failed entry. EDEN can verify a complete file while offline. A partial file that still needs bytes must be resumed online.

## Prepare the models

1. Choose **Image** or **Video**. Open **ComfyUI model files** and review the names, sources, licence and SHA-256 values.
2. Select **Check model files only** and choose the `models` folder. This step works before you start ComfyUI. If all files match, skip the download.
3. For missing files, select **Download to EDEN**. Review the selection and available space. This uses the network and discloses your IP address and file requests to the host. Downloads continue after you close the dialog. You can pause or cancel them from **Downloads**.
4. Choose **Copy to ComfyUI** after the downloads finish. Select the destination `models` folder. EDEN checks the files and preserves existing ones. It keeps its own verified copy, so plan for about 8.54 GB for an image setup or 19.66 GB for a video setup across the two destinations. You can also supply matching files yourself.

A successful file check confirms the file contents. A separate service check is required for generation.

## Check the connection

1. Select **Image** or **Video** and open **Check ComfyUI**. The setup panel shows the required version, startup options, model filenames, source revision, licence and SHA-256 values.
2. Use a dedicated ComfyUI 0.50.0 instance on this PC. Bind it to `127.0.0.1`, normally on port `8188`. The required options are `--disable-all-custom-nodes`, `--offline` and `--disable-metadata`. Enter just the port number in EDEN.
3. Check that the selected model files are in the listed subfolders. Duplicates, incompatible files and unsupported node configurations can prevent verification.
4. Authorize the check and select the parent `models` directory in the Windows picker. EDEN verifies the required files locally and asks ComfyUI about its configuration and available nodes. Your prompt stays in EDEN at this stage.

The EDEN **Local-only** privacy setting also blocks loopback services. The ComfyUI `--offline` option is separate and stays required. A check covers one request within ten minutes.

## Review and save

Write a short description, select dimensions and choose the number of frames for video. **Generation settings** includes an optional negative prompt, steps, guidance and a seed. Use plain text. Links, embedding references and complex prompt weighting are restricted.

Select **Review and generate** to inspect the exact text, settings and destination. Only **Send and generate** submits the job. Keep the queue empty before starting. If you cancel, EDEN tries to stop your specific job. Check the ComfyUI queue if it continues. Closing a Windows picker may require a separate click.

Save the result before changing tabs or projects. **Add as layer** sends an image to the project's composition, which may autosave. **Save and edit** saves a WebM and opens it in the video editor. EDEN releases its in-memory preview when you leave. ComfyUI may keep its own files and prompt history even after cancellation, disconnection or deletion of the preview.
