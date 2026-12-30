# From a goal to a plan

[Italiano](COORDINATOR.it.md) · [Local models](MODELS.md) · [Automations](AUTOMATIONS.md)

Select **Coordinate** on **Home**, in **Agents** or beside the empty message box in **Chat**. The **Coordinator** suggests a next step on your PC. You can review it without a model. Nothing starts automatically.

Already typing a message? Select **Tools** beside the message box, then **Chat → Coordinate** to work on a copy of the text. Attachments and references stay in Chat. You can also press **Ctrl+K** and enter `/coordinate` followed by your goal.

## Ask in your own words

In **Chat**, leave the task set to **Chat** and send a single request. Try **Show me my models**, **Open settings**, **Start NOCA**, or **Create an image of an alpine lake**. You can dictate the same text, review it and press **Enter**. You do not need to memorize a slash command.

EDEN labels recognized local actions before you submit them. They work without loading a model. Choose **Send as text** before pressing **Enter** if you want to discuss a phrase instead. For **Start NOCA**, review the current status. Select **Yes, start** or **No**. If setup is incomplete, EDEN shows the missing components first. An image or video request opens a draft for review.

For other requests, compatible chat models can select a tool from a fixed catalog. Only a complete response in the current chat can display an interactive suggestion. The app supplies local status, checks the destination and handles confirmation. A model cannot supply an executable, address or credential. Suggestions vary by model. Look for an actual status change in EDEN before relying on a result.

For ordinary conversation in this window, open **Tools** beside the message box and turn off **EDEN actions in chat** on the **Chat** tab. EDEN omits the model guide for attachments, very small contexts, long messages, other tasks and live voice calls. For manual servers and cloud APIs, the preview includes the exact guide when used. It consumes part of the context and may count towards API usage.

## Try a sales report

In **Chat**, enter this command and press **Enter**.

```text
/coordinate Analyze the order data and write a two-sentence report. We received 80 orders in April and 100 in May. Give the increase in orders and as a percentage of April’s total.
```

1. Under **Choose how to proceed**, choose **Sequential plan with GGUF**. Review the three steps. A02 compares the data, A05 checks the figures and A06 writes the report. **Ask A01 for a plan** opens a separate assignment for one agent.
2. Select **Edit the plan**. In **Automations**, edit the tasks if needed. To run them, select an installed GGUF model and make sure the queue is running. Each agent receives the goal and its own task. Only the first gets an optional **Source note**. Later agents get the preceding result.
3. Select **Review plan**. Check the model, token budget and instructions. If you approve the steps and sharing between agents, tick the box and select **Run once**. Check the final answer in **Recent runs**. The increase should be **20 orders (25%)**.

## Prepare a NOCA task

- Choose **NOCA plan → Review NOCA plan**. The goal opens in an editable Chat card. You can check the local requirements before requesting a preview. Use **Back to NOCA plan** after setup. Credentials do not belong in the goal.
- Choose **NOCA virtual screens → Open screens** to check the eight desktop slots. Opening the grid does not start a desktop, transmit input or show a live image. Choose a slot, then use its separate controls. See [NOCA controls](NOCA-CONTROLS.md).

## Continue from a result

Choose **Open as draft** beneath a completed **Chat** reply, a local agent’s text result in **Agents → Jobs**, or a completed step in **Automations → History and results → Recent runs**.

Select **Coordinator**, edit the text and add your next request. For example, ask for a chart caption. Tick **I reviewed the draft text and destination.** Then select **Open in Coordinator**. Only the reviewed text carries over. The original page stays open. No message is sent.

The **Goal** is a temporary draft for this chat. If another draft exists, choose **Resume draft** or **Use new text**. Switching chats or projects clears the draft. Expand **Project activity** to check existing work or select **Refresh** for Basalt team progress.
