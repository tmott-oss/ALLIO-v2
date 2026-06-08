import { describe, it, expect, vi } from "vitest";
import { createSendWithRetry } from "../artifacts/api-server/src/openclaw-telegram-send";

describe("createSendWithRetry — outcome shape", () => {
  it("returns ok=true with sentAt from telegram message.date and deliveredAt from local ack", async () => {
    const telegramSecond = 1_780_000_000;
    const ackInstant = new Date("2026-05-01T10:00:00.000Z");
    const sendMessage = vi.fn().mockResolvedValue({ message_id: 1, date: telegramSecond });

    const send = createSendWithRetry({
      bot: { sendMessage },
      chatId: "chat-1",
      maxRetries: 3,
      baseDelayMs: 1,
      now: () => ackInstant,
    });

    const result = await send("hello");

    expect(result.ok).toBe(true);
    expect(result.sentAt).toBe(new Date(telegramSecond * 1000).toISOString());
    expect(result.deliveredAt).toBe(ackInstant.toISOString());
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith("chat-1", "hello");
  });

  it("falls back to ack instant for sentAt when telegram does not return a usable date", async () => {
    const ackInstant = new Date("2026-05-01T11:00:00.000Z");
    const send = createSendWithRetry({
      bot: { sendMessage: vi.fn().mockResolvedValue(undefined) },
      chatId: "c",
      maxRetries: 1,
      baseDelayMs: 1,
      now: () => ackInstant,
    });

    const result = await send("hi");

    expect(result.ok).toBe(true);
    expect(result.sentAt).toBe(ackInstant.toISOString());
    expect(result.deliveredAt).toBe(ackInstant.toISOString());
  });

  it("retries with exponential backoff and eventually succeeds", async () => {
    const ackInstant = new Date("2026-05-01T12:00:00.000Z");
    const sendMessage = vi
      .fn()
      .mockRejectedValueOnce(new Error("temp 1"))
      .mockRejectedValueOnce(new Error("temp 2"))
      .mockResolvedValueOnce({ date: 1_780_000_100 });
    const sleep = vi.fn().mockResolvedValue(undefined);

    const send = createSendWithRetry({
      bot: { sendMessage },
      chatId: "c",
      maxRetries: 4,
      baseDelayMs: 1000,
      sleep,
      now: () => ackInstant,
      logger: { warn: vi.fn(), error: vi.fn() },
    });

    const result = await send("retry-me");

    expect(result.ok).toBe(true);
    expect(result.sentAt).toBe(new Date(1_780_000_100 * 1000).toISOString());
    expect(sendMessage).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenNthCalledWith(1, 1000);
    expect(sleep).toHaveBeenNthCalledWith(2, 2000);
  });

  it("returns ok=false (no timestamps) after exhausting all retries", async () => {
    const sendMessage = vi.fn().mockRejectedValue(new Error("permanent"));
    const sleep = vi.fn().mockResolvedValue(undefined);

    const send = createSendWithRetry({
      bot: { sendMessage },
      chatId: "c",
      maxRetries: 3,
      baseDelayMs: 5,
      sleep,
      logger: { warn: vi.fn(), error: vi.fn() },
    });

    const result = await send("nope");

    expect(result).toEqual({ ok: false });
    expect(sendMessage).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });
});
