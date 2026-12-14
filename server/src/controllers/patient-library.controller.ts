import { createHmac } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import sharp from "sharp";
import { Types } from "mongoose";
import type { RequestHandler } from "express";
import {
  libraryKind,
  libraryQuery,
  libraryLimit,
  libraryDetail,
  libraryPage,
  libraryPreview,
  visitId,
  type LibraryKind,
} from "@healos/shared";
import {
  Consultation,
  DiagnosticReport,
  Invoice,
  PatientProfile,
  Appointment,
  type IInvoice,
} from "../models/index.js";
import { getClinicDateKey } from "../utils/clinic-date.js";
import { logAudit } from "../utils/audit.js";
import { envConfig } from "../config/env.js";

const imageName = /^[\w-]+\.(?:png|jpe?g|pdf)$/i;
let rendering = 0;
function poppler(
  program: "pdfinfo" | "pdftoppm",
  args: string[],
  bytes: Buffer,
) {
  return new Promise<Buffer>((resolve, reject) => {
    const child = execFile(
      program,
      [...args, "-"],
      {
        env: { PATH: process.env.PATH, LC_ALL: "C" },
        encoding: "buffer",
        timeout: 4500,
        killSignal: "SIGKILL",
        maxBuffer: 1024 * 1024,
      },
      (error, data) => (error ? reject(error) : resolve(data)),
    );
    child.stdin?.on("error", reject);
    child.stdin?.end(bytes);
  });
}
async function preview(patient: Types.ObjectId, id: string, page: number) {
  const report = await DiagnosticReport.findOne({
    _id: id,
    patient,
    state: "verified",
  })
    .select("createdAt +localFileName")
    .lean();
  const name = report?.localFileName;
  if (!name || !imageName.test(name) || rendering >= 2) return null;
  rendering++;
  try {
    const file = await open(
      path.join(process.cwd(), "uploads", "reports", name),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > 8 * 1024 * 1024 || stat.size < 8)
        return null;
      const bytes = Buffer.alloc(stat.size);
      if (
        (await file.read(bytes, 0, bytes.length, 0)).bytesRead !== bytes.length
      )
        return null;
      if (name.toLowerCase().endsWith(".pdf")) {
        if (bytes.subarray(0, 5).toString() !== "%PDF-") return null;
        const info = (await poppler("pdfinfo", [], bytes)).toString();
        const pageCount = Number(/^Pages:\s+(\d+)\s*$/m.exec(info)?.[1]);
        if (
          !pageCount ||
          pageCount > 50 ||
          page > pageCount ||
          !/^Encrypted:\s+no\s*$/m.test(info)
        )
          return null;
        const jpeg = await poppler(
          "pdftoppm",
          [
            "-scale-to",
            "1200",
            "-f",
            String(page),
            "-l",
            String(page),
            "-singlefile",
            "-jpeg",
          ],
          bytes,
        );
        return libraryPreview.parse({
          success: true,
          id,
          page,
          pageCount,
          jpeg: jpeg.toString("base64"),
        });
      }
      if (page !== 1) return null;
      if (
        !bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) &&
        bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a"
      )
        return null;
      const jpeg = await sharp(bytes, { limitInputPixels: 16000000 })
        .rotate()
        .resize(1200, 1200, { fit: "inside", withoutEnlargement: true })
        .flatten({ background: "white" })
        .jpeg({ quality: 85 })
        .toBuffer();
      if (jpeg.length > 1024 * 1024) return null;
      return libraryPreview.parse({
        success: true,
        id,
        jpeg: jpeg.toString("base64"),
      });
    } finally {
      await file.close();
    }
  } catch {
    return null;
  } finally {
    rendering--;
  }
}

const paise = (amount = 0) => Math.round(amount * 100);
function identity(row: { _id: unknown; createdAt: Date }) {
  return { id: String(row._id), date: getClinicDateKey(row.createdAt) };
}

