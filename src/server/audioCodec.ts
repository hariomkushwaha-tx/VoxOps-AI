// ITU-T G.711 mu-law <-> 16-bit Linear PCM codec and resampler
// Used to bridge Twilio Media Streams (8kHz mu-law) with Gemini Live API (16kHz in / 24kHz out PCM16)

const MULAW_BIAS = 0x84;
const MULAW_CLIP = 32635;

const MULAW_DECODE_TABLE = new Int16Array(256);
for (let i = 0; i < 256; i++) {
  const u = (~i) & 0xff;
  const sign = u & 0x80;
  const exponent = (u >> 4) & 0x07;
  const mantissa = u & 0x0f;
  let sample = ((mantissa << 3) + MULAW_BIAS) << exponent;
  sample -= MULAW_BIAS;
  MULAW_DECODE_TABLE[i] = sign ? -sample : sample;
}

export function linear16ToMulaw(sample: number): number {
  const sign = sample < 0 ? 0x80 : 0;
  let magnitude = sample < 0 ? -sample : sample;
  if (magnitude > MULAW_CLIP) magnitude = MULAW_CLIP;
  magnitude += MULAW_BIAS;

  let exponent = 7;
  for (let expMask = 0x4000; (magnitude & expMask) === 0 && exponent > 0; exponent--, expMask >>= 1) {
    // find highest set bit
  }

  const mantissa = (magnitude >> (exponent + 3)) & 0x0f;
  return (~(sign | (exponent << 4) | mantissa)) & 0xff;
}

/**
 * Decodes Twilio base64 8kHz mu-law audio into base64 16kHz 16-bit LE PCM for Gemini Live.
 */
export function mulaw8kBase64ToPcm16kBase64(mulawBase64: string): string {
  const mulawBuf = Buffer.from(mulawBase64, 'base64');
  const len8k = mulawBuf.length;
  if (len8k === 0) return '';

  const pcm8k = new Int16Array(len8k);
  for (let i = 0; i < len8k; i++) {
    pcm8k[i] = MULAW_DECODE_TABLE[mulawBuf[i]];
  }

  // Linearly upsample 8kHz -> 16kHz (2x)
  const pcm16k = new Int16Array(len8k * 2);
  for (let i = 0; i < len8k; i++) {
    const s0 = pcm8k[i];
    const s1 = i + 1 < len8k ? pcm8k[i + 1] : s0;
    pcm16k[i * 2] = s0;
    pcm16k[i * 2 + 1] = (s0 + s1) >> 1;
  }

  return Buffer.from(pcm16k.buffer, pcm16k.byteOffset, pcm16k.byteLength).toString('base64');
}

/**
 * Encodes Gemini Live base64 24kHz 16-bit LE PCM into base64 8kHz mu-law for Twilio Media Streams.
 */
export function pcm24kBase64ToMulaw8kBase64(pcm24kBase64: string): string {
  const pcmBuf = Buffer.from(pcm24kBase64, 'base64');
  const sampleCount24k = Math.floor(pcmBuf.length / 2);
  if (sampleCount24k === 0) return '';

  const pcm24k = new Int16Array(
    pcmBuf.buffer,
    pcmBuf.byteOffset,
    sampleCount24k
  );

  // Downsample 24kHz -> 8kHz (3:1 averaging box filter to prevent aliasing)
  const sampleCount8k = Math.floor(sampleCount24k / 3);
  const mulawOut = Buffer.allocUnsafe(sampleCount8k);

  for (let i = 0; i < sampleCount8k; i++) {
    const idx = i * 3;
    const avg = Math.round((pcm24k[idx] + pcm24k[idx + 1] + pcm24k[idx + 2]) / 3);
    mulawOut[i] = linear16ToMulaw(avg);
  }

  return mulawOut.toString('base64');
}
