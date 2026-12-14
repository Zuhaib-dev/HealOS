import { io, type Socket } from "socket.io-client";
import { useAuthStore } from "@/store/use-auth-store";
const url =
  process.env.NEXT_PUBLIC_API_URL?.replace("/api/v1", "") ||
  "http://localhost:5001";
let socket: Socket | undefined;
export function getSocket() {
  if (!socket) {
    socket = io(url, {
      autoConnect: false,
      withCredentials: true,
      transports: ["websocket", "polling"],
      auth: (callback) => callback({ token: useAuthStore.getState().token }),
    });
  }
  return socket;
}
