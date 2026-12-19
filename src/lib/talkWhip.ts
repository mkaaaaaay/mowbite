import {webrtcSession} from './camera';

// the microphone sent over WHIP (webrtcSession): an offer that only sends, Opus without DTX (the answer says whether it's
// used: silence sent as nothing would end the talk as lost)
export async function playWhip(url: string, mic: MediaStream, ended: () => void): Promise<() => Promise<void>> {
  const pc = new RTCPeerConnection();
  for (const track of mic.getAudioTracks()) {
    const sender = pc.addTransceiver(track, {direction: 'sendonly', streams: [mic]});
    const opus = RTCRtpSender.getCapabilities?.('audio')?.codecs.filter((c) => c.mimeType.toLowerCase() === 'audio/opus');
    if (opus?.length) sender.setCodecPreferences?.(opus);
  }
  return webrtcSession(url, pc, ended, (sdp) => sdp.replace(/usedtx=1;?/g, ''));
}
