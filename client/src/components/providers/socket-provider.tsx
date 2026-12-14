"use client";
import { useEffect } from "react";
import { getSocket } from "@/lib/socket";
import { useAuthStore } from "@/store/use-auth-store";
export function RealtimeSocketProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const token = useAuthStore((state) => state.token);
  useEffect(() => {
    if (!token) return;
    const socket = getSocket();
    socket.connect();
    return () => {
      socket.disconnect();
      socket.sendBuffer = [];
    };
  }, [token]);
  return <>{children}</>;
}
