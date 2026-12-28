# Generate images and short clips on your PC

On **Home**, choose **Image** or **Video**, describe the scene and select **Generate image** or **Generate video**. This opens a draft in **Creative studio → Generate**. ComfyUI is the Windows program that creates the result on your PC. Choose the path that fits your setup.

- **First time** walks you through getting ComfyUI, preparing the model files and choosing how to start the program.
- **Start from EDEN** lets you review and start a trusted copy of ComfyUI Windows Portable that you have already extracted.
- **Service already running** takes you straight to the connection check. Use this path with a dedicated, trusted copy of ComfyUI already running on your PC.

Switching paths keeps your prompt and port. If you visit **Components** or **Downloads**, choose **Back to image** or **Back to video** to resume the draft in this session. EDEN asks separately before downloading files, checking the service and sending your prompt.

The integration is experimental. Both recipes still require a test with the real model files in this development preview. Models need working memory beyond their size on disk. The preliminary resource check cannot limit the memory used by a separate ComfyUI process.

## What you can create

| Output | Recipe | Required files | Export |
| --- | --- | --- | --- |
| Image | Stable Diffusion 1.5 | One checkpoint, about 4.27 GB | PNG or a layer in Edit images |
| Silent clip | Wan 2.1 T2V 1.3B | Diffusion model, text encoder and VAE, about 9.83 GB combined | 17 or 33 frames at 16 fps, as a ZIP of PNG files or WebM with FFmpeg |

