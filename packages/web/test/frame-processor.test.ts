import { assert } from "@esm-bundle/chai"
import {
  FrameProcessor,
  FrameProcessorEvent,
  FrameProcessorOptions,
  defaultFrameProcessorOptions,
} from "../src/frame-processor"
import { Message } from "../src/messages"

const FRAME_SAMPLES = 512
const MS_PER_FRAME = FRAME_SAMPLES / 16

/**
 * Builds a FrameProcessor whose model returns the given speech probabilities
 * one frame at a time, and collects every event except FrameProcessed.
 */
function processorFor(options: Partial<FrameProcessorOptions>) {
  let nextProbability = 0
  const processor = new FrameProcessor(
    async () => ({ isSpeech: nextProbability, notSpeech: 1 - nextProbability }),
    () => {},
    { ...defaultFrameProcessorOptions, ...options },
    MS_PER_FRAME
  )
  processor.resume()

  const messages: Message[] = []
  const handleEvent = (event: FrameProcessorEvent) => {
    if (event.msg !== Message.FrameProcessed) messages.push(event.msg)
  }
  const feed = async (probabilities: number[]) => {
    for (const probability of probabilities) {
      nextProbability = probability
      await processor.process(new Float32Array(FRAME_SAMPLES), handleEvent)
    }
  }
  return { processor, messages, feed }
}

describe("FrameProcessor speech real start", () => {
  it("fires once the segment reaches minSpeechMs of speech", async () => {
    const { messages, feed } = processorFor({
      minSpeechMs: 3 * MS_PER_FRAME,
      redemptionMs: 2 * MS_PER_FRAME,
    })
    await feed([0.9, 0.9, 0.9, 0.9, 0.1, 0.1])
    assert.deepEqual(messages, [
      Message.SpeechStart,
      Message.SpeechRealStart,
      Message.SpeechEnd,
    ])
  })

  it("fires when minSpeechMs is shorter than one frame", async () => {
    // minSpeechMs: 0 turns misfire detection off, so every segment that ends
    // in SpeechEnd is valid speech and should have announced a real start.
    for (const minSpeechMs of [0, MS_PER_FRAME - 1]) {
      const { messages, feed } = processorFor({
        minSpeechMs,
        redemptionMs: 2 * MS_PER_FRAME,
      })
      await feed([0.9, 0.9, 0.1, 0.1])
      assert.deepEqual(
        messages,
        [Message.SpeechStart, Message.SpeechRealStart, Message.SpeechEnd],
        `minSpeechMs: ${minSpeechMs}`
      )
    }
  })

  it("fires when minSpeechMs is lowered below the speech already heard", async () => {
    const { processor, messages, feed } = processorFor({
      minSpeechMs: 10 * MS_PER_FRAME,
      redemptionMs: 2 * MS_PER_FRAME,
    })
    await feed([0.9, 0.9, 0.9])
    processor.setOptions({ minSpeechMs: 2 * MS_PER_FRAME })
    await feed([0.9, 0.1, 0.1])
    assert.deepEqual(messages, [
      Message.SpeechStart,
      Message.SpeechRealStart,
      Message.SpeechEnd,
    ])
  })
})
