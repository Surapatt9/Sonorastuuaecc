import { StereoDelay, type DelayParams } from '../dsp/delay';
import { Compressor, Gate, Limiter, type DynamicsParams } from '../dsp/dynamics';
import { Flanger, MOD_PARAMS, Phaser, type ModValues } from '../dsp/modulation';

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
