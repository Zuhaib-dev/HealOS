import { useEffect, useState } from "react";
import { AppState, ScrollView, StyleSheet, Text, View } from "react-native";
import type {
  MediaStream,
  MediaStreamTrack,
  RTCVideoViewProps,
} from "react-native-webrtc";
import type { ComponentType } from "react";
import type { Socket } from "socket.io-client";
import { Action } from "./Form";
import { AuthError, type PatientSession } from "./session";
import { color } from "./theme";

type Candidate = ConstructorParameters<
  typeof import("react-native-webrtc").RTCIceCandidate
>[0];
// Upstream WebRTC types refer to a subpath that the event-target package
// does not export under Metro's TypeScript module resolution.
type PeerEvents = {
  addEventListener(
    name: "track",
    listener: (value: {
      track: MediaStreamTrack | null;
      streams: MediaStream[];
    }) => void,
  ): void;
  addEventListener(
    name: "icecandidate",
    listener: (value: {
      candidate: InstanceType<
        typeof import("react-native-webrtc").RTCIceCandidate
      > | null;
    }) => void,
  ): void;
  addEventListener(name: "connectionstatechange", listener: () => void): void;
};
type Offer = { type: "offer"; sdp: string };
type VideoView = ComponentType<RTCVideoViewProps>;
type Phase = "starting" | "waiting" | "connecting" | "connected" | "failed";

const labels: Record<Phase, string> = {
  starting: "Opening video visit…",
  waiting: "Waiting for your doctor",
  connecting: "Connecting video…",
  connected: "Video visit connected",
  failed: "Video visit ended",
};

