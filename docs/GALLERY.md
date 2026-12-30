# Terra · EDEN Carbon in 10 screenshots

[EDEN Carbon](../README.md) · [Italiano](GALLERY.it.md) · [First steps](FIRST-STEPS.md) · [0.5.17 release](https://github.com/edencarbon/eden-carbon/releases/tag/v0.5.17)

[Local chat](#local-chat) · [Model Hub](#model-hub) · [Context](#context) · [Arena](#arena) · [Workflows](#workflows) · [Studio](#studio)

**Terra** is a sample photography project. Follow it from a question about a lighthouse at sunset to a poster for the exhibition. These screens show the 0.5.17 interface with the Lime accent. Conversations, model states, timings and token counts are illustrative.

## Local chat

**01 / Blue hour.** Sunset is at 19:35. The photographer wants three pictures of a lighthouse before the sky goes dark. Chat lays out the shots in a table and shows the thinking time beside the reply. A follow-up about fog is still in the composer.

![A three-shot plan for blue hour with the conversation list, thinking time and an unsent draft](gallery/chat-en.png)

**02 / Time-lapse.** How many photos fit into 15 seconds at 24 frames per second? The Python example works out the interval for half an hour of shooting. Use **Copy code** to take the function with you.

![A Python reply that calculates 360 photos at five-second intervals](gallery/code-en.png)

[Chat, profiles and memory](CHAT-AND-PROFILES.md) · [Back to the tour](#terra--eden-carbon-in-10-screenshots)

## Model Hub

**03 / Home.** Start a new conversation in Terra. The model picker shows the selected GGUF. Below it, the Basalt button shows the context for the next launch.

![Home with the lime wave, the Terra project and a Basalt launch set to 100,000 tokens](gallery/home-en.png)

**04 / Local files.** Filter the library for vision models to work with a photograph. Select a model to see its size, open a chat or check the file.

![Model Hub with four local entries and a vision model selected](gallery/hub-en.png)

[Choosing a model](MODELS.md) · [Voice and vision](VOICE-AND-VISION.md)

## Context

**05 / Before loading.** Choose **Load** to reuse the last successful Basalt settings. Open the arrow to change startup tokens and reasoning. Here the photographer selects **128K** and checks the memory estimate before loading.

![The expanded Load menu shows 128K startup tokens and High reasoning](gallery/picker-en.png)

**06 / After loading.** The 128K window holds **131,072 tokens**. Reserving 4,096 for the reply leaves up to 126,976 for input and history. **1,048,576** is the model maximum for this example. The window you can load depends on your hardware.

![Project settings separate the loaded context, model maximum and reply allowance](gallery/parameters-en.png)

[Local assistant settings](local-assistant.md) · [Changes in 0.5.17](../CHANGELOG.md#0517)

## Arena

**07 / Blind comparison.** Two models write the opening of a night sky guide from the same prompt. Rate both drafts, then reveal which model wrote each one.

![Model Arena shows two anonymous replies rated four and five stars](gallery/arena-en.png)

[Comparisons and backups](../README.md#comparisons-and-backups)

## Workflows

**08 / Research with sources.** In Node studio, the research agent has access to selected notes and a search tool. The path to the Markdown report includes a source check and a pause for human review.

![Eight connected nodes with the research agent selected and its settings on the right](gallery/flows-en.png)

[Build a workflow](AUTOMATIONS.md)

## Studio

**09 / Storyboard.** On Canvas, connect the location and lighting notes to the central idea. The two branches on the right describe the sequence and the print.

![Five connected cards map out a night photography series on Canvas](gallery/canvas-en.png)

**10 / Exhibition poster.** The cover for *Terra · After dark* uses a lime globe on a dark background. The title is a separate text layer, so you can change it without redrawing the globe.

![Creative studio with the Terra poster, a 50-layer list and text controls](gallery/studio-en.png)

[Creative studio](../README.md#creative-studio) · [Back to the tour](#terra--eden-carbon-in-10-screenshots) · [EDEN Carbon](../README.md)
