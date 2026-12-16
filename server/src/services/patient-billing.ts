import type { Types } from "mongoose";
import { Appointment, Invoice } from "../models/index.js";
export async function billingFilter(patientId: Types.ObjectId) {
  const unpaidOnlineAppointmentIds = await Appointment.find({
    patient: patientId,
    paymentMethod: "ONLINE",
    paymentStatus: "PENDING_ONLINE",
    status: "PENDING",
  }).distinct("_id");
  return {
    patient: patientId,
    appointment: { $nin: unpaidOnlineAppointmentIds },
  };
}
export async function billingSummary(
  filter: Awaited<ReturnType<typeof billingFilter>>,
) {
  const year = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
  }).format(new Date());
  const summaryRows = await Invoice.aggregate([
    { $match: filter },
    {
      $lookup: {
        from: "appointments",
        localField: "appointment",
        foreignField: "_id",
        pipeline: [
          { $match: { patient: filter.patient } },
          { $project: { paidAmount: 1 } },
        ],
        as: "appointmentInfo",
      },
    },
    {
      $addFields: {
        insurance: { $ifNull: ["$insuranceCoverage", 0] },
        recordedPaid: {
          $max: [
            { $ifNull: ["$paidAmount", 0] },
            {
              $ifNull: [
                { $arrayElemAt: ["$appointmentInfo.paidAmount", 0] },
                0,
              ],
            },
          ],
        },
        hasPaymentHistory: {
          $gt: [{ $size: { $ifNull: ["$paymentHistory", []] } }, 0],
        },
      },
    },
    {
      $addFields: {
        paidEffective: {
          $cond: [
            { $eq: ["$status", "PAID"] },
            {
              $max: [
                "$recordedPaid",
                { $subtract: ["$totalAmount", "$insurance"] },
              ],
            },
            { $max: [0, "$recordedPaid"] },
          ],
        },
        paymentsThisYear: {
          $filter: {
            input: { $ifNull: ["$paymentHistory", []] },
            as: "payment",
            cond: {
              $and: [
                { $ne: ["$$payment.method", "INSURANCE"] },
                {
                  $eq: [
                    {
                      $dateToString: {
                        date: "$$payment.paidAt",
                        format: "%Y",
                        timezone: "Asia/Kolkata",
                      },
                    },
                    year,
                  ],
                },
              ],
            },
          },
        },
      },
    },
    {
      $group: {
        _id: null,
        outstanding: {
          $sum: {
            $cond: [
              { $ne: ["$status", "CANCELLED"] },
              {
                $max: [
                  0,
                  {
                    $subtract: [
                      { $subtract: ["$totalAmount", "$insurance"] },
                      "$paidEffective",
                    ],
                  },
                ],
              },
              0,
            ],
          },
        },
        dueCount: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $ne: ["$status", "CANCELLED"] },
                  {
                    $gt: [
                      {
                        $subtract: [
                          { $subtract: ["$totalAmount", "$insurance"] },
                          "$paidEffective",
                        ],
                      },
                      0,
                    ],
                  },
                ],
              },
              1,
              0,
            ],
          },
        },
        insured: { $sum: "$insurance" },
        paidThisYear: {
          $sum: {
            $cond: [
              "$hasPaymentHistory",
              { $sum: "$paymentsThisYear.amount" },
              {
                $cond: [
                  {
                    $eq: [
                      {
                        $dateToString: {
                          date: "$paidAt",
                          format: "%Y",
                          timezone: "Asia/Kolkata",
                        },
                      },
                      year,
                    ],
                  },
                  "$paidEffective",
                  0,
                ],
              },
            ],
          },
        },
      },
    },
  ]);
  return (
    summaryRows[0] || {
      outstanding: 0,
      dueCount: 0,
      insured: 0,
      paidThisYear: 0,
    }
  );
}
