import { Request, Response } from "express";
import { Notification } from "../models/notification.model.js";
import { AppError } from "../middleware/error-handler.js";
import { getIO } from "../socket.js";
import { User } from "../models/user.model.js";

// Broadcast a new notification (Admin only)
export const broadcastNotification = async (req: Request, res: Response) => {
  try {
    const { title, message, targetGroup, targetEmail } = req.body;
    const senderId = req.user?.id;

    if (!title || !message || !targetGroup) {
      throw new AppError("Missing required fields", 400);
    }

    if (targetGroup === "SPECIFIC" && !targetEmail) {
      throw new AppError(
        "Target email is required for specific notifications",
        400,
      );
    }

    const notification = await Notification.create({
      title,
      message,
      targetGroup,
      targetEmail,
      sender: senderId,
      readBy: [],
    });

    const io = getIO();
    const payload = { targetGroup: notification.targetGroup };

    // Emit via WebSockets
    if (targetGroup === "EVERYONE") {
      io.emit("notification:new", payload);
    } else if (targetGroup === "PATIENTS") {
      io.to("patient").emit("notification:new", payload);
    } else if (targetGroup === "DOCTORS") {
      io.to("doctor").to("nurse").emit("notification:new", payload);
    } else if (targetGroup === "SPECIFIC") {
      const targetUser = await User.findOne({ email: targetEmail });
      if (targetUser) {
        io.to(`user:${targetUser._id}`).emit("notification:new", payload);
      }
    }

    res.status(201).json({ success: true, data: notification });
  } catch (error: any) {
    res
      .status(error.statusCode || 500)
      .json({ success: false, message: error.message });
  }
};

// Get broadcast history (Admin only)
export const getBroadcastHistory = async (_req: Request, res: Response) => {
  try {
    const history = await Notification.find()
      .sort({ createdAt: -1 })
      .populate("sender", "name email");
    res.status(200).json({ success: true, data: history });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Apply the same audience to list, single-read and bulk-read operations.
function audience(user: NonNullable<Request["user"]>) {
  const groups = ["EVERYONE"];
  if (user.role === "PATIENT") groups.push("PATIENTS");
  if (user.role === "DOCTOR" || user.role === "NURSE") groups.push("DOCTORS");
  return {
    $or: [
      { targetGroup: { $in: groups } },
      { targetGroup: "SPECIFIC", targetEmail: user.email },
    ],
  };
}

export const getUserNotifications = async (req: Request, res: Response) => {
  const user = req.user!;
  const notifications = await Notification.find(audience(user))
    .sort({ createdAt: -1 })
    .limit(50)
    .select("title message targetGroup createdAt readBy")
    .lean();
  res.json({
    success: true,
    data: notifications.map(({ readBy = [], ...item }) => ({
      ...item,
      isRead: readBy.some((id) => String(id) === user.id),
    })),
  });
};

export const markAsRead = async (req: Request, res: Response) => {
  const user = req.user!;
  const id = String(req.params.id);
  if (!/^[a-f0-9]{24}$/.test(id)) {
    res.status(400).json({ success: false });
    return;
  }
  const result = await Notification.updateOne(
    { ...audience(user), _id: id },
    { $addToSet: { readBy: user._id } },
  );
  if (!result.matchedCount) {
    res.status(404).json({ success: false });
    return;
  }
  res.json({ success: true });
};

export const markAllAsRead = async (req: Request, res: Response) => {
  const user = req.user!;
  await Notification.updateMany(audience(user), {
    $addToSet: { readBy: user._id },
  });
  res.json({ success: true });
};
