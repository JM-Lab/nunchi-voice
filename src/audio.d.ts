export interface AudioSource {
  analyser: AnalyserNode;
  setMuted(muted: boolean): void;
  close(): void;
}

export interface PcmPlayer extends AudioSource {
  enqueue(samples: Float32Array): void;
  flush(): void;
  resume(): Promise<void>;
}

export interface WaveformView {
  attach(source: AudioSource): void;
  detach(): void;
}

export interface MicrophoneSettings {
  echoCancellation: boolean;
  noiseSuppression: boolean;
  autoGainControl: boolean;
}

export interface SessionAudio {
  liveContext(): AudioContext | null;
  beginPcmPlayback(): void;
  beginLive(): void;
  attachRemoteStream(stream: MediaStream): void;
  attachMicrophone(stream: MediaStream): void;
  enqueuePcm(pcmBase64: string): void;
  flush(): void;
  setMuted(muted: boolean): void;
  end(): void;
}

export const MICROPHONE_FIELDS: Array<{ key: keyof MicrophoneSettings; type: 'boolean'; default: boolean }>;

export function microphoneConstraints(settings: MicrophoneSettings): MediaStreamConstraints;
export function openMicrophone(settings: MicrophoneSettings, mediaDevices?: MediaDevices): Promise<MediaStream>;
export function createSessionAudio(options?: { modelWaveform?: WaveformView; micWaveform?: WaveformView; audioContext?: AudioContext | null }): SessionAudio;
export function createPcmPlayer(options?: { audioContext?: AudioContext | null }): PcmPlayer;
export function createStreamMonitor(stream: MediaStream, options: { context: AudioContext; playThroughElement?: boolean }): AudioSource;
export function createLevelAnalyser(context: BaseAudioContext): AnalyserNode;
export function startPcmCapture(
  stream: MediaStream,
  options: { context: AudioContext; workletUrl: string; targetRate: number; chunkMs?: number; onChunk(pcmBase64: string): void },
): Promise<{ stop(): void }>;
