# Local agent teams

[Italiano](DELEGATION.md) · [Data and privacy](../PRIVACY.md)

Open **Agents → Team** for tasks that depend on each other. You choose each assignment, check its input and decide which finished answers to pass along. For a single reply, start with [Agents → Profiles](AGENTS-GUIDE.md). Both options work without NVIDIA NOCA.

Under **Work plan**, choose a GGUF for the project. This leaves your chat service connected. You can save the plan before selecting a model. Choose **New team** to make a plan. **New task** opens a separate assignment.

## Try a three-step plan

Start with a short project note that describes a fictional film shoot. Select a GGUF text model before you run the first assignment.

1. Choose **New team** and set a shared goal such as “Make a three-shot plan for a 30-second film.” Keep a researcher, reviewer and coordinator.
2. Select the researcher. Ask for three shots grounded in the note. For the reviewer, request a check against the available equipment. Ask the coordinator for the final numbered list.
3. Open the dependency controls. The reporting line sets who coordinates an assignment. A dependency sets which work must finish before the next task becomes available. Make the reviewer wait for research, then make the coordinator wait for review. EDEN blocks circular relationships.
4. Choose **Save plan**. The saved plan stays idle. Select the research assignment, attach the note, open **Preview assignment** and check the profile, model, permissions and full text. Confirm this assignment only.
5. After it finishes, open the review assignment. Read the result and choose **Include this result** if it should be shared. Confirm the preview. Repeat for the coordinator, selecting the results needed for the final list.
6. Read the final answer and save a report as a note. Your source note stays unchanged.

## Set a shared token budget

When you create a team, EDEN copies the current project budget into **Team budget in tokens**. You can edit that total before saving. It covers the inputs and replies of every assignment, including retries. Each assignment also keeps its own limit.

Open the totals on the team page to see how many tokens the model reported, how many EDEN has reserved for queued or running work and how many it is holding after an incomplete or inconsistent count. For instance, if 603 tokens were measured and 167 are held, a budget of 900 leaves 130 available.

Before generation, EDEN counts the full input with the local tokenizer and checks that the maximum reply will fit. If a team lacks tokens, wait for a reservation to clear or select **Raise budget** and save. Select **Resume** separately to restart a paused job. After work has started, create a copy to use a lower limit. Existing teams without a shared budget keep their individual limits. Copy a team that has already run to start tracking a fresh total.

## Make changes safely

- Save edits before leaving the view. If the note or input changes between preview and confirmation, review the new text. A confirmed task keeps a copy of the input it received.
- An assignment can use the project model or the model chosen by its profile. If an assigned model is missing, choose an available one explicitly.
- Review dependencies when a task stops. Partial, canceled and failed outputs cannot be handed to the next agent. Resuming regenerates an answer from the approved input. Use **Ctrl+Shift+X** to stop active work globally.
- To revise a goal after starting, create a copy of the plan. Copies discard links to earlier jobs. A backup restores the plan without restarting jobs or carrying over approvals.

## Current limits

The local queue runs one task at a time. Completing a dependency makes the next assignment available for review. These assignments receive text only. They have no shell, external services, camera, desktop or autonomous tool access. Limits of 512,000 bytes for the plan and 256,000 bytes for queued input apply. The model context may require a smaller prompt.
