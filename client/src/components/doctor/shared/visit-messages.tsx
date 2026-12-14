"use client";
import { useState } from "react";
import { photoPreview, visitThread, type VisitThread } from "@healos/shared";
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
                {m.photoKey && (
                  <SharedPhoto visitId={id} photoKey={m.photoKey} />
                )}
                {m.reportId && (
                  <SharedReport visitId={id} reportId={m.reportId} />
                )}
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

function SharedReport({
  visitId,
  reportId,
}: {
  visitId: string;
  reportId: string;
}) {
  const [report, setReport] = useState<{
    title: string;
    findings?: string;
    results: { name: string; value: string; unit?: string }[];
  }>();
  const [status, setStatus] = useState<"loading" | "error">();
  return (
    <span className="block space-y-1">
      <button
        type="button"
        className="font-semibold text-primary"
        disabled={status === "loading"}
        onClick={() => {
          if (report) {
            setReport(undefined);
            return;
          }
          setStatus("loading");
          void apiClient
            .get("/appointments/" + visitId + "/thread/reports/" + reportId)
            .then((response) => {
              setReport(response.data);
              setStatus(undefined);
            })
            .catch(() => setStatus("error"));
        }}
      >
        {report ? "Close shared report" : "View shared report"}
      </button>
      {status === "error" && (
        <span role="alert" className="block">
          The report is unavailable.
        </span>
      )}
      {report && (
        <span className="block rounded border p-2">
          <strong className="block">{report.title}</strong>
          {report.findings && <span className="block">{report.findings}</span>}
          {report.results.map((result, index) => (
            <span key={index} className="block">
              {result.name} · {result.value} {result.unit}
            </span>
          ))}
        </span>
      )}
    </span>
  );
}

function SharedPhoto({
  visitId,
  photoKey,
}: {
  visitId: string;
  photoKey: string;
}) {
  const [uri, setUri] = useState<string>();
  const [status, setStatus] = useState<"loading" | "error">();
  return (
    <span className="block space-y-1">
      <button
        type="button"
        className="font-semibold text-primary"
        disabled={status === "loading"}
        onClick={() => {
          if (uri) {
            setUri(undefined);
            return;
          }
          setStatus("loading");
          void apiClient
            .get("/appointments/" + visitId + "/thread/photos/" + photoKey)
            .then((response) => {
              setUri(
                "data:image/jpeg;base64," +
                  photoPreview.parse(response.data).jpeg,
              );
              setStatus(undefined);
            })
            .catch(() => setStatus("error"));
        }}
      >
        {uri ? "Close photo" : "View shared photo"}
      </button>
      {status === "error" && (
        <span role="alert" className="block">
          Photo unavailable.
        </span>
      )}
      {uri && (
        <img className="max-w-full rounded" alt="Shared photo" src={uri} />
      )}
    </span>
  );
}
