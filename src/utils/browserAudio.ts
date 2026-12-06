export function float32ToBase64Pcm16(
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate = 16000
): string {
  let samples: Float32Array;
  if (inputSampleRate === targetSampleRate) {
    samples = input;
  } else {
    const ratio = inputSampleRate / targetSampleRate;
    const newLength = Math.max(1, Math.round(input.length / ratio));
    samples = new Float32Array(newLength);
    for (let i = 0; i < newLength; i++) {
      const srcIdx = i * ratio;
      const idx0 = Math.floor(srcIdx);
      const idx1 = Math.min(idx0 + 1, input.length - 1);
      const frac = srcIdx - idx0;
      samples[i] = input[idx0] * (1 - frac) + input[idx1] * frac;
    }
  }

  const int16 = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }

  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64Pcm24kToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

export function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i] * samples[i];
  }
  return Math.min(1, Math.sqrt(sum / samples.length) * 3.5);
}

export class LiveAudioEngine {
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private processor: ScriptProcessorNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private nextStartTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private bandpassFilter: BiquadFilterNode | null = null;
  private outputGainNode: GainNode | null = null;
  private outputVolume = 1;
  private pstnFilterEnabled = false;
  private muted = false;

  public async startCapture(
    onAudioChunk: (base64Pcm16k: string) => void,
    onMicLevel: (level: number) => void,
    deviceId?: string
  ): Promise<void> {
    this.inputCtx = new AudioContext({ sampleRate: 16000 });
    this.outputCtx = new AudioContext({ sampleRate: 24000 });

    if (this.inputCtx.state === 'suspended') await this.inputCtx.resume();
    if (this.outputCtx.state === 'suspended') await this.outputCtx.resume();

    this.outputGainNode = this.outputCtx.createGain();
    this.outputGainNode.gain.value = this.outputVolume;
    this.outputGainNode.connect(this.outputCtx.destination);

    this.bandpassFilter = this.outputCtx.createBiquadFilter();
    this.bandpassFilter.type = 'bandpass';
    this.bandpassFilter.frequency.value = 1350;
    this.bandpassFilter.Q.value = 0.7;
    this.bandpassFilter.connect(this.outputGainNode);

    this.mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    this.sourceNode = this.inputCtx.createMediaStreamSource(this.mediaStream);
    this.processor = this.inputCtx.createScriptProcessor(4096, 1, 1);

    // Connect through a silent gain node so onaudioprocess fires without mic feedback
    const silentGain = this.inputCtx.createGain();
    silentGain.gain.value = 0;

    this.processor.onaudioprocess = (e) => {
      const raw = e.inputBuffer.getChannelData(0);
      if (this.muted) {
        onMicLevel(0);
        return;
      }
      onMicLevel(computeRms(raw));
      const base64 = float32ToBase64Pcm16(raw, this.inputCtx?.sampleRate || 16000, 16000);
      onAudioChunk(base64);
    };

    this.sourceNode.connect(this.processor);
    this.processor.connect(silentGain);
    silentGain.connect(this.inputCtx.destination);
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
  }

  public setPstnFilter(enabled: boolean) {
    this.pstnFilterEnabled = enabled;
  }

  public setOutputVolume(volume: number) {
    this.outputVolume = Math.max(0, Math.min(1.5, volume));
    if (this.outputGainNode) {
      this.outputGainNode.gain.value = this.outputVolume;
    }
  }

  public playOutputChunk(base64Pcm24k: string, onAgentLevel?: (level: number) => void): void {
    if (!this.outputCtx) return;
    if (this.outputCtx.state === 'suspended') {
      void this.outputCtx.resume();
    }

    const float32 = base64Pcm24kToFloat32(base64Pcm24k);
    if (float32.length === 0) return;

    if (onAgentLevel) {
      onAgentLevel(computeRms(float32));
    }

    const buffer = this.outputCtx.createBuffer(1, float32.length, 24000);
    buffer.copyToChannel(new Float32Array(float32), 0);

    const source = this.outputCtx.createBufferSource();
    source.buffer = buffer;

    if (this.pstnFilterEnabled && this.bandpassFilter) {
      source.connect(this.bandpassFilter);
    } else if (this.outputGainNode) {
      source.connect(this.outputGainNode);
    } else {
      source.connect(this.outputCtx.destination);
    }

    const now = this.outputCtx.currentTime;
    if (this.nextStartTime < now) {
      this.nextStartTime = now + 0.02;
    }

    source.start(this.nextStartTime);
    this.nextStartTime += buffer.duration;

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0 && onAgentLevel) {
        onAgentLevel(0);
      }
    };
  }

  public clearPlaybackQueue(): void {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // ignore already stopped
      }
    }
    this.activeSources.clear();
    if (this.outputCtx) {
      this.nextStartTime = this.outputCtx.currentTime;
    }
  }

  public stop(): void {
    this.clearPlaybackQueue();
    if (this.processor) {
      this.processor.disconnect();
      this.processor.onaudioprocess = null;
      this.processor = null;
    }
    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
    if (this.inputCtx) {
      void this.inputCtx.close();
      this.inputCtx = null;
    }
    if (this.outputCtx) {
      void this.outputCtx.close();
      this.outputCtx = null;
    }
    this.bandpassFilter = null;
  }
}