The image recipe uses [Comfy-Org’s Stable Diffusion 1.5 files](https://huggingface.co/Comfy-Org/stable-diffusion-1.5/tree/9cfd069101959ca3828bf9c04a4419870832b74f). The clip recipe uses [Comfy-Org’s Wan 2.1 files](https://huggingface.co/Comfy-Org/Wan-2.1/tree/ddc3310a3aea914622253a6ef0f14b114ef62f3d). These links point to the revisions selected by EDEN. Review the model cards and terms before downloading files.

For a playable WebM, choose **Install FFmpeg** in the video workspace and review the package in **Components**. You can return to your draft while setup finishes. **Save WebM** becomes available when EDEN detects FFmpeg in this profile. Preview and ZIP export work without FFmpeg.

## Optional Windows package

If you already run a compatible dedicated ComfyUI service, skip this section.

1. Open **First time → Prepare ComfyUI** in **Generate** or **Components → ComfyUI**. Compare your system with the requirements for the [official portable packages](https://github.com/Comfy-Org/ComfyUI/releases/tag/v0.50.0). EDEN lists two NVIDIA variants and experimental packages for AMD and Intel. Hardware compatibility still needs to be checked on your PC.
2. Select one Windows x64 archive and review the source, exact size and SHA-256. After you confirm, you can follow the transfer in **Downloads**. The archive takes 1.40–1.98 GB, depending on the package.
3. Return to the same selection and choose **Export archive**. Select a local folder with space for a second copy, the extracted runtime and the model files. EDEN checks the archive before exporting it. It keeps its cached copy and leaves existing files alone.
4. Extract the archive into an empty folder with a trusted 7z utility. Prepare the model files as described below.
5. Choose **Start from EDEN** or start the program yourself. Both paths use the same local setup.

### Start from EDEN

1. Choose **GPU** or **CPU** and a free port. For CPU mode use the NVIDIA package with CPU support. Choose **Choose folder** and select the extracted directory that contains both `python_embeded` and `ComfyUI`. Selecting a folder does not start the program.
2. Check the folder name, device, port and startup command. Only approve a copy you trust. Its Python interpreter runs with your Windows permissions and can access files and the network. The options disable custom nodes, metadata and automatic browser launch. They do not isolate the process.
3. Confirm **Start ComfyUI** within two minutes. When the service is ready, choose **Check model**. If files are missing, use **ComfyUI model files** for the selected image or video recipe. Starting the program does not send the prompt.
4. To stop the copy you started, choose **Stop ComfyUI** and confirm. This interrupts work on that copy. EDEN also stops the process when you switch projects or close the app. It does not stop a service you launched yourself.

If startup fails, check that the package is fully extracted, the device matches the package, and Windows has enough free memory. Choose a different port if another program is already listening there.

### Start manually

In **First time**, expand **Windows package command · GPU**. Enter the port, choose **Copy command** and open PowerShell in the extracted `ComfyUI_windows_portable` folder. Review the command before running it there. For CPU mode open **Prepare ComfyUI → Startup guide** and choose **CPU** instead. Keep the service window open and use the same port when checking the connection.

The portable package includes TAESD preview weights. EDEN asks separately before downloading the Stable Diffusion or Wan model files.

If you change the port in **Generate**, the startup guide in **Components** uses that port while your preparation is active. Return to your draft to check the connection. You will need to confirm again after changing the port, model selection or transfer state. If the service switches between CPU and GPU during review, repeat verification before generating.

If Windows closes while a transfer is finishing, choose **Downloads → Check local copy** on the paused or failed entry. EDEN can verify a complete file while offline. A partial file that still needs bytes must be resumed online.

## Prepare the models

1. Choose **Image** or **Video**. Open **First time → ComfyUI model files** and review the names, sources, licence and SHA-256 values.
2. Select **Check model files only** and choose the `models` folder. This step works before you start ComfyUI. If all files match, choose **Back to Generate**. If EDEN already has every missing file, it selects just those copies. Check the names and approve the copy separately.
3. If a file is missing from both places, choose **Download to EDEN**. The panel separates files to copy, files to download and entries that need attention in **Downloads**. Review the selection and available space. This uses the network and discloses your IP address and file requests to the host. Downloads continue after you close the dialog. You can pause or cancel them from **Downloads**.
4. Choose **Copy to ComfyUI** after the downloads finish. Select the destination `models` folder. EDEN checks the files and preserves existing ones. It keeps its own verified copy, so plan for about 8.54 GB for an image setup or 19.66 GB for a video setup across the two destinations. You can also supply matching files yourself.

A successful file check confirms the file contents. A separate service check is required for generation.

## Check the connection

1. Select **Image** or **Video**, then choose **Check model** for the copy EDEN started or **Service already running** for a separate service. The setup panel shows the required version, model filenames, source revision, licence and SHA-256 values. Expand **Required startup options** to compare the settings.
2. EDEN requires ComfyUI 0.50.0 on this PC, bound to `127.0.0.1` on port `1024`–`65535` (default `8188`). The required options are `--disable-all-custom-nodes`, `--offline` and `--disable-metadata`. For a separate service, enter just the port number in EDEN.
3. Check that the selected model files are in the listed subfolders. Duplicates, incompatible files and unsupported node configurations can prevent verification.
4. Approve the check. For a copy started by EDEN, the app uses the `ComfyUI/models` folder from that installation and verifies that the supervised process owns each connection. For a separate service, select the parent `models` directory in the Windows picker. EDEN verifies the required files locally and asks ComfyUI about its configuration and available nodes. Your prompt stays in EDEN at this stage.

The EDEN **Local only** privacy setting also blocks loopback services. The ComfyUI `--offline` option is separate and stays required. A check covers one request within ten minutes.

## Review and save

With the ComfyUI queue empty, choose a size and describe the scene in plain text (up to 700 characters). For video, set **Frames** to 17 or 33. **Generation settings** includes a negative prompt (up to 350 characters), steps, guidance and a seed. Links, embedding references and complex prompt weighting are restricted.

Select **Review and generate**, check the text and destination, then confirm **Send and generate**. When **Result** appears, inspect the image or press **Play** for video. Drag the **Frame** slider to examine a single frame.

- **Save PNG** saves one still image. **Add as layer** adds it to the project’s composition, which may autosave.
- **Save frames as ZIP** stores 17 or 33 numbered PNG images. Extract the archive to view them individually.
- **Save WebM** uses FFmpeg to turn those frames into one silent video at 16 fps (about 1.06 or 2.06 seconds). Choose **Save and edit** to open it in **Edit video and audio**.

Choose **Image** or **Video** inside **Generate** to change the output format. **Edit images** and **Edit video and audio** open the editors. Switching to an editor manually prompts you before discarding a changed draft or preview or interrupting a job. Cancel to stay in Generate. Save your result before changing projects. If you cancel, check the ComfyUI queue and close any open Windows picker. ComfyUI may retain files and prompt history.