async function records(
  kind: LibraryKind,
  patient: Types.ObjectId,
  id?: string,
  cursor?: string,
  detail = false,
) {
  const filter = {
    patient,
    ...(id
      ? { _id: new Types.ObjectId(id) }
      : cursor
        ? { _id: { $lt: new Types.ObjectId(cursor) } }
        : {}),
  };
  const limit = id ? 1 : libraryLimit + 1;
  if (kind === "reports") {
    const rows = await DiagnosticReport.find({ ...filter, state: "verified" })
      .sort({ _id: -1 })
      .limit(limit)
      .select(
        detail
          ? "createdAt title findings structuredResults.analyteName structuredResults.value structuredResults.unit structuredResults.flag +localFileName"
          : "createdAt title",
      )
      .lean();
    return rows.map((r) => {
      const base = {
        ...identity(r),
        title: r.title?.trim() || "Diagnostic report",
      };
      return detail
        ? {
            ...base,
            kind,
            findings: r.findings,
            results: r.structuredResults ?? [],
            preview: imageName.test(r.localFileName ?? ""),
          }
        : base;
    });
  }
  if (kind === "bills") {
    // Filter pending online bookings before applying the page limit.
    const rows = await Invoice.aggregate<
      IInvoice & { linked?: { paidAmount?: number } }
    >([
      { $match: filter },
      { $sort: { _id: -1 } },
      {
        $lookup: {
          from: Appointment.collection.name,
          localField: "appointment",
          foreignField: "_id",
          pipeline: [
            { $match: { patient } },
            {
              $project: {
                paidAmount: 1,
                status: 1,
                paymentMethod: 1,
                paymentStatus: 1,
              },
            },
          ],
          as: "linked",
        },
      },
      { $unwind: { path: "$linked", preserveNullAndEmptyArrays: true } },
      {
        $match: {
          $nor: [
            {
              "linked.status": "PENDING",
              "linked.paymentMethod": "ONLINE",
              "linked.paymentStatus": "PENDING_ONLINE",
            },
          ],
        },
      },
      { $limit: limit },
      {
        $project: detail
          ? {
              createdAt: 1,
              status: 1,
              totalAmount: 1,
              insuranceCoverage: 1,
              paidAmount: 1,
              "linked.paidAmount": 1,
              "items.description": 1,
              "items.amount": 1,
              "paymentHistory.amount": 1,
              "paymentHistory.method": 1,
              "paymentHistory.paidAt": 1,
            }
          : { createdAt: 1, status: 1 },
      },
    ]);
    return rows.map((r) => {
      if (!detail)
        return { ...identity(r), title: "Invoice · " + r.status.toLowerCase() };
      const total = paise(r.totalAmount),
        insurance = paise(r.insuranceCoverage);
      const paid = Math.max(
        0,
        paise(r.paidAmount),
        paise(r.linked?.paidAmount),
        r.status === "PAID" ? total - insurance : 0,
      );
      return {
        ...identity(r),
        kind,
        status: r.status,
        total,
        insurance,
        paid,
        due:
          r.status === "CANCELLED" ? 0 : Math.max(0, total - insurance - paid),
        payments: r.paymentHistory?.length
          ? r.paymentHistory
              .slice(-20)
              .reverse()
              .map((payment) => ({
                amount: paise(payment.amount),
                method: payment.method,
                paidAt: payment.paidAt.toISOString(),
              }))
          : undefined,
        items: r.items.map((i) => ({
          description: i.description,
          amount: paise(i.amount),
        })),
      };
    });
  }
  const meds = kind === "medications";
  const fields = meds
    ? "medicines.name medicines.dosage medicines.frequency medicines.route medicines.duration medicines.instructions"
    : "diagnosis advice followUpDate";
  const rows = await Consultation.find({
    ...filter,
    status: "COMPLETED",
    ...(meds ? { "medicines.0": { $exists: true } } : {}),
  })
    .sort({ _id: -1 })
    .limit(limit)
    .select(detail ? "createdAt " + fields : "createdAt")
    .lean();
  return rows.map((r) => {
    const base = identity(r);
    if (!detail)
      return {
        ...base,
        title: meds ? "Prescription" : "Completed consultation",
      };
    return meds
      ? { ...base, kind, medicines: r.medicines }
      : {
          ...base,
          kind,
          diagnosis: r.diagnosis,
          advice: r.advice,
          followUp: r.followUpDate ? getClinicDateKey(r.followUpDate) : null,
        };
  });
}

export function readLibrary(
  mode: "list" | "detail" | "preview",
): RequestHandler {
  return async (req, res) => {
    const user = req.user!;
    const actor = createHmac("sha256", envConfig.JWT_REFRESH_SECRET)
      .update("library-audit:" + user.id)
      .digest("hex");
    const send = async (
      status: number,
      data: unknown = { success: false, message: "Record unavailable." },
    ) => {
      await logAudit(
        "patient:" + actor,
        "Library " + mode + " " + status,
        "self",
        status === 200 ? "info" : "warn",
      );
      res.status(status).json(data);
    };
    try {
      if (
        !user.isEmailVerified ||
        !(await PatientProfile.exists({ user: user._id, isComplete: true }))
      )
        return await send(403);
      const patient = new Types.ObjectId(user.id);
      const parsed = libraryKind.safeParse(
        mode === "preview" ? "reports" : req.params.kind,
      );
      const { page, ...params } = req.query;
      if (
        page !== undefined &&
        (mode !== "preview" ||
          typeof page !== "string" ||
          !/^([1-9]|[1-4]\d|50)$/.test(page))
      )
        return await send(400);
      const query = libraryQuery.safeParse(params);
      const id = mode === "list" ? undefined : req.params.id;
      if (
        !parsed.success ||
        !query.success ||
        (mode !== "list" &&
          (!visitId.safeParse(id).success || query.data.cursor))
      )
        return await send(400);
      const kind = parsed.data;
      if (mode === "preview") {
        const data = await preview(patient, String(id), Number(page ?? 1));
        return data ? await send(200, data) : await send(404);
      }
      const cursor = query.data.cursor;
      if (cursor && !(await records(kind, patient, cursor)).length)
        return await send(404);
      const rows = await records(
        kind,
        patient,
        id ? String(id) : undefined,
        cursor,
        mode === "detail",
      );
      if (mode === "detail")
        return rows.length
          ? await send(200, libraryDetail.parse({ success: true, ...rows[0] }))
          : await send(404);
      const items = rows.slice(0, libraryLimit);
      await send(
        200,
        libraryPage.parse({
          success: true,
          kind,
          items,
          nextCursor:
            rows.length > libraryLimit ? items[libraryLimit - 1]!.id : null,
        }),
      );
    } catch {
      await send(500);
    }
  };
}