export function NativeCall({
  session,
  id,
  covered,
  close,
}: {
  session: PatientSession;
  id: string;
  covered: boolean;
  close: () => void;
}) {
  const [attempt, retry] = useState(0);
  const [phase, setPhase] = useState<Phase>("starting");
  const [error, setError] = useState("");
  const [local, setLocal] = useState<MediaStream>();
  const [remote, setRemote] = useState<string>();
  const [rtcView, setRtcView] = useState<VideoView>();
  const [mic, setMic] = useState(true);
  const [camera, setCamera] = useState(true);

  useEffect(() => {
    let active = true;
    let stream: MediaStream | undefined;
    let inbound: MediaStream | undefined;
    let socket: Socket | undefined;
    let peer:
      | InstanceType<typeof import("react-native-webrtc").RTCPeerConnection>
      | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      if (!active) return;
      active = false;
      clearTimeout(deadline);
      socket?.disconnect();
      peer?.close();
      stream?.getTracks().forEach((track) => track.stop());
      stream?.release();
      inbound?.release(false);
    };
    const fail = (message: string) => {
      if (!active) return;
      stop();
      setLocal(undefined);
      setRemote(undefined);
      setError(message);
      setPhase("failed");
    };
    const timeout = (message: string, delay: number) => {
      clearTimeout(deadline);
      deadline = setTimeout(() => fail(message), delay);
    };
    const state = AppState.addEventListener("change", (next) => {
      if (next === "background") {
        stop();
        close();
      }
    });
    async function start() {
      try {
        const { ticket, iceServers, origin } = await session.openMobileCall(id);
        if (!active) return;
        const [rtc, { io }] = await Promise.all([
          import("react-native-webrtc"),
          import("socket.io-client"),
        ]);
        if (!active) return;
        stream = await rtc.mediaDevices.getUserMedia({
          audio: true,
          video: { facingMode: "user", width: 640, height: 480, frameRate: 24 },
        });
        if (!active) {
          stream.getTracks().forEach((track) => track.stop());
          stream.release();
          return;
        }
        setRtcView(() => rtc.RTCView);
        setLocal(stream);
        const connection = new rtc.RTCPeerConnection({
          iceServers,
        }) as InstanceType<typeof rtc.RTCPeerConnection> & PeerEvents;
        peer = connection;
        const channel = io(origin, {
          auth: { callTicket: ticket },
          autoConnect: false,
          forceNew: true,
          reconnection: false,
          transports: ["websocket"],
          timeout: 10000,
        });
        socket = channel;
        for (const track of stream.getTracks())
          connection.addTrack(track, stream);

        const candidates: Candidate[] = [];
        let work = Promise.resolve();
        const enqueue = (action: () => Promise<void>) => {
          work = work
            .then(async () => {
              if (active) await action();
            })
            .catch(() =>
              fail(
                "The call could not connect. Check your network and try again.",
              ),
            );
        };
        const tracks = new rtc.MediaStream();
        inbound = tracks;
        connection.addEventListener("track", ({ track, streams }) => {
          if (!active || !track) return;
          const shared = streams[0];
          if (shared?.getVideoTracks().length) {
            setRemote(shared.toURL());
            return;
          }
          if (!tracks.getTracks().some((item) => item.id === track.id))
            tracks.addTrack(track);
          if (tracks.getVideoTracks().length) setRemote(tracks.toURL());
        });
        connection.addEventListener("icecandidate", ({ candidate }) => {
          if (active && candidate && channel.connected)
            channel.emit("webrtc:ice_candidate", {
              appointmentId: id,
              candidate: candidate.toJSON(),
            });
        });
        connection.addEventListener("connectionstatechange", () => {
          if (!active) return;
          if (connection.connectionState === "connected") {
            clearTimeout(deadline);
            setPhase("connected");
          } else if (connection.connectionState === "failed") {
            fail(
              "Video could not connect on this network. Try again or use the web portal.",
            );
          } else if (connection.connectionState === "disconnected") {
            setPhase("connecting");
            timeout(
              "The network connection dropped. Rejoin to continue.",
              12000,
            );
          }
        });
        channel.on("connect", () => channel.emit("webrtc:join_call", id));
        channel.on("connect_error", () =>
          fail(
            "Couldn’t open the video connection. Check your network and rejoin.",
          ),
        );
        channel.on("disconnect", () =>
          fail("The connection closed. Rejoin if your visit is still active."),
        );
        channel.on(
          "webrtc:room_state",
          ({ participantPresent }: { participantPresent: boolean }) => {
            clearTimeout(deadline);
            setPhase(participantPresent ? "connecting" : "waiting");
            if (participantPresent)
              timeout(
                "Video could not connect. Try again or use the web portal.",
                30000,
              );
          },
        );
        channel.on("webrtc:user_joined", () => {
          setPhase("connecting");
          timeout(
            "Video could not connect. Try again or use the web portal.",
            30000,
          );
        });
        channel.on("webrtc:user_left", () =>
          fail(
            "Your doctor left the call. You can rejoin while the visit is active.",
          ),
        );
        channel.on("webrtc:offer", ({ offer }: { offer: Offer }) =>
          enqueue(async () => {
            if (connection.signalingState !== "stable") return;
            await connection.setRemoteDescription(offer);
            for (const candidate of candidates.splice(0)) {
              await connection.addIceCandidate(
                new rtc.RTCIceCandidate(candidate),
              );
            }
            await connection.setLocalDescription(
              await connection.createAnswer(),
            );
            if (active && channel.connected)
              channel.emit("webrtc:answer", {
                appointmentId: id,
                answer: connection.localDescription?.toJSON(),
              });
          }),
        );
        channel.on(
          "webrtc:ice_candidate",
          ({ candidate }: { candidate: Candidate }) =>
            enqueue(async () => {
              if (connection.remoteDescription) {
                await connection.addIceCandidate(
                  new rtc.RTCIceCandidate(candidate),
                );
              } else if (candidates.length < 64) candidates.push(candidate);
            }),
        );
        timeout(
          "Couldn’t enter the visit. Check your connection and try again.",
          12000,
        );
        channel.connect();
      } catch (error) {
        if (error instanceof AuthError) {
          fail(
            error.status === 404
              ? "This video visit is no longer available."
              : "Couldn’t open this video visit. Check your sign-in and connection.",
          );
        } else {
          fail(
            "Couldn’t start video. Allow camera and microphone access in Settings, then try again.",
          );
        }
      }
    }
    void start();
    return () => {
      state.remove();
      stop();
    };
  }, [session, id, attempt, close]);

  function toggle(tracks: MediaStreamTrack[], enabled: boolean) {
    tracks.forEach((track) => {
      track.enabled = enabled;
    });
  }
  const Video = rtcView;
  return (
    <ScrollView
      contentContainerStyle={styles.page}
      accessibilityElementsHidden={covered}
      importantForAccessibility={covered ? "no-hide-descendants" : "auto"}
    >
      <Text accessibilityRole="header" style={styles.title}>
        Video visit
      </Text>
      <Text accessibilityLiveRegion="polite" style={styles.text}>
        {labels[phase]}
      </Text>
      {!!error && (
        <Text accessibilityRole="alert" style={styles.text}>
          {error}
        </Text>
      )}
      {!covered && Video && remote && (
        <Video style={styles.remote} streamURL={remote} objectFit="contain" />
      )}
      {!covered && Video && local && camera && (
        <Video
          style={styles.preview}
          streamURL={local.toURL()}
          objectFit="cover"
          mirror
        />
      )}
      {local && (
        <View style={styles.actions}>
          <Action
            secondary
            label={mic ? "Mute microphone" : "Unmute microphone"}
            onPress={() => {
              toggle(local.getAudioTracks(), !mic);
              setMic(!mic);
            }}
          />
          <Action
            secondary
            label={camera ? "Turn off camera" : "Turn on camera"}
            onPress={() => {
              toggle(local.getVideoTracks(), !camera);
              setCamera(!camera);
            }}
          />
        </View>
      )}
      {phase === "failed" && (
        <Action
          secondary
          label="Rejoin video visit"
          onPress={() => {
            setPhase("starting");
            setError("");
            setMic(true);
            setCamera(true);
            retry(attempt + 1);
          }}
        />
      )}
      <Action
        label={phase === "failed" ? "Back to visit" : "Leave video visit"}
        onPress={close}
      />
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  page: { padding: 20, gap: 16 },
  title: { fontSize: 26, fontWeight: "700", color: color.ink },
  text: { fontSize: 16, lineHeight: 22, color: color.muted },
  remote: { width: "100%", height: 320, backgroundColor: color.deep },
  preview: { width: 116, height: 152, backgroundColor: color.deep },
  actions: { gap: 8 },
});
