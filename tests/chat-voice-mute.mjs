import assert from 'node:assert/strict'

// Only the isolated chat bridge supplies input, output and native replies.
export async function chatVoiceMuteScenario(page, expect, { composer, report, cmd, counts, begin, phase, clear }) {
  const mute = composer.locator('[data-voice-mute]')
  const resume = composer.locator('[data-voice-resume]')
  const end = composer.locator('[data-voice-end]')
  const interrupt = composer.locator('[data-voice-interrupt]')
  const again = composer.locator('[data-voice="call"]')
  const pending = () => expect.poll(async () => (await report()).pending).toBe(true)
  const since = (before, after) => after.calls.slice(before.calls.length)

  async function paused(before, turns = 0) {
    await phase('muted')
    await expect(resume).toBeEnabled()
    await expect(end).toBeEnabled()
    await counts('tracks', 0)
    await counts('contexts', 0)
    const after = await report()
    assert.equal(after.playing, false)
    assert.equal(after.session, true)
    assert.equal(after.issued, before.issued)
    assert.equal(after.draft, before.draft)
    for (const key of ['captures', 'cancellations', 'revocations'])
      assert.equal(after.counts[key], before.counts[key], key)
    for (const key of ['recognitions', 'submissions', 'reads', 'plays'])
      assert.equal(after.counts[key], before.counts[key] + turns, key)
  }
  async function restart(before) {
    await resume.click()
    await phase('listening')
    await counts('tracks', 1)
    await expect(resume).toHaveCount(0)
    const after = await report()
    assert.equal(after.counts.captures, before.counts.captures + 1)
    assert.equal(after.issued, before.issued)
  }
  async function stopPending() {
    await cmd('defer', 'stop')
    await mute.click()
    await phase('muting')
    await pending()
    await counts('tracks', 0)
    await expect(resume).toHaveCount(0)
    await expect(end).toBeEnabled()
  }

  // Interrupt a live capture. No new track is allowed before explicit resume.
  await begin()
  await phase('listening')
  await expect(mute).toHaveAccessibleName('Mute microphone')
  const listening = await report()
  await stopPending()
  await cmd('release')
  await paused(listening)
  await restart(listening)

  // Let recognition resolve late, after the stop request has reached the bridge.
  // The fake holds one pending operation at a time, so only recognition waits.
  await cmd('defer', 'recognize')
  await cmd('speak')
  await phase('decoding')
  await expect(mute).toHaveAccessibleName('Discard phrase and mute')
  await pending()
  const decoding = await report()
  await mute.click()
  await phase('muting')
  await expect(resume).toHaveCount(0)
  await expect.poll(async () => since(decoding, await report()).includes('voice.stop')).toBe(true)
  await cmd('release')
  await paused(decoding)
  await restart(decoding)

  // Once a turn has been sent, mute only suppresses its next recording.
  // Both the pending synthesis and the current playback must finish normally.
  for (const stage of ['thinking', 'preparing', 'reading']) {
    const before = await report()
    await cmd('speak')
    await counts('submissions', before.counts.submissions + 1)
    await phase('thinking')
    await expect(mute).toHaveAccessibleName('Keep mic off')
    if (stage === 'thinking') {
      await mute.press('Enter')
      await expect(end).toBeFocused()
      const accepted = await end.evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter', repeat: true, bubbles: true, cancelable: true,
      })))
      assert.equal(accepted, false)
      await phase('thinking')
    }
    await cmd('defer', 'read')
    await cmd('complete')
    await phase('preparing')
    await pending()
    if (stage === 'preparing') { await mute.click(); await expect(end).toBeFocused() }
    await cmd('release')
    await phase('reading')
    await counts('plays', before.counts.plays + 1)
    if (stage === 'reading') {
      await expect(interrupt).toHaveAccessibleName('Interrupt and speak')
      await expect(mute).toHaveAccessibleName('Keep mic off')
      await mute.click()
      await expect(end).toBeFocused()
    }
    await expect(interrupt).toHaveAccessibleName('Stop reading')
    await expect(composer.locator('.cv-status small')).toHaveText('The microphone will stay off.')
    await expect(resume).toHaveCount(0)
    await expect(end).toBeEnabled()
    const speaking = await report()
    assert.equal(speaking.playing, true)
    assert.equal(speaking.counts.tracks, 0)
    assert.equal(since(before, speaking).includes('voice.stop'), false)
    if (stage === 'reading') await interrupt.click()
    else await cmd('ended')
    await paused(before, 1)
    if (stage !== 'reading') await restart(before)
  }

  // Losing focus revokes even a paused grant.
  const muted = await report()
  await cmd('blur')
  await clear()
  await expect(resume).toHaveCount(0)
  await counts('revocations', muted.counts.revocations + 1)
  await counts('captures', muted.counts.captures)

  // End the call without ever turning the microphone back on.
  await begin()
  await phase('listening')
  const manual = await report()
  await mute.click()
  await paused(manual)
  await end.focus()
  await page.keyboard.down('Enter')
  await clear()
  // Focus returns to Call while Enter can still be repeating. A repeat is
  // not a fresh request to inspect voices or open another consent dialog.
  await expect(again).toBeFocused()
  await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')
  await expect(page.locator('.cv-review')).toHaveCount(0)
  assert.equal(since(manual,await report()).includes('voice.inventory'), false)
  await counts('revocations', manual.counts.revocations + 1)
  await counts('captures', manual.counts.captures)

  // Silence is not a lease extension. Do not start listening after expiration.
  await cmd('expiry', 2)
  await begin()
  await phase('listening')
  const timed = await report()
  await mute.click()
  await paused(timed)
  await clear()
  await counts('revocations', timed.counts.revocations + 1)
  await counts('captures', timed.counts.captures)
  await cmd('expiry', 1200)

  // Esc also works while waiting for a stop acknowledgement. Its late
  // arrival cannot resume listening or submit a turn.
  await begin()
  await phase('listening')
  const last = await report()
  await stopPending()
  await page.keyboard.press('Escape')
  await cmd('release')
  await clear()
  await counts('revocations', last.counts.revocations + 1)
  await counts('captures', last.counts.captures)
  await counts('submissions', last.counts.submissions)
  assert.deepEqual((await report()).faults, [])
}
