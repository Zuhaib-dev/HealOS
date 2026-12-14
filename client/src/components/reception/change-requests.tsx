"use client";
import { useState } from "react";
import { isAxiosError } from "axios";
import apiClient from "@/lib/api-client";
type Change = {
  id: string;
  key: string;
  date: string;
  time: string;
  department: string;
  doctor?: string;
  queue?: number;
  moveTo?: string;
};
export function ChangeRequests({ refresh }: { refresh: () => void }) {
  const [items, setItems] = useState<Change[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function load(item?: Change, approve = false) {
    if (
      item &&
      !window.confirm(
        (approve ? "Approve" : "Decline") +
          " this " +
          (item.moveTo ? "date change" : "cancellation") +
          "?",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      if (item) {
        await apiClient.post("/appointments/" + item.id + "/decision", {
          key: item.key,
          approve,
        });
        refresh();
      }
      setItems(
        (await apiClient.get<{ requests: Change[] }>("/appointments/changes"))
          .data.requests,
      );
    } catch (e) {
      setError(
        isAxiosError(e) && e.response?.data?.code === "TRANSACTIONS_REQUIRED"
          ? "Approval requires MongoDB transactions. Contact your administrator."
          : "Unable to confirm. Refresh and check the slot and payment status before retrying.",
      );
      setItems(undefined);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 border-b p-4 text-sm">
      <button
        type="button"
        disabled={busy}
        className="font-semibold text-primary"
        onClick={() => void load()}
      >
        {items ? "Refresh change requests" : "Review visit change requests"}
      </button>
      {error && <p role="alert">{error}</p>}
      {items?.length === 0 && <p>No pending changes.</p>}
      {items?.map((item) => (
        <div className="flex flex-wrap items-center gap-4" key={item.key}>
          <span>
            {item.department} · {item.doctor}{" "}
            {item.queue && " · #" + item.queue} · {item.date} at {item.time} ·{" "}
            {item.moveTo
              ? "Move to " + item.moveTo
              : "Cancel visit and unpaid bill"}
          </span>
          <button
            type="button"
            className="text-primary"
            disabled={busy}
            onClick={() => void load(item, true)}
          >
            Approve
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void load(item, false)}
          >
            Decline
          </button>
        </div>
      ))}
    </div>
  );
}
