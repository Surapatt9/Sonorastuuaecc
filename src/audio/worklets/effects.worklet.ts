import { StereoDelay, type DelayParams } from '../dsp/delay';
import { Compressor, Gate, Limiter, type DynamicsParams } from '../dsp/dynamics';
import { HARMONY_PARAMS, Harmonizer, type HarmonySettings, type HarmonyValues } from '../dsp/harmony';
import { Flanger, MOD_PARAMS, Phaser, type ModValues } from '../dsp/modulation';
import { PITCH_PARAMS, PitchShifter, type PitchValues } from '../dsp/pitch';

/** Compressor, noise gate and look-ahead limiter behind one processor; `mode` picks the algorithm. */
class DynamicsProcessor extends AudioWorkletProcessor {
  private readonly unit: Compressor | Gate | Limiter;
  private readonly meter: boolean;
  private frames = 0;
  private alive = true;

  constructor(options: AudioWorkletNodeOptions) {
    super(options);
    // offline rendering starts before any message could arrive, so the first settings travel with the constructor
    const o = options.processorOptions as { mode: 'compressor' | 'gate' | 'limiter'; params: DynamicsParams; meter: boolean };
    this.unit = o.mode === 'compressor' ? new Compressor(sampleRate) : o.mode === 'gate' ? new Gate(sampleRate) : new Limiter(sampleRate);
    this.unit.set(o.params);
    this.meter = o.meter;
    this.port.onmessage = (e: MessageEvent<{ type: 'params'; params: DynamicsParams } | { type: 'dispose' }>) => {
      if (e.data.type === 'params') this.unit.set(e.data.params);
      else this.alive = false;
    };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const input = inputs[0];
    const out = outputs[0];
    const l = input[0];
    if (!l) {
      this.unit.silence(out[0], out[1]);
      return this.alive;
    }
    this.unit.process(l, input[1] ?? l, out[0], out[1] ?? out[0]);
    if (this.meter) {
      this.frames += l.length;
      if (this.frames > sampleRate / 30) {
        this.frames = 0;
        this.port.postMessage(this.unit.takeReduction());
      }
    }
    return this.alive;
  }
}

registerProcessor('sonora-dynamics', DynamicsProcessor);

class DelayProcessor extends AudioWorkletProcessor {
  // negative means "as set"; automation writes here because it has to arrive at an exact moment
  static get parameterDescriptors(): AudioParamDescriptor[] {
    return [{ name: 'feedback', defaultValue: -1, minValue: -1, maxValue: 0.95, automationRate: 'k-rate' }];
  }
  private readonly unit = new StereoDelay(sampleRate);
  private alive = true;
  constructor(options: AudioWorkletNodeOptions) {
    super(options);
    this.unit.set((options.processorOptions as { params: DelayParams }).params);
    this.port.onmessage = (e: MessageEvent<{ type: 'params'; params: DelayParams } | { type: 'dispose' }>) => {
      if (e.data.type === 'params') this.unit.set(e.data.params);
      else this.alive = false;
    };
  }
  process(inputs: Float32Array[][], outputs: Float32Array[][], params: Record<string, Float32Array>): boolean {
    const [l, r] = inputs[0];
    const out = outputs[0];
    const fb = params.feedback[0];
    if (fb >= 0) this.unit.set({ feedback: fb });
    this.unit.process(l ?? null, r ?? null, out[0], out[1]);
    return this.alive;
  }
}

registerProcessor('sonora-delay', DelayProcessor);

class ModulationProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors(): AudioParamDescriptor[] {
    return MOD_PARAMS.map((name) => ({ name, defaultValue: 0, automationRate: 'k-rate' as const }));
  }
  private readonly unit: Phaser | Flanger;
  private readonly now = {} as ModValues;
  private alive = true;
  constructor(options: AudioWorkletNodeOptions) {
    super(options);
    const o = options.processorOptions as { mode: 'phaser' | 'flanger'; stages: number };
    this.unit = o.mode === 'phaser' ? new Phaser(sampleRate) : new Flanger(sampleRate);
    this.stages(o.stages);
    this.port.onmessage = (e: MessageEvent<{ type: 'stages'; stages: number } | { type: 'dispose' }>) => {
      if (e.data.type === 'stages') this.stages(e.data.stages);
      else this.alive = false;
    };
  }
  private stages(n: number): void {
    if (this.unit instanceof Phaser) this.unit.stages = Math.max(2, Math.min(12, n));
  }
  process(inputs: Float32Array[][], outputs: Float32Array[][], params: Record<string, Float32Array>): boolean {
    const [l, r] = inputs[0];
    const out = outputs[0];
    for (const k of MOD_PARAMS) this.now[k] = params[k][0];
    this.unit.process(l ?? null, r ?? null, out[0], out[1], this.now);
    return this.alive;
  }
}

registerProcessor('sonora-modulation', ModulationProcessor);

interface Setup {
  size: number;
  preserve: boolean;
  harmony: HarmonySettings | null;
}
/** Pitch shifter and harmonizer. Another quality means another frame length, so the unit is built anew for it. */
abstract class SpectralProcessor<V extends Record<string, number>> extends AudioWorkletProcessor {
  protected readonly now = {} as V;
  protected setup: Setup;
  private alive = true;
  constructor(
    options: AudioWorkletNodeOptions,
    private readonly keys: readonly string[],
  ) {
    super(options);
    this.setup = options.processorOptions as Setup;
    this.port.onmessage = (e: MessageEvent<{ type: 'setup'; setup: Setup } | { type: 'dispose' }>) => {
      if (e.data.type === 'dispose') {
        this.alive = false;
        return;
      }
      const old = this.setup;
      this.setup = e.data.setup;
      this.change(old.size !== this.setup.size);
    };
  }
  protected abstract change(rebuild: boolean): void;
  protected abstract run(l: Float32Array | null, r: Float32Array | null, ol: Float32Array, or: Float32Array): void;
  process(inputs: Float32Array[][], outputs: Float32Array[][], params: Record<string, Float32Array>): boolean {
    const [l, r] = inputs[0];
    const out = outputs[0];
    for (const k of this.keys) (this.now as Record<string, number>)[k] = params[k][0];
    this.run(l ?? null, r ?? null, out[0], out[1]);
    return this.alive;
  }
}
const kRate = (names: readonly string[]): AudioParamDescriptor[] =>
  names.map((name) => ({ name, defaultValue: 0, automationRate: 'k-rate' as const }));

class PitchProcessor extends SpectralProcessor<PitchValues> {
  static get parameterDescriptors(): AudioParamDescriptor[] {
    return kRate(PITCH_PARAMS);
  }
  private unit: PitchShifter;
  constructor(options: AudioWorkletNodeOptions) {
    super(options, PITCH_PARAMS);
    this.unit = this.make();
  }
  private make(): PitchShifter {
    const u = new PitchShifter(this.setup.size);
    u.preserve = this.setup.preserve;
    return u;
  }
  protected change(rebuild: boolean): void {
    if (rebuild) this.unit = this.make();
    else this.unit.preserve = this.setup.preserve;
  }
  protected run(l: Float32Array | null, r: Float32Array | null, ol: Float32Array, or: Float32Array): void {
    this.unit.process(l, r, ol, or, this.now);
  }
}
registerProcessor('sonora-pitch', PitchProcessor);

class HarmonyProcessor extends SpectralProcessor<HarmonyValues> {
  static get parameterDescriptors(): AudioParamDescriptor[] {
    return kRate(HARMONY_PARAMS);
  }
  private unit: Harmonizer;
  constructor(options: AudioWorkletNodeOptions) {
    super(options, HARMONY_PARAMS);
    this.unit = new Harmonizer(this.setup.size, sampleRate, this.setup.harmony!);
  }
  protected change(rebuild: boolean): void {
    if (rebuild) this.unit = new Harmonizer(this.setup.size, sampleRate, this.setup.harmony!);
    else this.unit.settings = this.setup.harmony!;
  }
  protected run(l: Float32Array | null, r: Float32Array | null, ol: Float32Array, or: Float32Array): void {
    this.unit.process(l, r, ol, or, this.now);
  }
}
registerProcessor('sonora-harmony', HarmonyProcessor);
