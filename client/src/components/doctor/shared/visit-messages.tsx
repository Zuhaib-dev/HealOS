"use client";
import { useState } from "react";
import { visitThread, type VisitThread } from "@healos/shared";
import apiClient from "@/lib/api-client";

export function VisitMessages({ id }: { id: string }) {
  const [thread, setThread] = useState<VisitThread>();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function load(send: boolean) {
    setBusy(true);
    setError(false);
    try {
      const path = "/appointments/" + id + "/thread";
      const result =
        send && thread
          ? await apiClient.post(path, { key: thread.key, text: draft.trim() })
          : await apiClient.get(path);
      const data = visitThread.parse(result.data);
      if (data.id !== id) throw Error();
      setThread(data);
      if (send) setDraft("");
    } catch {
      setError(true);
      setThread(undefined);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 text-sm whitespace-normal">
      <button
        type="button"
        className="font-semibold text-primary"
        disabled={busy}
        onClick={() => void load(false)}
      >
        {thread ? "Refresh" : "Messages"}
      </button>
      {error && (
        <p role="alert">Unable to confirm. Check messages before retrying.</p>
      )}
      {thread && (
        <div className="w-64 max-w-full space-y-2 rounded-xl border p-3">
          <p>Latest 30 messages</p>
          <div className="max-h-64 space-y-3 overflow-y-auto">
            {thread.messages.map((m, i) => (
              <p key={i} className="whitespace-pre-wrap break-words">
                <strong className="block text-xs">
                  {m.author === "DOCTOR" ? "You" : "Patient"} ·{" "}
                  {new Date(m.sent).toLocaleString()}
                </strong>
                {m.text}
              </p>
            ))}
          </div>
          <textarea
            className="w-full rounded border p-2"
            autoComplete="off"
            spellCheck={false}
            aria-label="Reply to patient"
            placeholder="Reply to patient"
            value={draft}
            maxLength={1000}
            disabled={busy}
            onChange={(e) => setDraft(e.target.value)}
          />
          <div className="flex justify-between">
            <button
              type="button"
              disabled={busy || !draft.trim()}
              className="font-semibold text-primary"
              onClick={() => void load(true)}
            >
              Send reply
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setDraft("");
                setThread(undefined);
              }}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
