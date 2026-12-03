#!/usr/bin/env bash
# Fails when app code could keep or send a camera image or sound, or ask for an exact location.
# Faces leave the device as numbers only, and the voice leaves it as words and one loudness number (.kiro/steering/privacy.md).
# Run by a Kiro hook after every save under apps/ and archive/.
#
# What is NOT a failure on purpose: `getUserMedia({ audio })` and an AnalyserNode (`getByteTimeDomainData`). Bone Classic needs
# them to measure how loud the room and the shout are, on the device; only a number leaves. Nothing here may keep the samples:
# the patterns below catch every way to record them (MediaRecorder, a stream destination, a script processor or worklet, raw
# channel data, decoded audio, a Blob, a file, a form) and every way to send them (a WebSocket, a beacon, a peer connection, a
# fetch whose body is audio). The browser's SpeechRecognition is fine: the words come out of it, not the audio.
set -uo pipefail
cd "$(dirname "$0")/.."
IMAGES='MediaRecorder|captureStream|ImageCapture|toDataURL|toBlob|getImageData|putImageData|drawImage|createImageBitmap|getContext\(|navigator\.geolocation|getCurrentPosition|watchPosition|x-forwarded-for|sourceIp'
SOUND='createMediaStreamDestination|createScriptProcessor|AudioWorklet|getChannelData|getFloatTimeDomainData|decodeAudioData|AudioBuffer|OfflineAudioContext|ondataavailable|MediaStreamTrackProcessor|MediaStreamTrackGenerator|new Blob\(|new File\(|FileReader|FormData|sendBeacon|new WebSocket|RTCPeerConnection|audio/(webm|wav|ogg|mp3|mpeg)|body:[[:space:]]*(blob|chunks?|audio|buffer|samples|pcm|recording)\b'
found=$(grep -rnE "$IMAGES|$SOUND" \
  apps archive --include='*.ts' --include='*.tsx' --include='*.html' --include='*.mjs' --exclude-dir=node_modules --exclude-dir=test --exclude-dir=e2e || true)
if [ -n "$found" ]; then
  echo "privacy guard: these lines can keep or send an image or a sound, or read an exact location. Faces must stay numbers; the voice must stay words and one loudness number." >&2
  echo "$found" >&2
  exit 1
fi
echo "privacy guard: ok"
