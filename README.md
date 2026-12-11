# Mirrora receiver

The page a Chromecast or Google TV loads to show a phone's screen mirrored by the Mirrora Android app.
It is a Google Cast custom Web Receiver, served by GitHub Pages:

**https://boudaoudi.github.io/mirrora-receiver/**

Opening that address in a normal browser shows a blank or broken page: it only works on a Cast device.

## Status

Registered as Cast application **87D2DAE5** (Custom Receiver, unpublished). The sender side is in the Mirrora
Android app. `npm test` runs this page in Chrome with a stand-in for the Cast framework and a stand-in phone,
and checks that a WebRTC picture really arrives. Not yet run on a Cast device.

## How it works

The phone and the TV are on the same Wi-Fi. The picture and sound go directly from the phone to the TV
over WebRTC; nothing passes through a server.

Because this page is served over https, it cannot open a plain `ws://` socket to the phone. The WebRTC
set-up messages travel over a Cast custom message namespace instead:

`urn:x-cast:com.mirrora.webrtc` (JSON)

| Direction | Message | Meaning |
|---|---|---|
| TV → phone | `{"type":"ready"}` | The receiver is loaded; the phone can send its offer. Sent when a phone connects, and again on `hello`. |
| phone → TV | `{"type":"hello"}` | "Say ready again": the first one may have been sent before the phone listened. |
| phone → TV | `{"type":"offer","sdp":…,"session":n}` | WebRTC offer. A new offer replaces the current session. |
| TV → phone | `{"type":"answer","sdp":…,"session":n}` | WebRTC answer. |
| both | `{"type":"candidate","candidate":…,"sdpMid":…,"sdpMLineIndex":…}` | ICE candidate. |
| phone → TV | `{"type":"state","paused":true}` | The phone is locked: show "paused". |
| phone → TV | `{"type":"bye"}` | Mirroring stopped: back to the waiting screen. |

`session` is the phone's number for one connection attempt. The TV copies it onto its answer and candidates,
and ignores candidates numbered for another attempt, so late messages can't break a newer connection.

Only the phone that sent the current offer can steer the session.

## Registering it

1. Google Cast SDK Developer Console → Add new application → Custom Receiver.
2. Receiver Application URL: `https://boudaoudi.github.io/mirrora-receiver/`
3. Add the Chromecast's serial number under Cast Receiver Devices to test before publishing, then restart
   the Chromecast.
4. The app ID lives in the Mirrora Android app as `CastConfig.APP_ID`.

## Testing

`npm install && npm test` (needs Google Chrome; set `CHROME` to its path if it isn't in the usual place).
