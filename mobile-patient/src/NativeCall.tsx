import { useKeepAwake } from "expo-keep-awake";
import { retryDelay, restoreCallControls } from "./call-recovery";
import { Icon } from "./Artwork";
import { feedback } from "./feedback";
import { useEffect, useRef, useState } from "react";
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
import { color, layout, typography } from "./theme";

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
type Phase =
  | "starting"
  | "waiting"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "failed";

const labels: Record<Phase, string> = {
  starting: "Opening video visit…",
  waiting: "Waiting for your doctor",
  connecting: "Connecting video…",
  connected: "Video visit connected",
  failed: "Video visit ended",
  reconnecting: "Connection interrupted. Reconnecting…",
};

// Only an established foreground call counts as activity. Waiting rooms,
// failures and backgrounded visits keep the normal idle lock.
function ConnectedVisit({ activity }: { activity: () => void }) {
  useKeepAwake("healos-visit", { suppressDeactivateWarnings: true });
  useEffect(() => {
    activity();
    const timer = setInterval(activity, 30000);
    return () => clearInterval(timer);
  }, [activity]);
  return null;
}

export function NativeCall({
  activity,
  session,
  id,
  covered,
  close,
}: {
  activity: () => void;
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

  const retries = useRef(0);
  const controls = useRef({ mic: true, camera: true });
  useEffect(() => {
    let active = true;
    let stream: MediaStream | undefined;
    let inbound: MediaStream | undefined;
    let socket: Socket | undefined;
    let peer:
      | InstanceType<typeof import("react-native-webrtc").RTCPeerConnection>
      | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    let reconnect: ReturnType<typeof setTimeout> | undefined;
    let stable: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      clearTimeout(reconnect);
      clearTimeout(stable);
      if (!active) return;
      active = false;
      clearTimeout(deadline);
      socket?.removeAllListeners();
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
    const recover = (message: string, status = 0) => {
      if (!active) return;
      const delay = retryDelay(
        retries.current,
        AppState.currentState === "active",
        status,
      );
      if (delay === null) {
        fail(message);
        return;
      }
      stop();
      retries.current++;
      setLocal(undefined);
      setRemote(undefined);
      setPhase("reconnecting");
      reconnect = setTimeout(() => {
        if (AppState.currentState === "active") retry((n) => n + 1);
        else close();
      }, delay);
    };
    const timeout = (message: string, delay: number, retryable = false) => {
      clearTimeout(deadline);
      deadline = setTimeout(
        () => (retryable ? recover(message) : fail(message)),
        delay,
      );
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
        restoreCallControls(stream, controls.current);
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
            clearTimeout(stable);
            stable = setTimeout(() => {
              retries.current = 0;
            }, 15000);
            setPhase("connected");
          } else if (connection.connectionState === "failed") {
            recover(
              "Video could not connect on this network. Try again or use the web portal.",
            );
          } else if (connection.connectionState === "disconnected") {
            clearTimeout(stable);
            setPhase("reconnecting");
            timeout(
              "The network connection dropped. Rejoin to continue.",
              8000,
              true,
            );
          }
        });
        channel.on("connect", () => channel.emit("webrtc:join_call", id));
        channel.on("connect_error", () =>
          (channel.active ? recover : fail)(
            "Couldn’t open the video connection. Check your network and rejoin.",
          ),
        );
        channel.on("disconnect", (reason) =>
          (reason === "io server disconnect" ? fail : recover)(
            "The connection closed. Rejoin if your visit is still active.",
          ),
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
          recover(
            error.status === 404
              ? "This video visit is no longer available."
              : "Couldn’t open this video visit. Check your sign-in and connection.",
            error.status,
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
      {phase === "connected" && !covered && (
        <ConnectedVisit activity={activity} />
      )}
      <Text accessibilityRole="header" style={styles.title}>
        Video visit
      </Text>
      <View style={styles.status}>
        <Icon name={phase === "failed" ? "videoOff" : "video"} size={18} />
        <Text accessibilityLiveRegion="polite" style={styles.text}>
          {labels[phase]}
        </Text>
      </View>
      {!!error && (
        <Text accessibilityRole="alert" style={styles.text}>
          {error}
        </Text>
      )}
      {!covered && (
        <View style={styles.stage}>
          {Video && remote ? (
            <Video
              style={styles.remote}
              streamURL={remote}
              objectFit="contain"
            />
          ) : (
            <View style={styles.waiting}>
              <Icon name="video" size={38} tint={color.light} />
              <Text style={styles.waitingText}>
                {phase === "failed"
                  ? "Call ended"
                  : "The other participant’s video will appear here"}
              </Text>
            </View>
          )}
        </View>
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
            icon={mic ? "mic" : "micOff"}
            label={mic ? "Mute microphone" : "Unmute microphone"}
            onPress={() => {
              void feedback("select");
              toggle(local.getAudioTracks(), !mic);
              controls.current.mic = !mic;
              setMic(!mic);
            }}
          />
          <Action
            secondary
            icon={camera ? "video" : "videoOff"}
            label={camera ? "Turn off camera" : "Turn on camera"}
            onPress={() => {
              void feedback("select");
              toggle(local.getVideoTracks(), !camera);
              controls.current.camera = !camera;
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
            retries.current = 0;
            retry(attempt + 1);
          }}
        />
      )}
      <Action
        tone={phase === "failed" ? "normal" : "danger"}
        icon={phase === "failed" ? "back" : "leave"}
        label={phase === "failed" ? "Back to visit" : "Leave video visit"}
        onPress={close}
      />
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  page: { padding: layout.gutter, gap: 14 },
  title: typography.title,
  text: { ...typography.caption, flexShrink: 1 },
  status: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    alignSelf: "flex-start",
    padding: 9,
    borderRadius: 14,
    backgroundColor: color.mint,
  },
  stage: {
    backgroundColor: color.scrim,
    borderRadius: layout.panelRadius,
    overflow: "hidden",
  },
  waiting: {
    minHeight: 164,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    padding: 18,
  },
  waitingText: { color: color.light, fontSize: 15, textAlign: "center" },
  remote: { width: "100%", height: 320, backgroundColor: color.scrim },
  preview: { width: 96, height: 116, backgroundColor: color.deep },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
