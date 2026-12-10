# Mirrora receiver

The page a Chromecast or Google TV loads to show a phone's screen mirrored by the Mirrora Android app.
It is a Google Cast custom Web Receiver, served by GitHub Pages:

**https://boudaoudi.github.io/mirrora-receiver/**

Opening that address in a normal browser shows a blank or broken page: it only works on a Cast device.

## Status

Written, not yet run on a Cast device. It needs a Cast app ID (registered in the Google Cast SDK Developer
Console with the address above as the receiver URL) and the sender side in the Android app.

## How it works

The phone and the TV are on the same Wi-Fi. The picture and sound go directly from the phone to the TV
over WebRTC; nothing passes through a server.

Because this page is served over https, it cannot open a plain `ws://` socket to the phone. The WebRTC
set-up messages travel over a Cast custom message namespace instead:

`urn:x-cast:com.mirrora.webrtc` (JSON)

| Direction | Message | Meaning |
|---|---|---|
| TV → phone | `{"type":"ready"}` | The receiver is loaded; the phone can send its offer. |
| phone → TV | `{"type":"offer","sdp":…}` | WebRTC offer. A new offer replaces the current session. |
| TV → phone | `{"type":"answer","sdp":…}` | WebRTC answer. |
| both | `{"type":"candidate","candidate":…,"sdpMid":…,"sdpMLineIndex":…}` | ICE candidate. |
| phone → TV | `{"type":"state","paused":true}` | The phone is locked: show "paused". |
| phone → TV | `{"type":"bye"}` | Mirroring stopped: back to the waiting screen. |

Only the phone that sent the current offer can steer the session.

## Registering it

1. Google Cast SDK Developer Console → Add new application → Custom Receiver.
2. Receiver Application URL: `https://boudaoudi.github.io/mirrora-receiver/`
3. Add the Chromecast's serial number under Cast Receiver Devices to test before publishing, then restart
   the Chromecast.
4. Put the app ID in the Mirrora Android app.
